/* Garuda CRM — maps: Google Maps (the map), Places (address suggestions), Geocoding (an address typed by hand) and Routes
   (drive times, road distances, the road path), pre-replay build (owner, 1 Dec 2026). They replace the street-map squares,
   the map library and the free address search used before.
   The key is a business setting the owner fills in (More → Settings → Maps · "Google Maps key"): never in the code or the
   repo. With no key, no signal or Google out of reach, everything here gives up quietly: Optimize orders by straight-line
   distance and says so, the map area says why it is empty, and every other screen keeps working.
   Call discipline (the free monthly amounts): the library loads only when a map, a suggestion or a lookup is needed; each
   day's road table is kept on the phone (only stops not asked about before are fetched); a road path is fetched once per
   order of stops; suggestions ask Google only after the addresses in the app and the address list on the phone. */
(function (G) {
  'use strict';
  const S = () => G.db().settings;
  // The owner's switch (More → Settings → Maps · "Use Google Maps", owner, 3 Dec 2026): off, the key stays saved but every
  // call to Google stops — on every phone and on the web, since it is a business setting — and everything falls back as with
  // no key. Every call to Google goes through G.gkey().
  G.mapsOff = () => !!S().googleOff;
  G.gkey = () => G.mapsOff() ? '' : String(S().googleKey || '').trim();
  const online = () => navigator.onLine !== false;
  const fail = (code, msg) => Object.assign(new Error(msg || code), { code });

  // ---------- the library ----------
  // One script from Google, with the key; Places comes with it. A failed load is tried again after a minute, not on every tap.
  let lib = null, libKey = '', libFailedAt = 0, loadedKey = '';
  G.gmapsReset = () => { lib = null; libKey = ''; libFailedAt = 0; };
  // Google's library can be loaded once per app start: a key changed after it loaded is used by Routes at once, and by the
  // map and the suggestions from the next start (loading the library a second time breaks it).
  G.gmapsKeyWaits = () => !!(loadedKey && loadedKey !== G.gkey());
  G.gmaps = function () {
    const key = G.gkey();
    if (!key) return Promise.reject(fail('nokey', 'No Google Maps key (More → Settings → Maps)'));
    if (!online()) return Promise.reject(fail('offline', 'No signal'));
    if (loadedKey && window.google && window.google.maps && window.google.maps.Map) return Promise.resolve(window.google.maps);
    if (lib && libKey === key) return lib;
    if (libKey === key && Date.now() - libFailedAt < 60000) return Promise.reject(fail('unreachable', 'Google Maps did not load'));
    libKey = key;
    lib = new Promise((ok, bad) => {
      const cb = '__garudaMaps' + Date.now().toString(36);
      const t = setTimeout(() => { libFailedAt = Date.now(); lib = null; bad(fail('unreachable', 'Google Maps did not load')); }, 15000);
      window[cb] = () => { clearTimeout(t); delete window[cb]; loadedKey = key; ok(window.google.maps); };
      window.gm_authFailure = () => { libFailedAt = Date.now(); lib = null; G.gmapsAuthFailed = true; };   // Google's own sign of a key it refused
      const sc = document.createElement('script');
      sc.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(key) + '&v=weekly&libraries=places&loading=async&callback=' + cb;
      sc.async = true;
      sc.onerror = () => { clearTimeout(t); delete window[cb]; libFailedAt = Date.now(); lib = null; bad(fail('unreachable', 'Google Maps did not load')); };
      document.head.appendChild(sc);
    });
    return lib;
  };
  // Why maps are not available, in plain words (for the map area and the Optimize line).
  G.mapsWhy = e => !e ? '' : e.code === 'nokey' ? (G.mapsOff() ? 'Google Maps is turned off (More → Settings → Maps)' : 'no Google Maps key is set (More → Settings → Maps)')
    : e.code === 'offline' ? 'there is no signal' : G.gmapsAuthFailed ? 'Google refused the Maps key (check it in More → Settings → Maps)' : 'Google Maps could not be reached';

  // ---------- where the business is (suggestions stay near it) ----------
  G.locateBusiness = async function () {
    const st = S(), a = String(st.address || '').trim();
    if (!a) { delete st.bizLat; delete st.bizLng; delete st.bizAt; return; }
    if (st.bizAt === a) return;
    const p = await G.geocode(a).catch(() => null);
    if (p) { st.bizLat = p.lat; st.bizLng = p.lng; st.bizAt = a; G.save(); }
  };

  // ---------- an address typed by hand → its map position (Geocoding) ----------
  G.geocode = async function (address) {
    const a = String(address || '').trim(); if (!a) return null;
    const gm = await G.gmaps();
    const r = await new gm.Geocoder().geocode({ address: a });
    const hit = r && r.results && r.results[0], loc = hit && hit.geometry && hit.geometry.location;
    if (!loc) return null;
    const lat = typeof loc.lat === 'function' ? loc.lat() : loc.lat, lng = typeof loc.lng === 'function' ? loc.lng() : loc.lng;
    // a street or an area only (no house) is approximate: the first clock-in there puts the exact spot
    const approx = !!(hit.geometry.location_type && hit.geometry.location_type !== 'ROOFTOP' && hit.geometry.location_type !== 'RANGE_INTERPOLATED');
    return { lat: +(+lat).toFixed(6), lng: +(+lng).toFixed(6), approx };
  };
  // A property (or a route place) saved with a new address and no position from a suggestion: look it up now, in the
  // background — the save itself never waits. Picked from the suggestions: already there (G.addrCoords).
  G.placeLater = function (obj) {
    if (!obj || !String(obj.address || '').trim()) return;
    const a = String(obj.address).trim();
    G.geocode(a).then(p => { if (!p || String(obj.address || '').trim() !== a) return;
      obj.lat = p.lat; obj.lng = p.lng; if (p.approx) obj.latApprox = true; else delete obj.latApprox; obj.latFor = a; G.save(); }).catch(() => { /* no key or no signal: the first clock-in there puts it, as before */ });
  };

  // ---------- address list on the phone (More → Address list) ----------
  // A file cut from a national address register (tools/addrlist.py) holds every civic number, postal
  // code and map spot for the business's own area, so suggestions work with no signal. It is reference
  // data, not business records: its own IndexedDB store ('addrs'), never in backups, can be loaded again.
  // Records: 'meta' (what is loaded), 'idx' ([street, city, prov] per street) and 's<i>' per street
  // ({ n: numbers, p: postal codes, y / x: latitude / longitude × 100000 }).
  let AL = null;                                   // { idx, toks } once read from the phone
  G.addrDrop = () => { AL = null; };
  const ABBR = { road: 'rd', drive: 'dr', street: 'st', avenue: 'ave', av: 'ave', crescent: 'cres', cr: 'cres', court: 'crt', ct: 'crt',
    boulevard: 'blvd', circle: 'cir', place: 'pl', trail: 'trl', lane: 'ln', terrace: 'terr', parkway: 'pkwy', pky: 'pkwy',
    square: 'sq', heights: 'hts', gardens: 'gdns', grove: 'gr', sideroad: 'sdrd', concession: 'conc', highway: 'hwy', circuit: 'circt',
    gate: 'gt', north: 'n', south: 's', east: 'e', west: 'w', crossing: 'xing', point: 'pt' };
  const words = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ')
    .trim().split(' ').filter(Boolean).map(r => ({ r, n: ABBR[r] || r }));
  const postal = pc => String(pc || '').toUpperCase().replace(/\s/g, '').replace(/^([A-Z]\d[A-Z])(\d[A-Z]\d)$/, '$1 $2');
  // Read a picked file: plain text, or gzip (.gz) unpacked on the phone.
  G.addrReadFile = async function (f) {
    const head = new Uint8Array(await f.slice(0, 2).arrayBuffer());
    if (head[0] === 0x1f && head[1] === 0x8b) {
      if (!window.DecompressionStream) throw new Error('This phone cannot unpack .gz files — use the .txt file');
      return new Response(f.stream().pipeThrough(new DecompressionStream('gzip'))).text();
    }
    return f.text();
  };
  // Check and read the list. Throws with a plain message when the file is not an address list.
  G.addrParse = function (text) {
    const L = String(text).split(/\r?\n/);
    if (!/^ADDRESS-LIST 1\b/.test(L[0] || '')) throw new Error('This is not an address list file');
    const out = { name: '', source: '', cities: [], streets: [], count: 0 };
    const int = v => (v === '' || v == null || isNaN(+v)) ? null : +v;
    let st = null;
    for (let i = 1; i < L.length; i++) {
      const l = L[i]; if (!l) continue;
      const f = l.split('\t');
      if (f[0] === 'N') out.name = f[1] || '';
      else if (f[0] === 'R') out.source = f[1] || '';
      else if (f[0] === 'C') out.cities.push({ name: f[1] || '', prov: f[2] || '', n: 0 });
      else if (f[0] === 'S') { st = null; if (out.cities[+f[2]] && f[1]) { st = { label: f[1], city: +f[2], n: [], p: [], y: [], x: [] }; out.streets.push(st); } }
      else if (st && /^\d/.test(f[0])) {
        st.n.push(f[0]); st.p.push(f[1] || ''); st.y.push(int(f[2])); st.x.push(int(f[3]));
        out.cities[st.city].n++; out.count++;
      }
    }
    out.streets = out.streets.filter(s => s.n.length);
    if (!out.count) throw new Error('No addresses found in that file');
    return out;
  };
  G.addrLoad = async function (P) {
    const recs = P.streets.map((s, i) => ['s' + i, { n: s.n, p: s.p, y: s.y, x: s.x }]);
    const meta = { name: P.name, source: P.source, count: P.count, streets: P.streets.length, loadedAt: Date.now(), by: G.userId ? G.userId() : '',
      cities: P.cities.filter(c => c.n).map(c => [c.name, c.prov, c.n]).sort((a, b) => b[2] - a[2]) };
    recs.push(['idx', P.streets.map(s => [s.label, P.cities[s.city].name, P.cities[s.city].prov])], ['meta', meta]);
    await G.addrPutAll(recs); AL = null;
    return meta;
  };
  G.addrInfo = async () => { try { return (await G.addrGet('meta')) || null; } catch (e) { return null; } };
  G.addrRemove = async () => { await G.addrClear(); AL = null; };
  async function addrIndex() {
    if (!AL) {
      let idx = null; try { idx = await G.addrGet('idx'); } catch (e) { /* store not there */ }
      AL = { idx: idx || null, toks: (idx || []).map(r => [words(r[0]), words(r[1])]) };
    }
    return AL.idx ? AL : null;
  }
  // Does the typed text fit this street (and, after it, the city)? For "Maple Hill Road" in "Sampletown":
  // "maple hill rd", "maple hi", "maple hill road, samp" and "maple hill sampletown" all fit.
  function fits(Q, S, C) {
    let p = 0;
    while (p < Q.length && p < S.length) {
      const q = Q[p], s = S[p], last = p === Q.length - 1;
      if (q.n === s.n || (last && (s.n.startsWith(q.n) || s.r.startsWith(q.r)))) p++; else break;
    }
    if (!p) return false;
    const R = Q.slice(p);
    if (R.length > C.length) return false;
    return R.every((q, i) => i === R.length - 1 ? C[i].r.startsWith(q.r) : C[i].r === q.r);
  }
  // Suggestions from the list on the phone: full address with postal code and the house's own map spot.
  G.addrLocal = async function (q) {
    const A = await addrIndex(); if (!A) return [];
    const m = String(q).trim().match(/^(\d+)([a-z](?=\s))?\s*(.*)$/i);
    const typed = m ? (m[1] + (m[2] || '')).toUpperCase() : '';
    const rest = m ? m[3] : String(q);
    const Q = words(rest); if (!Q.length || !/[a-z]/i.test(rest)) return [];
    const hit = [];
    for (let i = 0; i < A.idx.length && hit.length < 40; i++) if (fits(Q, A.toks[i][0], A.toks[i][1])) hit.push(i);
    const spot = (r, j) => r.y[j] == null || r.x[j] == null ? [null, null] : [r.y[j] / 1e5, r.x[j] / 1e5];
    const line = (i, num, pc) => { const [st, city, pv] = A.idx[i]; return [num ? num + ' ' + st : st, city, [pv, postal(pc)].filter(Boolean).join(' ')].filter(Boolean).join(', '); };
    const exact = [], near = [], streets = [];
    for (const i of hit) {
      const r = await G.addrGet('s' + i); if (!r) continue;
      if (!typed) { const [la, ln] = spot(r, r.n.length >> 1); streets.push({ label: line(i, '', ''), sub: 'street', lat: la, lng: ln, approx: true }); continue; }
      let any = false;
      r.n.forEach((n, j) => {
        if (n === typed || (n.startsWith(typed) && near.length < 8)) {
          const [la, ln] = spot(r, j); any = true;
          (n === typed ? exact : near).push({ label: line(i, n, r.p[j]), sub: '', lat: la, lng: ln });
        }
      });
      // A number the list does not have (a new house): keep it, map spot from the nearest number.
      if (!any && /^\d+$/.test(typed)) {
        let best = -1, gap = Infinity;
        r.n.forEach((n, j) => { const d = Math.abs(parseInt(n, 10) - +typed); if (d < gap && r.y[j] != null) { gap = d; best = j; } });
        const [la, ln] = best >= 0 ? spot(r, best) : [null, null];
        near.push({ label: line(i, typed, ''), sub: 'number not in the address list · map spot is nearby', lat: la, lng: ln, approx: true });
      }
    }
    // A guessed number only when no street has that number for real.
    return exact.concat(exact.length ? near.filter(r => !r.approx) : near, streets).slice(0, 8);
  };


  // ---------- address suggestions ----------
  // In order: addresses already in the app, then the address list on the phone (no signal needed), then Google Places —
  // asked only when the first two have nothing for what was typed. One Places session per address box until a pick.
  async function placesSuggest(q, box) {
    const gm = await G.gmaps(); const P = gm.places;
    if (!P || !P.AutocompleteSuggestion) throw fail('unreachable', 'Places did not load');
    if (!box._tok) box._tok = new P.AutocompleteSessionToken();
    const st = S(), req = { input: q, sessionToken: box._tok };
    // as before: only addresses near the business address (about 70 km around it); no business address → no limit
    const q4 = x => Math.round(x * 1e4) / 1e4;
    if (+st.bizLat) req.locationRestriction = { north: q4(+st.bizLat + 0.65), south: q4(+st.bizLat - 0.65), east: q4(+st.bizLng + 0.85), west: q4(+st.bizLng - 0.85) };
    const r = await P.AutocompleteSuggestion.fetchAutocompleteSuggestions(req);
    // a house number you typed is kept when Google knows only the street (new subdivisions — owner's request, kept from
    // the old address search): "47 Maple Trl" offers "47 Maple Trail, <city>", its map spot the street's, marked approximate
    const typedNum = (String(q).match(/^\s*(\d+[A-Za-z]?)\b/) || [])[1] || '';
    const rows = (r.suggestions || []).map(x => x.placePrediction).filter(Boolean).map(pp => {
      const label = String((pp.text && (pp.text.text || pp.text.toString())) || ''), types = pp.types || [];
      if (typedNum && types.includes('route') && !/^\d/.test(label)) return { label: typedNum + ' ' + label, sub: 'house number as typed · map spot is the street', pred: pp, approx: true, num: typedNum };
      return { label, sub: '', pred: pp };
    });
    return G.cityFirst(q, rows);
  }
  // A city named in what was typed puts the suggestions in that city first (replay Day 15: "… Brampton" offered another city's
  // street on top). A suggestion's city is the part after its first comma; the rest keep Google's order.
  G.cityFirst = (q, rows) => {
    const typed = ' ' + String(q).toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ';
    const cityOf = r => (String(r.label).split(',')[1] || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const hit = r => { const c = cityOf(r); return !!c && typed.includes(' ' + c + ' '); };
    return rows.filter(hit).concat(rows.filter(r => !hit(r)));
  };
  // The picked suggestion's position, and its address written the way the app has always saved one:
  // "number street, city, PROV POSTAL" (no country). `num` replaces the house number (a street-only pick keeps the typed one).
  G.placeAddress = function (parts, formatted, num) {
    const one = (t, short) => { const c = (parts || []).find(x => (x.types || []).includes(t)); return c ? String((short ? c.shortText || c.short_name : c.longText || c.long_name) || '') : ''; };
    const street = one('route'), city = one('locality') || one('postal_town') || one('sublocality') || one('administrative_area_level_3'),
      prov = one('administrative_area_level_1', true), post = one('postal_code').toUpperCase(), country = one('country');
    const n = num || one('street_number');
    if (street && city) return [[n, street].filter(Boolean).join(' '), city, [prov, post].filter(Boolean).join(' ')].filter(Boolean).join(', ');
    let f = String(formatted || '').trim();                                    // parts missing: Google's own line, less the country
    if (country) f = f.replace(new RegExp(',\\s*' + country.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'), '');
    return num && f && !/^\d/.test(f) ? num + ' ' + f : f;
  };
  async function placeWhere(pred, box, num, typedNum) {
    const place = pred.toPlace();
    await place.fetchFields({ fields: ['formattedAddress', 'location', 'addressComponents'] });   // all three are Essentials fields
    box._tok = null;   // the session ends with the pick
    const loc = place.location; if (!loc) return null;
    let label = G.placeAddress(place.addressComponents, place.formattedAddress, num), approx = false;
    // Replay Day 4 (owner, 10 Dec): Google's place has no house number although one was typed (980 Kennedy Road South came
    // back as Kennedy Road South): the typed number is kept, and the map spot is the street's — marked approximate.
    if (typedNum && label && !/^\d/.test(label)) { label = typedNum + ' ' + label; approx = true; }
    return { label, approx, lat: +(+(typeof loc.lat === 'function' ? loc.lat() : loc.lat)).toFixed(6), lng: +(+(typeof loc.lng === 'function' ? loc.lng() : loc.lng)).toFixed(6) };
  }
  G.addrSuggest = async function (q, box = {}) {
    const out = [], seen = new Set();
    const add = r => { const k = String(r.label || '').toLowerCase().trim(); if (!k || seen.has(k)) return; seen.add(k); out.push(r); };
    G.all('properties').forEach(p => { if (G.matches(q, p.address)) add({ label: p.address, sub: G.customer(p.customerId).name, lat: p.lat, lng: p.lng }); });
    if (out.length >= 8) return out.slice(0, 8);
    let local = []; try { local = await G.addrLocal(q); } catch (e) { /* list unreadable: go on without it */ }
    local.forEach(r => add({ label: r.label, sub: r.sub, lat: r.lat, lng: r.lng, approx: !!r.approx }));
    // what the box can say when nothing is offered (replay Day 14-15): 'local' found here, 'off' Google not asked (switched
    // off, no key, no signal), 'google' Google answered, 'error' Google could not be reached (asked twice)
    const done = st => { const r = out.slice(0, 8); r.state = st; return r; };
    if (out.length || local.length) return done('local');   // Google only when the app and the list have nothing
    if (S().addrLookup === false || !G.gkey() || !online()) return done('off');
    if (S().bizAt !== String(S().address || '').trim()) await G.locateBusiness().catch(() => {});
    for (let i = 0; i < 2; i++) {   // a failed lookup is tried once more before the box says so (Day 14: the first one failed unseen)
      try { (await placesSuggest(q, box)).forEach(add); return done('google'); } catch (e) { if (i) return done('error'); }
    }
  };

  // Turns an address box into one that suggests as you type. Picking a suggestion also remembers where it is, so the
  // property lands on the route map straight away; a typed address gets its position when saved (G.placeLater).
  // Postal codes after a pick (replay Days 18-19, owner 15 Dec): a postal code you typed is kept in place of the one the pick
  // brought; a pick Google knows only to the street brings none of its own (a long street has several); when the code you
  // typed belongs to another area than the pick's (its first three characters), or the pick's city is not the one you typed,
  // a note under the box says so — it never blocks. No postal code at all: a gentle note.
  const PC = /\b([A-Za-z]\d[A-Za-z])[ -]?(\d[A-Za-z]\d)\b/;
  const pcOf = t => { const m = PC.exec(String(t || '')); return m ? (m[1] + ' ' + m[2]).toUpperCase() : ''; };
  G.postalFix = (typed, label, approx) => {
    const mine = pcOf(typed), theirs = pcOf(label), city = (String(label).split(',')[1] || '').trim();
    let out = String(label || '');
    if (theirs && (mine || approx)) out = out.replace(PC, mine).replace(/\s+,/g, ',').replace(/[ ,]+$/, '').trim();
    else if (!theirs && mine) out = out + ' ' + mine;
    let note = '';
    if (mine && theirs && mine.slice(0, 3) !== theirs.slice(0, 3)) note = `The postal code you typed (${mine}) is kept. Google places this address in ${city || 'another area'}, postal code ${theirs.slice(0, 3)}… — check the address before saving.`;
    else if (city && /,/.test(typed)) {
      const said = String(typed).split(',').slice(1).map(x => x.replace(PC, '').replace(/\b(ON|Ontario|Canada)\b/gi, '').trim()).filter(Boolean);
      if (said.length && !said.some(x => x.toLowerCase() === city.toLowerCase())) note = `You typed ${said[0]}; this address is in ${city}. Check it before saving.`;
    }
    if (!note && !pcOf(out)) note = 'No postal code. Add it if you know it.';
    return { label: out, note };
  };
  const addrNote = (input, text) => { let n = input.parentNode && input.parentNode.parentNode && input.parentNode.parentNode.querySelector(':scope > .addr-note');
    if (!text) { if (n) n.remove(); return; }
    if (!n) { n = document.createElement('p'); n.className = 'small addr-note'; input.parentNode.insertAdjacentElement('afterend', n); }
    n.textContent = text; };
  G.wireAddress = function (input) {
    if (!input || input._ac) return; input._ac = true;
    const wrap = document.createElement('div'); wrap.className = 'ac-wrap';
    input.parentNode.insertBefore(wrap, input); wrap.appendChild(input);
    const list = document.createElement('div'); list.className = 'ac-list'; list.hidden = true; wrap.appendChild(list);
    input.setAttribute('autocomplete', 'off');
    let timer = null, seq = 0;
    const close = () => { list.hidden = true; list.innerHTML = ''; };
    // what the box says while looking and when nothing comes back (replay Day 14-15), instead of closing in silence
    const note = (html, retry) => { list.innerHTML = `<div class="ac-note small muted">${html}</div>`; list.hidden = false;
      list.querySelectorAll('button').forEach(b => { b.onmousedown = e => e.preventDefault(); b.onclick = () => look(retry); }); };
    const draw = (rows, q) => {
      if (!rows.length) {
        if (rows.state === 'error') return note('Couldn’t reach Google for suggestions. <button type="button" class="ac-retry">Try again</button> · or type the full address.', q);
        if (rows.state === 'google') return note('No match. Check the street and the city.');
        return close();
      }
      list.innerHTML = rows.map((r, i) => `<button type="button" class="ac-item" data-i="${i}"><b>${G.h(r.label)}</b>${r.sub ? `<small>${G.h(r.sub)}</small>` : ''}</button>`).join('')
        + (rows.some(r => r.pred) ? '<div class="ac-by">Powered by Google</div>' : '');
      list.hidden = false;
      list.querySelectorAll('.ac-item').forEach(btn => {
        btn.onmousedown = e => e.preventDefault();          // keep the keyboard from stealing the tap
        btn.onclick = async () => {
          const r = rows[+btn.dataset.i], typed = String(input.value), typedNum = (typed.match(/^\s*(\d+[A-Za-z]?)\b/) || [])[1] || '';
          input.value = r.label; close(); addrNote(input, '');
          delete input.dataset.lat; delete input.dataset.lng; delete input.dataset.approx;
          if (r.pred) { input.dataset.pending = '1';
            try { const w = await placeWhere(r.pred, input, r.num, typedNum); if (w && input.value === r.label) {
              if (w.label) input.value = w.label;   // a street-only pick keeps the typed number (r.num, or the typed one)
              input.dataset.lat = w.lat; input.dataset.lng = w.lng; if (r.approx || w.approx) input.dataset.approx = '1'; } } catch (e) { /* looked up again when saved */ }
            delete input.dataset.pending; }
          else if (r.lat) { input.dataset.lat = r.lat; input.dataset.lng = r.lng; if (r.approx) input.dataset.approx = '1'; }
          // the postal code you typed is kept, and a mismatch is said (Days 18-19, owner 15 Dec)
          const pf = G.postalFix(typed, input.value, !!input.dataset.approx); input.value = pf.label; addrNote(input, pf.note);
          input.dispatchEvent(new Event('change', { bubbles: true }));
        };
      });
    };
    input.addEventListener('input', () => {
      delete input.dataset.lat; delete input.dataset.lng; delete input.dataset.approx; addrNote(input, '');
      const q = input.value.trim();
      clearTimeout(timer);
      if (q.length < 3) return close();
      timer = setTimeout(() => look(q), 350);
    });
    async function look(q) {
      const mine = ++seq;
      const slow = setTimeout(() => { if (mine === seq) note('Looking up…'); }, 250);   // shown only when the answer is slow
      let rows; try { rows = await G.addrSuggest(q, input); } catch (e) { rows = []; rows.state = 'error'; }
      clearTimeout(slow);
      if (mine === seq && input.value.trim() === q) draw(rows, q);
    }
    input.addEventListener('blur', () => setTimeout(close, 180));
  };
  // Copy a picked address's position onto a property (or a route place). A new address with no picked position: looked up
  // when saved, in the background. obj.latFor remembers which address the position is for, so an edited address is placed
  // again and a position never stays on the wrong house.
  G.addrCoords = (input, obj) => {
    if (!input || !obj) return;
    const a = String(obj.address || input.value || '').trim();
    if (input.dataset.lat) {
      obj.lat = +(+input.dataset.lat).toFixed(6); obj.lng = +(+input.dataset.lng).toFixed(6); obj.latFor = a;
      if (input.dataset.approx) obj.latApprox = true; else delete obj.latApprox;   // street-only: replaced by the exact spot on the first clock-in there
      return;
    }
    const placedFor = obj.latFor != null ? obj.latFor : (obj.lat ? a : '');   // an older position: taken as this address's
    if (obj.lat && placedFor === a) return;
    if (obj.lat && placedFor !== a) { delete obj.lat; delete obj.lng; delete obj.latApprox; delete obj.latFor; }
    G.placeLater(Object.assign(obj, { address: obj.address || a }));
  };

  // ---------- road times and distances (Routes API), kept per day on the phone ----------
  // Asked for drive time without live traffic (the cheapest kind), avoiding toll roads when the phone's "Avoid toll roads"
  // switch is on (route modifiers on every origin of the matrix, and on the path). A day's table holds every pair asked for
  // that day; a re-tap or a redraw asks nothing, and a stop added later costs only its own row and column.
  const ROUTES = 'https://routes.googleapis.com';
  const pk = p => (+p.lat).toFixed(5) + ',' + (+p.lng).toFixed(5);
  const ll = p => ({ location: { latLng: { latitude: +p.lat, longitude: +p.lng } } });
  const secs = d => { const m = /^(\d+(?:\.\d+)?)s$/.exec(String(d || '')); return m ? +m[1] : null; };
  const tollsOff = () => !!S().avoidTolls;
  function dayStore(day) {
    const P = G.phone(), all = P.road || (P.road = {});
    Object.keys(all).forEach(d => { if (d < G.addDays(G.today(), -2) || Object.keys(all).length > 8) delete all[d]; });   // keep a few days only
    return all[day] || (all[day] = { pairs: {}, paths: {} });
  }
  async function routesPost(path, body, fields) {
    if (!G.gkey()) throw fail('nokey'); if (!online()) throw fail('offline');
    let r;
    try { r = await fetch(ROUTES + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': G.gkey(), 'X-Goog-FieldMask': fields }, body: JSON.stringify(body) }); }
    catch (e) { throw fail('unreachable'); }
    if (!r.ok) { if (r.status === 400 || r.status === 403) G.gmapsAuthFailed = r.status === 403 || G.gmapsAuthFailed; throw fail('unreachable', 'Routes answered ' + r.status); }
    return r.json();
  }
  G.routeCalls = 0;   // how many times Google Routes was asked this session (tests; the free amounts)
  async function matrix(origins, dests, tolls) {
    G.routeCalls++;
    const out = await routesPost('/distanceMatrix/v2:computeRouteMatrix', {
      origins: origins.map(p => Object.assign({ waypoint: ll(p) }, tolls ? { routeModifiers: { avoidTolls: true } } : {})),
      destinations: dests.map(p => ({ waypoint: ll(p) })),
      travelMode: 'DRIVE', routingPreference: 'TRAFFIC_UNAWARE' }, 'originIndex,destinationIndex,duration,distanceMeters,condition');
    return Array.isArray(out) ? out : [];
  }
  // The drive time (seconds) and road distance (metres) between every two of pts, for that day.
  G.roadTable = async function (day, pts, tolls = tollsOff()) {
    const D = dayStore(day), t = tolls ? '|t' : '', key = (a, b) => pk(a) + '>' + pk(b) + t;
    const n = pts.length, miss = new Set(), other = (i, j) => i !== j && pk(pts[i]) !== pk(pts[j]), have = (i, j) => !!D.pairs[key(pts[i], pts[j])];
    // a point is new when nothing about it is kept yet; a pair still missing between known points (an earlier call cut
    // short) asks its origin's row again
    for (let i = 0; i < n; i++) if (!pts.some((_, j) => other(i, j) && (have(i, j) || have(j, i)))) miss.add(i);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (!miss.has(i) && !miss.has(j) && other(i, j) && !have(i, j)) miss.add(i);
    if (miss.size) {
      // each place asked once (a day that starts and ends at Home holds that point twice)
      const uq = a => a.filter((p, i) => a.findIndex(q => pk(q) === pk(p)) === i);
      const fresh = uq([...miss].map(i => pts[i])), fk = new Set(fresh.map(pk)), old = uq(pts.filter((_, i) => !miss.has(i))).filter(p => !fk.has(pk(p))), every = uq(pts);
      // the new points' rows (to every point) and their columns (from the points already known), at most 625 elements a call
      const ask = async (O, Dd) => { for (let a = 0; a < O.length; a += Math.max(1, Math.min(25, Math.floor(625 / Math.min(25, Dd.length))))) {
        const oc = O.slice(a, a + Math.max(1, Math.min(25, Math.floor(625 / Math.min(25, Dd.length)))));
        for (let b = 0; b < Dd.length; b += 25) { const dc = Dd.slice(b, b + 25);
          (await matrix(oc, dc, tolls)).forEach(e => { const o = oc[e.originIndex || 0], d = dc[e.destinationIndex || 0], s = secs(e.duration);
            if (o && d && s != null && (!e.condition || e.condition === 'ROUTE_EXISTS')) D.pairs[key(o, d)] = [Math.round(s), +e.distanceMeters || 0]; }); } } };
      await ask(fresh, every);
      if (old.length) await ask(old, fresh);
      G.save();
    }
    const sec = [], m = [];
    for (let i = 0; i < n; i++) { sec.push([]); m.push([]);
      for (let j = 0; j < n; j++) {
        if (i === j || pk(pts[i]) === pk(pts[j])) { sec[i].push(0); m[i].push(0); continue; }
        const v = D.pairs[key(pts[i], pts[j])]; if (!v) throw fail('noroute', 'Google found no road between two stops');
        sec[i].push(v[0]); m[i].push(v[1]); } }
    return { sec, m };
  };
  // Google's encoded polyline → [[lat, lng], …]
  const decode = s => { const out = []; let i = 0, lat = 0, lng = 0;
    while (i < s.length) { for (const k of [0, 1]) { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32 && i <= s.length);
      const d = r & 1 ? ~(r >> 1) : r >> 1; if (k === 0) lat += d; else lng += d; } out.push([lat / 1e5, lng / 1e5]); }
    return out; };
  G.decodePolyline = decode;
  // The road path through pts in this order, for the map: at most 10 stops between ends a call (the cheapest kind), kept per
  // day and order. Returns { path, m, s }.
  const asking = {};   // an order being asked for now: a second ask for it (two redraws in a row) waits for the same answer
  G.roadPath = function (day, pts, tolls = tollsOff()) {
    if (pts.length < 2) return Promise.resolve({ path: pts.map(p => [p.lat, p.lng]), m: 0, s: 0 });
    const D = dayStore(day), key = pts.map(pk).join(';') + (tolls ? '|t' : '');
    if (D.paths[key] && D.paths[key].legs) return Promise.resolve(D.paths[key]);   // one kept before the legs were asked for is asked again
    const k = day + '#' + key;
    return asking[k] || (asking[k] = askPath(D, key, pts, tolls).finally(() => { delete asking[k]; }));
  };
  async function askPath(D, key, pts, tolls) {
    const res = { path: [], m: 0, s: 0, legs: [] };
    for (let a = 0; a < pts.length - 1; a += 11) {
      const seg = pts.slice(a, a + 12);
      G.routeCalls++;
      const out = await routesPost('/directions/v2:computeRoutes', Object.assign({ origin: ll(seg[0]), destination: ll(seg[seg.length - 1]),
        intermediates: seg.slice(1, -1).map(ll), travelMode: 'DRIVE', routingPreference: 'TRAFFIC_UNAWARE' }, tolls ? { routeModifiers: { avoidTolls: true } } : {}),
        'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.legs.duration,routes.legs.distanceMeters');
      const r = out && out.routes && out.routes[0]; if (!r || !r.polyline) throw fail('noroute', 'Google found no road');
      res.path = res.path.concat(decode(r.polyline.encodedPolyline || '')); res.m += +r.distanceMeters || 0; res.s += secs(r.duration) || 0;
      // each leg (stop to next stop): the Road line's "still to drive" (replay Day 3)
      (r.legs || []).forEach(l => res.legs.push({ m: +l.distanceMeters || 0, s: secs(l.duration) || 0 }));
    }
    D.paths[key] = res; G.save();
    return res;
  }

  // ---------- the map ----------
  // stops: [{ id, lat, lng, name, n, done, end, card }] in drive order. opt: { full } (interactive, with the stop cards) or
  // the preview (no gestures — the page scrolls over it). path: [[lat, lng], …] to draw, else a straight dashed line.
  // Resolves { map, fit(), zoom(d), setPath(path), remove() } — or throws (the caller shows why).
  G.mapView = async function (el, stops, opt = {}) {
    const gm = await G.gmaps();
    if (!el.isConnected) return null;
    const full = !!opt.full;
    // One preview map and one full-screen map for the whole app session, moved into each new map box: Google counts every
    // new map as a map load (the free monthly amount), and the Route screen draws again on every change.
    let c = views[full ? 'full' : 'preview'];
    if (!c || c.gm !== gm) {
      const box = document.createElement('div'); box.className = 'gmap-box';
      c = views[full ? 'full' : 'preview'] = { gm, box, marks: [], line: null, info: null,
        map: new gm.Map(box, { disableDefaultUI: true, clickableIcons: false, keyboardShortcuts: full, gestureHandling: full ? 'greedy' : 'none',
          zoomControl: false, mapTypeControl: false, streetViewControl: false, fullscreenControl: false }) };
    }
    el.innerHTML = ''; el.appendChild(c.box); const gen = c.gen = (c.gen || 0) + 1;   // a later draw owns the map
    c.marks.forEach(m => m.setMap(null)); c.marks = []; if (c.line) c.line.setMap(null); c.line = null; if (c.info) c.info.close(); c.info = null;
    const map = c.map, bounds = new gm.LatLngBounds();
    stops.forEach(s => {
      bounds.extend({ lat: s.lat, lng: s.lng });
      const mk = new gm.Marker({ map, position: { lat: s.lat, lng: s.lng }, title: s.name || '',
        // the same colours as the stop numbers before: to do gold, done green, start and end ink
        label: { text: String(s.n == null ? '' : s.n), color: '#ffffff', fontSize: '12px', fontWeight: '700' },
        icon: { path: gm.SymbolPath.CIRCLE, scale: 13, fillColor: s.end ? '#1e2a20' : s.done ? '#196021' : '#c48e12', fillOpacity: 1, strokeColor: '#ffffff', strokeWeight: 2 } });
      c.marks.push(mk);
      if (full && s.card) mk.addListener('click', () => {
        const k = s.card; if (c.info) c.info.close();
        c.info = new gm.InfoWindow({ content: `<div class="pin-card"><b>${s.n == null ? '' : s.n + ' · '}${G.h(k.title)}</b><small>${G.h(k.sub || '')}</small>
          <div class="pin-btns"><a class="btn sm" href="${G.h(k.open)}">Open job</a>${k.nav ? `<a class="btn alt sm" href="${G.h(k.nav)}" target="_blank" rel="noopener">🧭 Navigate</a>` : ''}</div></div>` });
        c.info.open({ map, anchor: mk }); });
    });
    const draw = path => { if (c.line) c.line.setMap(null);
      const road = !!(path && path.length > 1);
      c.line = new gm.Polyline({ map, path: (road ? path : stops.map(s => [s.lat, s.lng])).map(([lat, lng]) => ({ lat, lng })), strokeColor: '#5c9264', strokeOpacity: road ? 0.9 : 0,
        strokeWeight: 4, icons: road ? [] : [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: 0.9, strokeColor: '#5c9264', scale: 3 }, offset: '0', repeat: '14px' }] }); };
    if (stops.length > 1) draw(opt.path);
    const fit = () => { if (stops.length === 1) { map.setCenter({ lat: stops[0].lat, lng: stops[0].lng }); map.setZoom(15); } else map.fitBounds(bounds, 34); };
    fit();
    return { map, fit, zoom: d => map.setZoom((map.getZoom() || 12) + d), setPath: p => { if (stops.length > 1 && c.gen === gen) draw(p); }, remove: () => { if (c.gen === gen && c.line) c.line.setMap(null); if (c.box.parentNode === el) el.removeChild(c.box); } };
  };
  const views = {};
  G.mapLoads = () => Object.keys(views).length;   // maps made this app session (tests)
})(window.G);

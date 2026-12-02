/* Garuda CRM — Maps check (web version stage W3; shared so the same page can check the app on a phone later).
   Owner only (More → Maps check). It asks Google once for each thing the app uses, with the business's own key, and shows a
   table: the key is set (never shown), the Maps library loads, a geocode, an address suggestion and its details (Places),
   a 2 × 2 road table and a road path (Routes), the map drawn, and every page-security refusal the browser reported (the
   content-security policy) since the page opened. The table can be copied and sent; it never contains the key.
   What it is for: proving the key and its website restriction at a new address (my.garudalawncare.ca) and in the app,
   and settling the two CSP points (an image from *.ggpht.com refused or not; which frames, if any, Google opens). */
(function (G) {
  'use strict';
  const { h } = G;
  const V = G.views = G.views || {};
  // Every refusal of the page's content-security policy, from the start (this file loads before the map library).
  G.cspRefusals = G.cspRefusals || [];
  document.addEventListener('securitypolicyviolation', e => {
    let host = ''; try { host = new URL(e.blockedURI).host; } catch (x) { host = String(e.blockedURI || ''); }
    G.cspRefusals.push({ directive: e.effectiveDirective || e.violatedDirective || '', host, at: Date.now() });
  });
  const S = () => G.db().settings;
  const TIMEOUT = 20000;
  const within = (p, ms = TIMEOUT) => Promise.race([p, new Promise((_, bad) => setTimeout(() => bad(new Error('no answer in ' + Math.round(ms / 1000) + ' s')), ms))]);
  const why = e => {
    if (!e) return 'failed';
    if (e.code === 'nokey' || e.code === 'offline') return G.mapsWhy(e);
    if (G.gmapsAuthFailed) return 'Google refused the key' + (e.message && /answered \d{3}/.test(e.message) ? ' (' + e.message + ')' : '');
    if (e.code === 'unreachable' && !/answered \d{3}/.test(e.message || '')) return G.mapsWhy(e);
    return String(e.message || e) || 'failed';
  };
  let running = false, lastPts = null;   // the two points of the last check (the map is put back after each render)

  async function run(address) {
    const out = [], step = async (name, fn) => {
      if (out.some(x => x.stop)) { out.push({ name, ok: null, text: 'not run (an earlier step failed)' }); return null; }
      const t = Date.now();
      try { const r = await within(fn()); out.push({ name, ok: true, text: r.text, ms: Date.now() - t }); return r.value; }
      catch (e) { out.push({ name, ok: false, text: why(e), ms: Date.now() - t, stop: !!(e && e.stop) }); return null; }
    };
    // Google's library loads once per page (map.js): a check after it failed here needs the page reloaded first.
    await step('Key', async () => { if (!G.gkey()) throw Object.assign(new Error('no Google Maps key is set (More → Settings → Maps)'), { stop: true }); return { text: 'a key is set (not shown here)' }; });
    const gm = await step('Maps library', async () => { try { const g = await G.gmaps(); return { value: g, text: 'loaded' }; } catch (e) { throw Object.assign(e, { stop: true }); } });
    const here = await step('Geocoding', async () => { const p = await G.geocode(address); if (!p) throw new Error('no position found for the address'); return { value: p, text: `found (${p.approx ? 'approximate' : 'exact'})` }; });
    const sug = await step('Places: suggestions', async () => {
      const P = gm && gm.places; if (!P || !P.AutocompleteSuggestion) throw new Error('Places did not load');
      const r = await P.AutocompleteSuggestion.fetchAutocompleteSuggestions({ input: address, sessionToken: new P.AutocompleteSessionToken() });
      const list = (r.suggestions || []).map(x => x.placePrediction).filter(Boolean); if (!list.length) throw new Error('no suggestion for the address');
      return { value: list[0], text: list.length + ' suggestion' + (list.length > 1 ? 's' : '') };
    });
    await step('Places: details', async () => {
      if (!sug) throw new Error('no suggestion to look at');
      const place = sug.toPlace(); await place.fetchFields({ fields: ['formattedAddress', 'location', 'addressComponents'] });
      if (!place.location) throw new Error('no position in the details'); return { text: 'address and position received' };
    });
    // two points: the address, and a point a little way off (no other real address needed)
    const two = here ? lastPts = [{ lat: here.lat, lng: here.lng }, { lat: +(here.lat + 0.02).toFixed(6), lng: +(here.lng + 0.02).toFixed(6) }] : null;
    const day = 'z-mapscheck-' + Date.now().toString(36);
    await step('Routes: road table (2 × 2)', async () => { if (!two) throw new Error('no position to start from'); const t = await G.roadTable(day, two); return { text: `${Math.round(t.sec[0][1] / 60)} min, ${(t.m[0][1] / 1000).toFixed(1)} km by road` }; });
    await step('Routes: road path', async () => { if (!two) throw new Error('no position to start from'); const r = await G.roadPath(day, two); if (!r.path.length) throw new Error('no path'); return { text: r.path.length + ' points on the path' }; });
    try { delete (G.phone().road || {})[day]; } catch (e) { /* none kept */ }
    await step('Map drawn', async () => {
      const el = document.getElementById('mcMap'); if (!el) throw new Error('no map box on the page'); if (!two) throw new Error('no position to show');
      const v = await G.mapView(el, two.map((p, i) => ({ id: 'mc' + i, lat: p.lat, lng: p.lng, name: i ? 'Nearby point' : 'The address', n: i + 1 })));
      if (!v) throw new Error('the map box went away'); return { text: 'drawn' };
    });
    return out;
  }
  G.mapsCheck = run;   // for the tests

  const textOf = (res, ref) => ['Garuda CRM — Maps check', 'Where: ' + location.origin, 'Version: ' + (window.GARUDA_VERSION || ''), 'When: ' + new Date().toISOString(), '']
    .concat((res || []).map(r => `${r.ok === true ? 'OK  ' : r.ok === false ? 'FAIL' : '—   '}  ${r.name}: ${r.text}${r.ms != null ? ` (${r.ms} ms)` : ''}`))
    .concat(['', `Page-security refusals: ${ref.length ? '' : 'none'}`], ref.map(x => `  ${x.directive}: ${x.host}`)).join('\n');

  V.mapscheck = {
    title: 'Maps check', tab: 'more',
    render() {
      const st = G.state.mapsCheck || {}, ref = G.cspRefusals.slice();
      const addr = st.address != null ? st.address : String(S().address || '');
      return `<div class="card"><h3>Check the Google key here</h3>
          <p class="small muted">Asks Google once for each thing the app uses, with this business's key, and shows what came back. The key itself is never shown. Run it at each place the app is used (this browser, the phone).</p>
          <form id="mcForm">${G.fld('Address to look up', 'address', addr, 'text', 'required autocomplete="off" placeholder="A real street address near you"')}
          <button class="btn block" ${running ? 'disabled' : ''}>${running ? 'Checking…' : 'Run the check'}</button></form></div>
        ${st.res ? `<div class="card"><h3>Results</h3><table class="mc-table">${st.res.map(r => `<tr class="${r.ok === true ? 'ok' : r.ok === false ? 'bad' : 'skip'}"><td>${r.ok === true ? '✓' : r.ok === false ? '✕' : '–'}</td><td><b>${h(r.name)}</b></td><td>${h(r.text)}</td><td class="muted small">${r.ms != null ? r.ms + ' ms' : ''}</td></tr>`).join('')}</table>
          ${st.res.some(r => r.name === 'Maps library' && r.ok === false) ? '<p class="small muted">Google\'s library loads once per page: after changing the key or its settings, reload this page, then check again.</p>' : ''}
          <button class="btn alt block mt" data-act="mcCopy">Copy the results</button></div>` : ''}
        <div class="card"><h3>Page-security refusals · ${ref.length}</h3>${ref.length ? `<div class="small mc-ref">${ref.map(x => `<div>${h(x.directive)}: <b>${h(x.host)}</b></div>`).join('')}</div>` : '<p class="small muted">None since this page opened.</p>'}</div>
        <div class="mc-map ${running || st.res ? 'on' : ''}" id="mcMap"></div>`;
    },
    after(root) {
      const el = root.querySelector('#mcMap.on'), st = G.state.mapsCheck || {};
      if (el && !running && lastPts && st.res && st.res.some(r => r.name === 'Map drawn' && r.ok)) G.mapView(el, lastPts.map((p, i) => ({ id: 'mc' + i, lat: p.lat, lng: p.lng, name: i ? 'Nearby point' : 'The address', n: i + 1 }))).catch(() => {});
      const f = root.querySelector('#mcForm');
      if (f) f.onsubmit = async e => { e.preventDefault(); if (running) return; const address = String(new FormData(f).get('address') || '').trim();
        running = true; G.state.mapsCheck = { address }; G.render();
        try { G.state.mapsCheck = { address, res: await run(address) }; } finally { running = false; G.render(); } };
    }
  };
  G.act('mcCopy', async () => {
    const st = G.state.mapsCheck || {}, t = textOf(st.res, G.cspRefusals);
    try { await navigator.clipboard.writeText(t); G.toast('Copied'); } catch (e) { G.openSheet(`<h2>Maps check</h2><textarea class="mc-copy" rows="14" readonly>${h(t)}</textarea><div class="actions"><button class="btn alt" data-act="close">Close</button></div>`); }
  });
  G.mapsCheckText = () => textOf((G.state.mapsCheck || {}).res, G.cspRefusals);
})(window.G);

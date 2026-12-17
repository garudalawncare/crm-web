/* Garuda CRM, web version — the live boards (stage W3). Loaded after activity.js, only by the web page.
   What the books hold, as the server sends it (the owner's decision of 2 Dec 2026, option A — no "started" state: a crew
   member's running clock stays on their phone until they clock out):
   - the day board: one column per person the day's visits are assigned to (a visit's own crew, else its job's), and
     "Not assigned"; each visit scheduled, done (with the time it was marked done), skipped, or held for the owner (a crew
     change the server held back); the time worked once the crew member has clocked out; the day's map beside it.
   - the week board: Monday to Sunday, each day's visits by person.
   It is redrawn after every poll (sync's own redraw), so the owner can watch a day happen. */
(function (G) {
  'use strict';
  if (!G.WEB) return;
  const { h } = G;
  const V = G.views;
  const P = () => G.phone();
  const st = () => G.state.board || (G.state.board = { day: G.today(), mode: 'day' });
  const live = v => { const j = G.get('jobs', v.jobId); return !!j && j.status !== 'cancelled'; };
  const visitsOn = d => G.all('visits').filter(v => v.date === d && live(v)).sort((a, b) => String(a.time || '99').localeCompare(String(b.time || '99')) || String(a.id).localeCompare(String(b.id)));
  const heldIds = () => { const x = P().held; const m = new Map(); ((x && x.items) || []).filter(i => i.col === 'visits').forEach(i => m.set(String(i.rid), i)); return m; };
  const worked = v => G.all('timesheets').filter(t => t.visitId === v.id).reduce((s, t) => s + (+t.minutes || 0), 0);
  const placeOf = v => { const j = G.get('jobs', v.jobId) || {}; return G.get('properties', v.propertyId || j.propertyId) || {}; };
  // The state of a visit, in the board's words (no "started": option A).
  G.boardState = (v, held) => held && held.has(String(v.id)) ? 'held' : v.status === 'done' ? 'done' : v.status === 'skipped' ? 'skipped' : 'scheduled';
  const LABEL = { scheduled: 'Scheduled', done: 'Done', skipped: 'Skipped', held: 'Held for you' };
  const clock = ms => ms ? new Date(+ms).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' }) : '';
  function card(v, held, others) {
    const j = G.get('jobs', v.jobId) || {}, c = G.customer(j.customerId), p = placeOf(v), s = G.boardState(v, held), m = worked(v), hi = held.get(String(v.id));
    return `<a class="bd-card bd-${s}" href="#/visit/${h(v.id)}" data-visit="${h(v.id)}">
      <div class="bd-top"><b>${h(c.name)}</b><span class="bd-st">${LABEL[s]}${s === 'done' && v.doneAt ? ' · ' + h(clock(v.doneAt)) : ''}</span></div>
      <small>${h([v.time ? G.fmtTime(v.time) : '', j.title].filter(Boolean).join(' · '))}</small>
      ${p.address ? `<small class="muted">${h(p.address)}</small>` : ''}
      ${m ? `<small class="bd-worked">⏱ ${h(G.fmtHours(m))} worked</small>` : ''}
      ${others ? `<small class="muted">with ${h(others)}</small>` : ''}
      ${hi ? `<small class="red-t">${h(hi.name || 'Crew')}: ${h(hi.why || 'held for you to decide')}</small>` : ''}</a>`;
  }
  // Columns: each person the visits are assigned to (in name order), then "Not assigned".
  function columns(vs) {
    const by = new Map(), none = [];
    vs.forEach(v => { const cr = G.crewOf(v); if (!cr.length) none.push(v); else cr.forEach(id => { if (!by.has(id)) by.set(id, []); by.get(id).push(v); }); });
    const cols = [...by.entries()].map(([id, list]) => ({ id, name: G.userName(id), list })).sort((a, b) => a.name.localeCompare(b.name));
    if (none.length || !cols.length) cols.push({ id: '', name: 'Not assigned', list: none });
    return cols;
  }
  const others = (v, id) => G.crewOf(v).filter(x => x !== id).map(x => G.userName(x)).join(', ');
  function dayBoard(d, held) {
    const vs = visitsOn(d), n = k => vs.filter(v => G.boardState(v, held) === k).length, nDay = vs.filter(G.countsInDay).length;
    const cols = columns(vs);
    return `<p class="small muted bd-sum">${nDay} visit${nDay === 1 ? '' : 's'} · ${n('done')} done · ${n('skipped')} skipped · ${n('held')} held for you · ${n('scheduled')} to do</p>
      <div class="bd-wrap"><div class="bd-cols">${cols.map(c => `<section class="bd-col" data-person="${h(c.id)}"><h3>${h(c.name)} <span class="muted">${c.list.filter(v => G.boardState(v, held) === 'done').length}/${c.list.filter(G.countsInDay).length}</span></h3>
        ${c.list.length ? c.list.map(v => card(v, held, c.id ? others(v, c.id) : '')).join('') : '<p class="small muted">Nothing.</p>'}</section>`).join('')}</div>
        <div class="bd-map" id="bdMap"><p class="small muted" id="bdMapWhy"></p></div></div>`;
  }
  function weekBoard(d, held) {
    const mon = G.addDays(d, -((G.dow(d) + 6) % 7)), days = Array.from({ length: 7 }, (_, i) => G.addDays(mon, i));
    return `<div class="bd-week">${days.map(x => { const vs = visitsOn(x), cols = columns(vs);
      return `<section class="bd-day ${x === G.today() ? 'today' : ''}" data-day="${x}"><h3><a href="#/board" data-act="boardDay" data-val="${x}">${h(G.parse(x).toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric' }))}</a>
        <span class="muted">${vs.filter(v => G.boardState(v, held) === 'done').length}/${vs.filter(G.countsInDay).length}</span></h3>
        ${vs.length ? cols.map(c => `<div class="bd-wk-person"><small><b>${h(c.name)}</b></small>${c.list.map(v => { const j = G.get('jobs', v.jobId) || {}, s = G.boardState(v, held);
          return `<a class="bd-chip bd-${s}" href="#/visit/${h(v.id)}" title="${LABEL[s]}">${h(G.customer(j.customerId).name)}</a>`; }).join('')}</div>`).join('') : '<p class="small muted">No visits.</p>'}</section>`; }).join('')}</div>`;
  }
  V.board = {
    title: 'Live board', tab: 'board',
    render() {
      const s = st(), held = heldIds(), d = s.day;
      const label = s.mode === 'week' ? 'Week of ' + G.fmtShort(G.addDays(d, -((G.dow(d) + 6) % 7))) : G.parse(d).toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric' });
      return `<div class="bd-head">${G.chips('boardMode', [['day', 'Day'], ['week', 'Week']], s.mode)}
          <div class="bd-nav"><button class="btn alt sm" data-act="boardStep" data-val="-1" aria-label="Back">‹</button><button class="btn alt sm" data-act="boardDay" data-val="${G.today()}">Today</button><button class="btn alt sm" data-act="boardStep" data-val="1" aria-label="Forward">›</button>
          <input type="date" id="bdDate" value="${h(d)}" aria-label="Day"></div><h2 class="bd-label">${h(label)}</h2></div>
        ${s.mode === 'week' ? weekBoard(d, held) : dayBoard(d, held)}
        <p class="small muted pad-l">What the books hold, updated within seconds of each change: done shows the time it was marked done; the time worked shows once the crew member clocks out.</p>`;
    },
    after(root) {
      const inp = root.querySelector('#bdDate'); if (inp) inp.onchange = () => { if (inp.value) { st().day = inp.value; G.render(); } };
      const el = root.querySelector('#bdMap'); if (!el) return;
      const held = heldIds(), stops = visitsOn(st().day).map((v, i) => { const p = placeOf(v), j = G.get('jobs', v.jobId) || {};
        return +p.lat && +p.lng ? { id: v.id, lat: +p.lat, lng: +p.lng, name: G.customer(j.customerId).name, n: i + 1, done: G.boardState(v, held) === 'done' } : null; }).filter(Boolean);
      const why = root.querySelector('#bdMapWhy');
      if (!stops.length) { why.textContent = 'No visit with a map position on this day.'; return; }
      if (!G.gkey()) { why.textContent = 'Map: ' + G.mapsWhy({ code: 'nokey' }) + '.'; return; }
      G.mapView(el, stops).catch(e => { if (why.isConnected) why.textContent = 'Map: ' + G.mapsWhy(e) + '.'; });
    }
  };
  G.act('filter', ((orig) => d => { if (d.key === 'boardMode') { st().mode = d.val; G.render(); return; } orig(d); })(G.actions.filter));
  G.act('boardDay', d => { st().day = d.val; st().mode = 'day'; G.render(); });
  G.act('boardStep', d => { const s = st(); s.day = G.addDays(s.day, (+d.val || 0) * (s.mode === 'week' ? 7 : 1)); G.render(); });

  // Live: sync redraws the open screen at the end of every poll (web.js holds that back while someone types).
})(window.G);

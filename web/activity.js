/* Garuda CRM, web version — Activity (stage W2): who changed what, and when. Loaded after web.js, only by the web page.
   Everything here comes from what the server sends this browser (no server change):
   - Layer a, from the books: every row the server sends carries its arrival order (seq), the clock of the device that
     made the change (updated_at) and who changed it (updated_by, the member's app id). The latest change of each record is
     listed in the server's order, newest first, timed by the maker's clock (the server does not send its own time: the
     owner's decision of 2 Dec 2026, no server change). Only the latest change shows: a record changed three times shows once.
   - Layer b, live while this page is open: each poll brings the rows changed since the last one; each is compared with the
     server's previous copy and described field by field ("status scheduled → done"), timed when this browser received it
     (within one poll of the server). This browser's own changes come back from the server too and are listed the same way.
     The feed lasts while the page is open.
   The same visibility as the rest of the app: the server sends only what this person's role may see. Every role the web
   lets in sees money, so money fields are shown. */
(function (G) {
  'use strict';
  if (!G.WEB) return;
  const { h } = G;
  const V = G.views;
  const P = () => G.phone();

  // ---------- what the server sent ----------
  const meta = new Map();     // 'col\u0000id' → { col, id, seq, at, by, deleted }
  const shadow = new Map();   // 'col\u0000id' → the server's last copy (JSON), to describe a live change field by field
  const live = [];            // layer b, newest first
  const LIVE_MAX = 500;
  // The app's own bookkeeping, not something a person did: delete markers, the Deleted items log's entries (the delete itself
  // is listed), and payment allocations (the payment is listed).
  const HIDE = new Set(['tombstones', 'deleted', 'allocations']);
  // …and the route's own keeping on a visit (replay Day 4, owner 10 Dec): its place in the drive order, the Optimize mark, taken
  // off the route — never shown as a person's change
  const SKIP = new Set(['updatedAt', 'updatedBy', 'createdAt', 'by', 'id', 'seq', 'numberedAt', 'order', 'orderDay', 'optWith', 'offRoute']);
  const primed = () => !!(P().sync && P().sync.lastOk);   // the first download is done: later rows are live changes
  const ar0 = G.applyRemote;
  G.applyRemote = rows => {
    const n = ar0(rows), isLive = primed();
    let added = 0;
    (rows || []).forEach(r => {
      if (!r || !r.col || r.id == null || HIDE.has(r.col)) return;
      const k = r.col + '\u0000' + r.id, prev = shadow.get(k), at = +r.updated_at || 0, data = r.deleted ? null : (r.data || {});
      const before = meta.get(k);
      if (before && +before.seq >= +r.seq) return;   // a copy already seen (fetched again behind the cursor)
      meta.set(k, { col: r.col, id: String(r.id), seq: +r.seq || 0, at, by: r.updated_by || '', deleted: !!r.deleted, created: !!data && !!data.createdAt && Math.abs((+data.updatedAt || 0) - (+data.createdAt || 0)) < 2000 });
      const was = prev ? JSON.parse(prev) : null;
      if (isLive && JSON.stringify(data) !== (prev || 'null')) {
        const fields = was && data ? diff(r.col, was, data) : [];
        // a change of nothing but the route's keeping (Optimize, a stop moved) is not listed
        if (!(was && data && !fields.length)) { live.unshift({ col: r.col, id: String(r.id), seq: +r.seq || 0, at: Date.now(), made: at, by: r.updated_by || '', kind: r.deleted ? 'deleted' : was ? 'changed' : 'added', fields, was, now: data }); added++; }
      }
      shadow.set(k, data ? JSON.stringify(data) : null);
    });
    if (live.length > LIVE_MAX) live.length = LIVE_MAX;
    return n;
  };
  G.webActivity = () => ({ live: live.slice(), latest: [...meta.values()] });   // for the tests

  // ---------- words ----------
  const NOUN = { customers: 'customer', properties: 'property', services: 'price-list item', quotes: 'quote', jobs: 'job', visits: 'visit', invoices: 'invoice', payments: 'payment',
    expenses: 'expense', notes: 'note', timesheets: 'time entry', pastInvoices: 'past invoice', pastImports: 'past-season upload', refunds: 'refund', deleted: 'deleted-items entry',
    allocations: 'payment allocation', leads: 'lead', leadEvents: 'lead history entry', settings: 'business settings' };
  const ICON = { customers: '👤', properties: '🏡', services: '🏷', quotes: '📄', jobs: '🔧', visits: '📅', invoices: '🧾', payments: '💵', expenses: '💸', notes: '📝', timesheets: '⏱', leads: '📥', leadEvents: '📥', settings: '⚙', refunds: '↩', allocations: '💵' };
  const MONEYF = /price|amount|total|rate|cost|paid|balance|deposit|credit/i;
  const label = f => f.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/Id$/, '').toLowerCase();
  const show = (f, v) => {
    if (v == null || v === '') return '—';
    if (typeof v === 'boolean') return v ? 'yes' : 'no';
    // Item 52 (7 Dec): a stored time (milliseconds since 1970) is shown as a date and time, not the raw number.
    if (typeof v === 'number' && v > 946684800000 && v < 4102444800000 && /At$|^at$|Until$|^start$|^end$/.test(f)) return when(v);
    if (typeof v === 'number') return MONEYF.test(f) ? G.money(v) : String(v);
    if (Array.isArray(v)) return v.length + (v.length === 1 ? ' item' : ' items');
    if (typeof v === 'object') return 'changed';
    const s = String(v); return s.length > 60 ? s.slice(0, 57) + '…' : s;
  };
  function diff(col, a, b) {
    const out = [];
    [...new Set(Object.keys(a).concat(Object.keys(b)))].forEach(f => {
      if (SKIP.has(f) || JSON.stringify(a[f]) === JSON.stringify(b[f])) return;
      const x = a[f], y = b[f];
      out.push(Array.isArray(x) || Array.isArray(y) || (x && typeof x === 'object') || (y && typeof y === 'object')
        ? [label(f), show(f, x), show(f, y), Array.isArray(x) || Array.isArray(y) ? 'list' : 'object'] : [label(f), show(f, x), show(f, y)]);
    });
    return out;
  }
  // A deleted record: the server empties it, so its name comes from the Deleted items log's copy, when this role holds it.
  const binned = (col, id) => { for (const e of G.all('deleted')) { const x = e.items && Array.isArray(e.items[col]) && e.items[col].find(y => y && y.id === id); if (x) return x; } return null; };
  const rec = (col, id) => (col === 'settings' ? G.db().settings : G.get(col, id)) || JSON.parse(shadow.get(col + '\u0000' + id) || 'null') || binned(col, id) || {};
  const cust = id => { const c = G.get('customers', id); return c ? c.name : ''; };
  function title(col, id) {
    const x = rec(col, id);
    switch (col) {
      case 'customers': return x.name || 'a customer';
      case 'properties': return x.address || cust(x.customerId) || 'a property';
      case 'jobs': return [x.title, cust(x.customerId)].filter(Boolean).join(' · ') || 'a job';
      case 'visits': { const j = G.get('jobs', x.jobId) || {}; return [x.date ? G.fmtShort(x.date) : '', cust(j.customerId) || j.title].filter(Boolean).join(' · ') || 'a visit'; }
      case 'quotes': case 'invoices': return [G.docNo(x), cust(x.customerId)].filter(Boolean).join(' · ');
      case 'payments': return [x.amount != null ? G.money(+x.amount || 0) : '', cust(x.customerId)].filter(Boolean).join(' · ') || 'a payment';
      case 'expenses': return [x.vendor || x.category, x.amount != null ? G.money(+x.amount || 0) : ''].filter(Boolean).join(' · ') || 'an expense';
      case 'leads': return x.name || x.phone || 'a lead';
      case 'leadEvents': { const l = G.get('leads', x.leadId) || {}; return [l.name || l.phone || 'a lead', x.kind].filter(Boolean).join(' · '); }
      case 'notes': return String(x.text || '').slice(0, 50) || 'a note';
      case 'timesheets': return [x.date ? G.fmtShort(x.date) : '', x.minutes ? G.fmtHours(x.minutes) : ''].filter(Boolean).join(' · ') || 'a time entry';
      case 'services': return x.name || 'a price-list item';
      case 'settings': return 'Business settings';
      default: return NOUN[col] || col;
    }
  }
  function href(col, id) {
    const x = rec(col, id);
    switch (col) {
      case 'customers': return '#/customer/' + id;
      case 'properties': return x.customerId ? '#/customer/' + x.customerId : '';
      case 'jobs': return '#/job/' + id;
      case 'visits': return '#/visit/' + id;
      case 'quotes': return '#/quote/' + id;
      case 'invoices': return '#/invoice/' + id;
      case 'payments': return x.invoiceId ? '#/invoice/' + x.invoiceId : x.customerId ? '#/customer/' + x.customerId : '#/payments';
      case 'expenses': return '#/expenses';
      case 'leads': return '#/lead/' + id;
      case 'leadEvents': return x.leadId ? '#/lead/' + x.leadId : '';
      case 'timesheets': return x.jobId ? '#/job/' + x.jobId : '';
      default: return '';
    }
  }
  const who = id => (id ? G.userName(id) : '') || 'Someone';
  const when = at => { if (!at) return ''; const d = new Date(at), t = d.toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' });
    return G.iso(d) === G.today() ? t : d.toLocaleDateString('en-CA', { month: 'short', day: 'numeric' }) + ' · ' + t; };
  const verb = k => k === 'deleted' ? 'deleted' : k === 'added' ? 'added' : 'changed';

  // ---------- filters ----------
  const F = () => G.state.filter.act || (G.state.filter.act = { who: '', col: '', when: 'today' });
  const since = w => { const t = new Date(); if (w === 'today') return new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
    if (w === 'week') { const d = new Date(t.getFullYear(), t.getMonth(), t.getDate()); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); } return 0; };
  const pass = (e, f) => (!f.who || e.by === f.who) && (!f.col || e.col === f.col) && e.at >= since(f.when);
  // One person's changes to one kind of record within 10 minutes are one line (replay Day 4, owner 10 Dec): several records →
  // "changed 25 visits". One record changed several times (each tick of Invoice look saves by itself) is one line saying what
  // is different at the end — "5 settings changed", or "put back as it was" (E1, owner 15 Dec: 27 saves read as 27 changes).
  // Deletes stay a line each.
  function grouped(list) {
    const out = [];
    list.forEach(e => { const g = out[out.length - 1];
      if (g && g.col === e.col && g.by === e.by && Math.abs(g.first - e.at) < 600000 && e.kind !== 'deleted' && g.kind !== 'deleted') {
        g.n++; g.first = e.at; g.ids.add(e.id); g.was = e.was; g.fields = g.fields.concat(e.fields || []); if (e.kind === 'added' && g.ids.size === 1) g.kind = 'added'; if (g.ids.size > 1 && e.kind !== g.kind) g.kind = 'changed'; }
      else out.push(Object.assign({ n: 1, first: e.at, ids: new Set([e.id]), fields: (e.fields || []).slice() }, e)); });
    // a setting kept inside a group (Invoice look's choices live in one "doc" setting) counts one by one
    const net = (a, b) => [...new Set(Object.keys(a || {}).concat(Object.keys(b || {})))].filter(f => !SKIP.has(f) && JSON.stringify((a || {})[f]) !== JSON.stringify((b || {})[f]))
      .reduce((n, f) => { const x = (a || {})[f], y = (b || {})[f]; return n + (x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x) && !Array.isArray(y) ? net(x, y) : 1); }, 0);
    out.forEach(g => { if (g.n > 1 && g.ids.size === 1 && g.kind === 'changed' && g.was && g.now) { g.fields = diff(g.col, g.was, g.now); g.net = net(g.was, g.now); } });
    return out;
  }
  const plural = noun => /business settings$/.test(noun) ? noun : /[^aeiou]y$/.test(noun) ? noun.slice(0, -1) + 'ies' : noun + 's';
  const line = (e, live) => { const many = e.ids && e.ids.size > 1, u = many ? '' : href(e.col, e.id), fl = many ? [] : (e.fields || []).filter(f => f[3] !== 'object').slice(0, 6);
    const ids = many ? [...e.ids] : [], names = ids.slice(0, 3).map(id => title(e.col, id)).join(' · ') + (ids.length > 3 ? ` · and ${ids.length - 3} more` : '');
    return `<a class="row act-row" ${u ? `href="${u}"` : ''} data-col="${h(e.col)}"><div class="avatar sm">${ICON[e.col] || '•'}</div><div class="main">
      <b>${h(who(e.by))} ${verb(e.kind)} ${many ? `${ids.length} ${h(plural(NOUN[e.col] || e.col))}` : h(NOUN[e.col] || e.col)}${!many && e.n > 1 ? (e.net === 0 ? ' · put back as it was' : e.net != null ? ` · ${e.net} ${e.col === 'settings' ? 'setting' : 'field'}${e.net === 1 ? '' : 's'} changed` : ` · ${e.n} changes`) : ''}</b><small>${h(many ? names : title(e.col, e.id))}</small>
      ${live && fl.length ? `<small class="act-fields">${fl.map(f => `${h(f[0])} ${h(f[1])} → ${h(f[2])}`).join(' · ')}</small>` : ''}</div>
      <span class="act-at">${h(when(e.at))}</span></a>`; };

  V.activity = {
    title: 'Activity', tab: 'activity',
    render() {
      const f = F(), people = [...new Set([...meta.values()].map(m => m.by).filter(Boolean))].map(id => [id, who(id)]).sort((a, b) => a[1].localeCompare(b[1]));
      const cols = [...new Set([...meta.values()].map(m => m.col))].sort((a, b) => (NOUN[a] || a).localeCompare(NOUN[b] || b));
      const L = grouped(live.filter(e => pass(e, f)));
      const A = grouped([...meta.values()].filter(m => pass(m, f)).sort((a, b) => b.seq - a.seq).map(m => Object.assign({ kind: m.deleted ? 'deleted' : m.created ? 'added' : 'changed' }, m)));
      const max = G.state.actMore || 200;
      return `<div class="act-filters">
          ${G.chips('actWhen', [['today', 'Today'], ['week', 'This week'], ['all', 'All']], f.when)}
          <select id="actWho" aria-label="Person"><option value="">Everyone</option>${people.map(([id, n]) => `<option value="${h(id)}" ${f.who === id ? 'selected' : ''}>${h(n)}</option>`).join('')}</select>
          <select id="actCol" aria-label="Kind of record"><option value="">Every kind of record</option>${cols.map(c => `<option value="${h(c)}" ${f.col === c ? 'selected' : ''}>${h(NOUN[c] || c)}</option>`).join('')}</select></div>
        <div class="section-h"><h2>Live · since this page opened</h2></div><p class="small muted act-note">Timed when this browser received each change (within seconds).</p>
        ${L.length ? `<div class="list act-live">${L.map(e => line(e, true)).join('')}</div>` : G.empty('Nothing has changed since this page opened. Changes appear here within seconds.')}
        <div class="section-h"><h2>Latest change to each record</h2></div><p class="small muted act-note">Newest first, in the order the server received them. Times are from the clock of the phone or computer that made the change.</p>
        ${A.length ? `<div class="list act-latest">${A.slice(0, max).map(e => line(e, false)).join('')}</div>${A.length > max ? '<button class="btn alt block" data-act="actMore">Show more</button>' : ''}` : G.empty('No changes in this period.')}
        <p class="small muted pad-l">The server keeps only the latest change of each record; changes made while this page is open are listed in full above.</p>`;
    },
    after(root) {
      const w = root.querySelector('#actWho'), c = root.querySelector('#actCol');
      if (w) w.onchange = () => { F().who = w.value; G.render(); };
      if (c) c.onchange = () => { F().col = c.value; G.render(); };
    }
  };
  G.act('filter', ((orig) => d => { if (d.key === 'actWhen') { F().when = d.val; G.render(); return; } orig(d); })(G.actions.filter));
  G.act('actMore', () => { G.state.actMore = (G.state.actMore || 200) + 200; G.render(); });

  // ---------- on Today: a live strip ----------
  if (V.home) {
    const home0 = V.home.render;
    V.home.render = function (id) {
      if (!G.show('todayActivity')) return home0.call(this, id);   // its own tick in Display (Sunday pack)
      const recent = grouped(live.slice(0, 40)).slice(0, 5);
      const strip = `<div class="card act-strip"><div class="head-row"><h3 class="grow">Activity · live</h3><a class="small" href="#/activity">All activity ›</a></div>
        ${recent.length ? `<div class="list">${recent.map(e => line(e, true)).join('')}</div>` : '<p class="small muted">Changes from the team appear here as they happen.</p>'}</div>`;
      return strip + home0.call(this, id);
    };
  }
})(window.G);

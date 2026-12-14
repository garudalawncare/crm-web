/* Garuda CRM, web version — lists as tables, with the record beside them (stage W5). Loaded after board.js, web page only.
   - From 900 px wide, the lists (Leads, Customers, Jobs, Quotes, Invoices, Payments, Expenses) show as tables. The
     phone's own filters, search, month pickers and summaries stay as they are above the table, and the table holds
     exactly the records the phone's list would, in its order (sorting is per column, on request).
     - Lists built from a shared row-builder (invoices, quotes, jobs, payments, expenses) get the table in its place,
       only while the list screen itself is drawn; a record page's own lists (a customer's invoices) stay as they are.
     - Lists built inline (customers, leads) are turned into the table from their own rows' links.
   - Money columns are summed in a totals row. A header sorts by that column (again: the other way; a third time: back
     to the list's own order).
   - From 1280 px, choosing a row opens the record beside the table (the address follows: #/customers/<id>), with
     "Open full page" and ✕. Between 900 and 1280 px a row opens the record's page as on a phone.
   - ↑ / ↓ move between rows (and the record beside follows); Enter opens the chosen row. */
(function (G) {
  'use strict';
  if (!G.WEB) return;
  const { h, money } = G;
  const V = G.views;
  const wide = () => window.matchMedia('(min-width: 900px)').matches, split = () => window.matchMedia('(min-width: 1280px)').matches;
  const cap = s => String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1);
  const badge = (s, pre = '') => `<span class="badge b-${pre}${h(s)}">${h(cap(s))}</span>`;
  const day = d => d ? G.fmtDateY(d) : '';

  // ---------- the columns: [title, value (sorts), shown (html; default the value), kind ('money' summed / 'num')] ----------
  let lastVisit = null;   // customer id → last done visit (worked out once per table)
  const lastVisits = () => { const jc = {}; G.all('jobs').forEach(j => { jc[j.id] = j.customerId; }); const m = {};
    G.all('visits').forEach(v => { if (v.status !== 'done') return; const c = jc[v.jobId]; if (c && (!m[c] || v.date > m[c])) m[c] = v.date; }); return m; };
  const K = {
    customers: { rec: 'customer', get: id => G.get('customers', id), before: () => { lastVisit = lastVisits(); }, cols: [
      ['Name', c => c.name, c => `<b>${h(c.name)}</b>${c.company ? `<small>${h(c.company)}</small>` : ''}${c.prospect ? ' ' + badge('prospect') : ''}`],
      ['Phone', c => G.phoneFmt(c.phone || c.phone2 || '')],
      ['Address', c => (G.propsOf(c.id)[0] || {}).address || c.billingAddress || ''],
      ['Owing', c => G.customerBalance(c.id), null, 'money'],
      ['Last visit', c => lastVisit[c.id] || '', c => h(day(lastVisit[c.id]))],
      ['Tags', c => (c.tags || []).join(', ')]] },
    leads: { rec: 'lead', get: id => G.get('leads', id), cols: [
      ['Name', l => l.name || l.phone || '', l => `<b>${h(l.name || G.phoneFmt(l.phone || '') || 'No name')}</b>`],
      ['Phone', l => G.phoneFmt(l.phone || l.phone2 || '')],
      ['Source', l => l.source || ''],
      ['Status', l => l.status, l => badge(l.status, 'lead-')],
      ['Asked', l => String(l.asked || '').slice(0, 80)],
      ['Last activity', l => +l.statusAt || +l.created || 0, l => h(day(G.iso(new Date(+l.statusAt || +l.created || Date.now()))))],
      ['Quoted', l => l.quotedPrice != null ? +l.quotedPrice : null, l => l.quotedPrice != null ? money(+l.quotedPrice) : '', 'num']] },
    invoices: { rec: 'invoice', cols: [
      ['Number', i => +i.num || 0, i => h(G.listNo ? G.listNo(i) : G.docNo(i))],   // number first, no "#" (owner, 13 Dec)
      ['Customer', i => G.customer(i.customerId).name],
      ['Issued', i => i.issued || '', i => h(day(i.issued))],
      ['Due', i => i.due || '', i => h(day(i.due))],
      ['Status', i => G.invStatus(i), i => G.invBadge(i)],
      ['Total', i => G.calcDoc(i).total, null, 'money'],
      ['Balance', i => G.isOpenInv(i) ? G.balanceOf(i) : 0, null, 'money']] },
    quotes: { rec: 'quote', cols: [
      ['Number', q => +q.num || 0, q => h(G.docNo(q))],
      ['Customer', q => G.customer(q.customerId).name],
      ['Title', q => q.title || ''],
      ['Created', q => q.created || '', q => h(day(q.created))],
      ['Status', q => G.quoteStatus(q), q => badge(G.quoteStatus(q))],
      ['Total', q => G.calcDoc(q).total, null, 'money']] },
    jobs: { rec: 'job', cols: [
      ['Number', j => +j.num || 0, j => h(G.jobNo(j))],
      ['Customer', j => G.customer(j.customerId).name],
      ['Title', j => j.title || ''],
      ['Schedule', j => G.ruleText(j.rule)],
      ['Next', j => { const n = G.jobNext(j); return n && n.date ? n.date : ''; }, j => { const n = G.jobNext(j); return n ? `<span class="${n.overdue ? 'red-t' : ''}">${h(n.date && !n.overdue ? day(n.date) : G.nextText(n))}</span>` : ''; }],
      ['Done', j => G.jobVisits(j.id).filter(v => v.status === 'done').length, null, 'num'],
      ['Status', j => j.rule && j.rule.paused && j.status === 'active' ? 'paused' : j.status, j => badge(j.rule && j.rule.paused && j.status === 'active' ? 'paused' : j.status)]] },
    payments: { link: p => !p.refund ? '' : p.invoiceId && G.get('invoices', p.invoiceId) ? '#/invoice/' + p.invoiceId : '#/customer/' + p.customerId,
      act: p => p.refund ? '' : `data-act="payOpen" data-id="${h(p.id)}"`, cols: [   // a payment opens itself (replay Day 1, 10 Dec)
      ['Date', p => p.date || '', p => h(day(p.date))],
      ['Customer', p => G.customer(p.customerId).name],
      ['Method', p => p.method || ''],
      ['For', p => { const i = G.get('invoices', p.invoiceId); return i ? 'Invoice ' + G.docNo(i) : p.quoteId ? 'Deposit' : 'Credit'; }],   // item 63 (7 Dec)
      ['Reference', p => p.ref || ''],
      ['Amount', p => +p.amount || 0, null, 'money']] },
    expenses: { act: e => `data-act="editExpense" data-id="${h(e.id)}"`, cols: [
      ['Date', e => e.date || '', e => h(day(e.date))],
      ['Vendor', e => e.vendor || ''],
      ['Category', e => e.category || ''],
      ['Method', e => e.method || ''],
      ['Job', e => { const j = G.get('jobs', e.jobId); return j ? G.jobNo(j) + ' ' + G.customer(j.customerId).name : ''; }],
      ['Note', e => e.note || ''],
      ['Receipt', e => e.photoId ? 'yes' : '', e => e.photoId ? '🧾' : ''],   // item 51 (7 Dec)
      ['Amount', e => +e.amount || 0, null, 'money'],
      ['Tax', e => +e.tax || 0, null, 'money']] }
  };
  const S = kind => (G.state.wtSort || (G.state.wtSort = {}))[kind] || null;
  function table(kind, list, sel) {
    const k = K[kind]; if (k.before) k.before();
    const s = S(kind); let rows = list.slice();
    if (s) { const f = k.cols[s.i][1]; rows.sort((a, b) => { const x = f(a), y = f(b); const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x == null ? '' : x).localeCompare(String(y == null ? '' : y), 'en-CA', { numeric: true }); return s.dir * c; }); }
    const cell = (c, r) => { const v = c[1](r); return c[3] === 'money' ? money(+v || 0) : c[2] ? c[2](r) : h(v == null ? '' : String(v)); };
    const sums = k.cols.map(c => c[3] === 'money' ? rows.reduce((t, r) => t + (+c[1](r) || 0), 0) : null);
    const href = r => k.link ? k.link(r) : k.rec ? '#/' + k.rec + '/' + r.id : '';
    return `<div class="wt-wrap"><table class="wt" data-kind="${kind}"><thead><tr>${k.cols.map((c, i) => `<th class="${c[3] ? 'num' : ''}" data-act="wtSort" data-kind="${kind}" data-i="${i}" aria-sort="${s && s.i === i ? (s.dir > 0 ? 'ascending' : 'descending') : 'none'}">${h(c[0])}${s && s.i === i ? (s.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(r => `<tr data-id="${h(r.id)}" ${href(r) ? `data-href="${h(href(r))}"` : ''} ${k.act ? k.act(r) : ''} class="${sel === r.id ? 'sel' : ''}" tabindex="-1">${k.cols.map(c => `<td class="${c[3] ? 'num' : ''}">${cell(c, r)}</td>`).join('')}</tr>`).join('')}</tbody>
      ${sums.some(x => x != null) ? `<tfoot><tr>${sums.map((x, i) => `<td class="${x != null ? 'num' : ''}">${i === 0 ? `<b>${rows.length} · Total</b>` : x != null ? `<b>${money(x)}</b>` : ''}</td>`).join('')}</tr></tfoot>` : ''}</table></div>`;
  }
  G.act('wtSort', d => { const all = G.state.wtSort || (G.state.wtSort = {}), i = +d.i, s = all[d.kind];
    all[d.kind] = !s || s.i !== i ? { i, dir: 1 } : s.dir > 0 ? { i, dir: -1 } : null; G.render(); });

  // ---------- the lists ----------
  let drawing = '';   // the list screen being drawn (its row-builder gives the table)
  const BUILDERS = { invoiceRows: 'invoices', quoteRows: 'quotes', jobRows: 'jobs', paymentRows: 'payments', expenseRows: 'expenses' };
  Object.entries(BUILDERS).forEach(([b, kind]) => { const b0 = G[b]; if (!b0) return;
    G[b] = function (list) { return drawing === kind && wide() ? table(kind, list, G.state.wtSel) : b0.apply(this, arguments); }; });
  const INLINE = { customers: /^#\/customer\/([^/?#]+)$/, leads: /^#\/lead\/([^/?#]+)$/ };
  Object.keys(K).forEach(name => {
    const v = V[name]; if (!v) return;
    const r0 = v.render, a0 = v.after;
    v.render = function (id) { drawing = name; G.state.wtSel = id || null; try { return r0.apply(this, arguments); } finally { drawing = ''; } };
    v.after = function (root, id) {
      if (a0) a0.apply(this, arguments);
      if (!wide()) return;
      if (INLINE[name]) for (const list of root.querySelectorAll('.list')) {
        const as = [...list.children].map(x => x.matches('a.row') ? x : x.querySelector('a.row')).filter(Boolean);
        const ids = as.map(a => (INLINE[name].exec(a.getAttribute('href') || '') || [])[1]);
        if (!as.length || ids.some(x => !x) || as.length !== list.children.length) continue;
        const t = document.createElement('div'); t.innerHTML = table(name, ids.map(K[name].get).filter(Boolean), id || null); list.replaceWith(t.firstChild);
      }
      if (id && K[name].rec && split()) beside(root, name, K[name].rec, id);
      const keep = G.state.wtKeep; if (keep && keep.name === name) { G.state.wtKeep = null; setTimeout(() => window.scrollTo(0, keep.y), 0); }
    };
  });

  // ---------- the record beside the table (1280 px and wider) ----------
  function beside(root, name, rec, id) {
    const v = V[rec]; if (!v) return;
    const left = document.createElement('div'); left.className = 'md-list';
    while (root.firstChild) left.appendChild(root.firstChild);
    const right = document.createElement('section'); right.className = 'md-detail'; right.setAttribute('aria-label', 'The chosen record');
    let html; try { html = v.render(id); } catch (e) { html = G.notFound(); }
    right.innerHTML = `<div class="md-head"><a class="btn alt sm" href="#/${rec}/${h(id)}">Open full page</a><a class="btn alt sm md-close" href="#/${name}" aria-label="Close">✕</a></div><div class="md-body">${html}</div>`;
    const wrap = document.createElement('div'); wrap.className = 'md'; wrap.append(left, right); root.appendChild(wrap);
    try { if (v.after) v.after(right.querySelector('.md-body'), id); } catch (e) { /* the record page's own extras */ }
    if (G.fillPhotos) G.fillPhotos(right);
    G.setTitle(V[name].title || '');
  }
  const listOf = () => { const n = (location.hash.replace(/^#\/?/, '') || '').split('/')[0]; return K[n] ? n : ''; };
  function choose(tr) {
    if (!tr) return; const name = listOf(), k = K[name];
    if (k && k.rec && split() && tr.dataset.id && !k.link) { G.state.wtKeep = { name, y: window.scrollY }; location.hash = '#/' + name + '/' + tr.dataset.id; return; }
    if (tr.dataset.href) location.hash = tr.dataset.href;
  }
  document.addEventListener('click', e => { const tr = e.target.closest('table.wt tbody tr'); if (!tr || e.target.closest('a,button') || tr.hasAttribute('data-act')) return; choose(tr); });
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || G.sheetOpen() || !['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) return;
    const t = e.target; if (t && (/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(t.tagName) || t.isContentEditable)) return;
    const tb = document.querySelector('#view table.wt tbody'); if (!tb || !tb.rows.length) return;
    const rows = [...tb.rows], cur = rows.findIndex(r => r.classList.contains('sel'));
    if (e.key === 'Enter') { if (cur >= 0) { e.preventDefault(); const r = rows[cur]; if (r.hasAttribute('data-act')) r.click(); else if (r.dataset.href) location.hash = r.dataset.href; } return; }
    e.preventDefault();
    const next = rows[Math.max(0, Math.min(rows.length - 1, cur < 0 ? 0 : cur + (e.key === 'ArrowDown' ? 1 : -1)))];
    const name = listOf(), k = K[name];
    if (k && k.rec && !k.link && split()) { G.state.wtKeep = { name, y: window.scrollY }; location.hash = '#/' + name + '/' + next.dataset.id; }
    else { rows.forEach(r => r.classList.toggle('sel', r === next)); G.state.wtSel = next.dataset.id; next.scrollIntoView({ block: 'nearest' }); }
  });
  // crossing a width where the layout changes draws the screen again
  ['(min-width: 900px)', '(min-width: 1280px)'].forEach(q => window.matchMedia(q).addEventListener('change', () => { try { G.render(); } catch (e) { /* not ready */ } }));
  G.webTable = table;   // for the tests
})(window.G);

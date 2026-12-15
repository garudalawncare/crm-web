/* Garuda CRM — Reports.
   Rules: every number can be tapped to see the records behind it (and they add up to exactly that
   number); every tab has a date range (or as-of date) and exports what it shows. */
(function (G) {
  'use strict';
  const { h, money, r2 } = G;
  const V = G.views = G.views || {};

  // ---------- date ranges ----------
  // The owner's order (Sunday pack, 14 Dec): Custom third; Custom starts on the most recent March 1 (a whole season so far).
  const PRESETS = [['this_month', 'This month'], ['last_month', 'Last month'], ['custom', 'Custom'], ['this_quarter', 'This quarter'], ['this_year', 'This year'], ['last_year', 'Last year'], ['all', 'All time']];
  G.seasonStart = t => (t.slice(5) >= '03-01' ? t.slice(0, 4) : String(+t.slice(0, 4) - 1)) + '-03-01';
  const monthStart = d => d.slice(0, 7) + '-01';
  const monthEnd = d => G.addDays(G.addMonths(monthStart(d), 1), -1);
  G.reportRange = function () {
    const st = G.state.filter.rep || (G.state.filter.rep = { p: 'this_month' }), t = G.today();
    let from, to;
    if (st.p === 'this_month') { from = monthStart(t); to = t; }
    else if (st.p === 'last_month') { from = G.addMonths(monthStart(t), -1); to = monthEnd(from); }
    else if (st.p === 'this_quarter') { const q = Math.floor((+t.slice(5, 7) - 1) / 3) * 3 + 1; from = t.slice(0, 4) + '-' + G.pad(q) + '-01'; to = t; }
    else if (st.p === 'this_year') { from = t.slice(0, 4) + '-01-01'; to = t; }
    else if (st.p === 'last_year') { const y = +t.slice(0, 4) - 1; from = y + '-01-01'; to = y + '-12-31'; }
    else if (st.p === 'all') {
      // Earliest to latest record (never a fixed far-off date, so month-by-month charts stay short).
      const ds = [].concat(G.all('invoices').map(i => i.issued), G.all('payments').map(p => p.date), G.all('expenses').map(e => e.date), G.all('visits').filter(v => v.status === 'done').map(v => v.date)).filter(Boolean).sort();
      from = ds[0] && ds[0] < t ? ds[0] : t; to = ds.length && ds[ds.length - 1] > t ? ds[ds.length - 1] : t;
    }
    else { from = st.from || G.seasonStart(t); to = st.to || t; }
    // Comparison: the same period one step back (month → previous month, year → previous year…).
    let pFrom, pTo;
    if (st.p === 'this_year' || st.p === 'last_year') { pFrom = G.addMonths(from, -12); pTo = G.addMonths(to, -12); }
    else if (st.p === 'this_quarter') { pFrom = G.addMonths(from, -3); pTo = G.addMonths(to, -3); }
    else if (st.p === 'this_month' || st.p === 'last_month') { pFrom = G.addMonths(from, -1); pTo = G.addMonths(to, -1); }
    else { const n = G.daysBetween(from, to) + 1; pTo = G.addDays(from, -1); pFrom = G.addDays(pTo, -(n - 1)); }
    const lbl = (f, t) => `${G.fmtShort(f)} – ${G.fmtShort(t)}${f.slice(0, 4) !== G.today().slice(0, 4) || t.slice(0, 4) !== G.today().slice(0, 4) ? ' ' + t.slice(0, 4) : ''}`;
    if (st.p === 'all') return { from, to, pFrom: '0000-01-01', pTo: '0000-01-02', label: 'All time (' + lbl(from, to) + ')', pLabel: '', all: true };
    return { from, to, pFrom, pTo, label: lbl(from, to), pLabel: lbl(pFrom, pTo) };
  };
  const rangeBar = (compare = false) => {
    const st = G.state.filter.rep || { p: 'this_month' }, R = G.reportRange();
    return `<div class="chips">${PRESETS.map(([k, t]) => `<button class="chip ${st.p === k ? 'on' : ''}" data-act="repRange" data-val="${k}">${t}</button>`).join('')}</div>
      ${st.p === 'custom' ? `<div class="grid2">${G.fld('From', 'rFrom', R.from, 'date', 'data-act-change="repFrom"')}${G.fld('To', 'rTo', R.to, 'date', 'data-act-change="repTo"')}</div>` : ''}
      <p class="small muted pad-l">${h(R.label)}${R.all || !compare ? '' : ' · compared with ' + h(R.pLabel)}</p>`;
  };
  // Custom keeps the dates the person picked for it; until they pick, the most recent March 1 to today.
  G.act('repRange', d => { const st = G.state.filter.rep || {}; G.state.filter.rep = { p: d.val, from: st.from || '', to: st.to || '' }; G.render(); });
  G.actChange.repFrom = el => { G.state.filter.rep.from = el.value; G.render(); };
  G.actChange.repTo = el => { G.state.filter.rep.to = el.value; G.render(); };

  // ---------- data in a period ----------
  const inR = (d, f, t) => G.inRange(d || '', f, t);
  const net = i => { const t = G.calcDoc(i); return r2(t.sub - t.disc); };
  const Q = {
    invs: (f, t) => G.all('invoices').filter(i => G.isSale(i) && inR(i.issued, f, t)),
    pays: (f, t) => G.moneyIn().filter(p => inR(p.date, f, t)),
    exps: (f, t) => G.all('expenses').filter(e => inR(e.date, f, t)),
    time: (f, t) => G.all('timesheets').filter(x => inR(x.date, f, t))
  };
  const rate = () => +G.db().settings.labourRate || 0;
  const sum = (xs, fn) => r2(xs.reduce((a, x) => a + fn(x), 0));
  const totalsFor = (f, t) => {
    const invs = Q.invs(f, t), pays = Q.pays(f, t), exps = Q.exps(f, t), ts = Q.time(f, t);
    const sales = sum(invs, net), tax = sum(invs, i => G.calcDoc(i).tax), recv = sum(pays, p => +p.amount || 0);
    const exp = sum(exps, e => (+e.amount || 0) - (+e.tax || 0)), itc = sum(exps, e => +e.tax || 0);
    const lab = sum(ts, x => r2((+x.minutes || 0) / 60 * rate()));
    return { invs, pays, exps, ts, sales, tax, recv, exp, itc, lab, profit: r2(sales - exp - lab) };
  };

  // ---------- drill-down ----------
  // Each tappable number registers a function that returns the rows behind it.
  let drills = {};
  const drillable = (key, fn) => { drills[key] = fn; return `data-act="drill" data-k="${key}"`; };
  G.act('drill', d => {
    const fn = drills[d.k]; if (!fn) return;
    const { title, rows, unit } = fn();
    const total = r2(rows.reduce((a, r) => a + (+r.amount || 0), 0));
    // unit: [one, many] — a count of records with no money (the lead report); each row shows its own note instead.
    const head = unit ? `<span class="muted small">count</span><div class="big">${rows.length} ${h(unit[rows.length === 1 ? 0 : 1])}</div>`
      : `<span class="muted small">${rows.length} record${rows.length === 1 ? '' : 's'} · total</span><div class="big">${money(total)}</div>`;
    G.openSheet(`<h2>${h(title)}</h2><div class="card">${head}</div>
      ${rows.length ? `<div class="list">${rows.map(r => `<a class="row" ${r.href ? `href="${r.href}"` : ''}><div class="avatar sm">${r.icon || '•'}</div><div class="main"><b>${h(r.title)}</b><small>${h(r.sub || '')}</small></div>${unit ? `<span class="amt">${h(r.note || '')}</span>` : `<span class="amt ${r.amount < 0 ? 'owe' : ''}">${money(r.amount)}</span>`}</a>`).join('')}</div>` : G.empty('Nothing in this period.')}
      <div class="actions"><button class="btn alt lockdep" id="drCsv">${G.lockMark()}Export (Excel)</button><button class="btn alt" data-act="close">Close</button></div>`);
    G.$('#drCsv').onclick = () => { const R = G.reportRange(); G.xlsxExport({ title, base: title, sheets: [{ name: 'Records', rows: unit ? [['Record', 'Details', 'Note']].concat(rows.map(r => [r.title, r.sub, r.note || ''])) : [['Record', 'Details', 'Amount']].concat(rows.map(r => [r.title, r.sub, +r.amount || 0])) }], from: R.from, to: R.to }); };
    G.drillLast = { title, rows, total, unit };
  });
  const invRows = (invs, fn = net) => invs.map(i => ({ href: `#/invoice/${i.id}`, icon: '🧾', title: `${G.docNo(i)} · ${G.customer(i.customerId).name}`, sub: G.fmtDateY(i.issued), amount: fn(i) }));
  const payRows = ps => ps.map(p => ({ href: p.invoiceId ? `#/invoice/${p.invoiceId}` : `#/customer/${p.customerId}`, icon: '💵', title: G.customer(p.customerId).name, sub: `${G.fmtDateY(p.date)} · ${p.method}${p.invoiceId ? '' : ' · credit'}`, amount: +p.amount || 0 }));
  const expRows = (es, fn = e => r2((+e.amount || 0) - (+e.tax || 0))) => es.map(e => ({ icon: '💸', title: e.vendor || e.category, sub: `${G.fmtDateY(e.date)} · ${e.category}`, amount: fn(e) }));
  const timeRows = ts => ts.map(x => { const j = G.get('jobs', x.jobId) || {}; return { href: `#/job/${j.id}`, icon: '⏱', title: G.customer(j.customerId).name, sub: `${G.fmtDateY(x.date)} · ${G.fmtHours(x.minutes)}`, amount: r2(x.minutes / 60 * rate()) }; });

  // ---------- small UI helpers ----------
  const delta = (now, before) => {
    if (!before && !now) return '<span class="delta">—</span>';
    if (!before) return '<span class="delta up">new</span>';
    const p = Math.round((now - before) / Math.abs(before) * 100);
    return `<span class="delta ${p > 0 ? 'up' : p < 0 ? 'down' : ''}">${p > 0 ? '▲' : p < 0 ? '▼' : '='} ${Math.abs(p)}%</span>`;
  };
  const stat = (label, value, attr, extra = '', warn = false) => `<a class="stat ${warn ? 'warn' : ''}" ${attr}><b>${money(value)}</b><span>${label}</span>${extra}</a>`;
  // Each report registers what it shows; the PDF and CSV buttons use exactly those rows.
  let exportRows = null;
  const setExport = (name, rows, meta = {}) => { exportRows = Object.assign({ name, rows }, meta); };
  G.act('repExport', () => {
    if (!exportRows) return;
    const def = LIST.flatMap(x => x[1]).find(x => x[0] === curReport) || [], R = G.reportRange();
    const title = exportRows.title || def[2] || 'Report';
    G.xlsxExport({ title, base: title, sheets: exportRows.sheets || [{ name: title, rows: exportRows.rows }], from: R.from, to: R.to, filter: exportRows.sub && exportRows.sub !== R.label ? exportRows.sub : '' });
  });
  G.act('repPdf', () => {
    if (!exportRows) return;
    const def = LIST.flatMap(x => x[1]).find(x => x[0] === curReport) || [];
    G.pdfReport({ title: exportRows.title || def[2] || 'Report', sub: exportRows.sub || G.reportRange().label, rows: exportRows.rows, summary: exportRows.summary, name: exportRows.name });
  });

  // A list of reports; each opens full screen with its own PDF / CSV buttons.
  const LIST = [
    ['Overview', [
      ['health', '📊', 'Business health', 'Everything on one page, like your Ledger: money, customers, ledger']]],
    ['Money', [
      ['invoices', '🧾', 'Invoice report', 'Every invoice in order — paid, unpaid, overdue'],
      ['payments', '💵', 'Payment report', 'Money received, by method'],
      ['expenses', '💸', 'Expense report', 'Spending by category'],
      ['aging', '⏳', 'Unpaid invoices (aging)', 'Who owes you and how late'],
      ['summary', '📈', 'Profit & loss · tax', 'Sales, expenses, profit and tax to remit'],
      ['money', '📅', 'This week', 'This week compared with last week']]],
    ['Work', [
      ['jobs', '🔧', 'Job profitability', 'Profit and margin per job'],
      ['services', '🏷', 'Product & service report', 'Sales per service'],
      ['days', '🚚', 'Days & routes', 'Work done per day, $ per hour'],
      ['time', '⏱', 'Time clock report', 'Hours worked per job']]],
    ['How the business is doing', [
      ['collect', '🎯', 'Collection & chase list', 'Share of invoiced money collected · who owes and has stopped'],
      ['areas', '🗺', 'Revenue by area', 'Money, jobs and average ticket per postal area'],
      ['pricing', '💲', 'Pricing check', 'Price spread per service · customers below your price'],
      ['perhour', '⏱', '$ per hour by property', 'Which lawns pay well for the time they take'],
      ['booked', '📆', 'Booked revenue', 'What the next 30 and 60 days are worth'],
      ['mix', '🔁', 'New vs returning', 'Where the money comes from · top 10 share'],
      ['seasons', '📅', 'Season vs season', 'Who came back, who did not, who spends more or less']]],
    ['Customers', [
      ['customers', '👥', 'Customer report', 'Revenue per customer, customers gone quiet'],
      ['props', '🏡', 'Last service date', 'Properties not serviced lately'],
      ['quotes', '📄', 'Quote win rate', 'Last 12 months'],
      ['leads', '📥', 'Lead report', 'Enquiries per week by source, quoted to won, first contact, lost reasons']]]
  ];
  let curReport = '';

  V.reports = {
    title: 'Reports', tab: 'more',
    render(id) {
      drills = {}; exportRows = null; curReport = id || '';
      // Each report picks its own default range the first time it opens: the invoice report lists
      // every invoice in sequence (all time); the others start on this month.
      if (!id || !R[id]) G.state.filter.rep = null;
      else if (!G.state.filter.rep) G.state.filter.rep = { p: id === 'invoices' ? 'all' : id === 'health' ? 'this_year' : 'this_month' };
      if (!id || !R[id]) {
        const t = G.today(), m = totalsFor(monthStart(t), t), owing = G.all('invoices').filter(G.isOpenInv), ow = sum(owing, G.balanceOf);
        const go = (rep, preset) => `href="#/reports/${rep}" data-set-filter="rep:${preset}"`;
        const snap = `<div class="section-h"><h2>${h(G.parse(t).toLocaleDateString('en-CA', { month: 'long' }))} so far</h2></div><div class="stats">
          ${stat('Invoiced (incl. tax)', sum(m.invs, i => G.calcDoc(i).total), go('invoices', 'this_month'))}
          ${stat('Cash received (credit included)', m.recv, go('payments', 'this_month'))}
          ${stat('Expenses (excl. ' + G.taxName() + ')', m.exp, go('expenses', 'this_month'))}
          ${stat('Profit (excl. ' + G.taxName() + ')', m.profit, go('summary', 'this_month'), '', m.profit < 0)}
          ${stat(`Unpaid invoices · ${owing.length}`, ow, `href="#/reports/aging"`, '', owing.some(i => G.invStatus(i) === 'overdue'))}
          ${stat(G.taxName() + ' to remit', r2(m.tax - m.itc), go('summary', 'this_month'))}</div>`;
        return `<a class="btn block big-btn" href="#/reports/health">📊 Business health</a>` + snap + LIST.filter(([sec]) => sec !== 'Overview').map(([sec, items]) => `<div class="section-h"><h2>${sec}</h2></div><div class="list">${items.map(([k, i, t, sub]) => `<a class="row" href="#/reports/${k}"><div class="avatar sm">${i}</div><div class="main"><b>${h(t)}</b><small>${h(sub)}</small></div><span class="muted">›</span></a>`).join('')}</div>`).join('')
          + `<div class="section-h"><h2>Export everything (Excel)</h2></div><div class="actions wrap-actions">${[['exportInvoices', 'Invoices'], ['exportPayments', 'Payments'], ['exportJobs', 'Jobs'], ['custCsv', 'Customers'], ['exportQbo', 'QuickBooks']].map(([a, t]) => `<button class="btn alt lockdep" data-act="spaceExport" data-do="${a}">${G.lockMark()}${t}</button>`).join('')}</div>`;
      }
      const def = LIST.flatMap(x => x[1]).find(x => x[0] === id);
      G.setTitle(def[2]);
      const body = R[id]();
      return `<div class="actions rep-actions"><button class="btn" data-act="repPdf">📄 PDF</button><button class="btn alt lockdep" data-act="repExport">${G.lockMark()}⬇ Excel</button></div>` + body;
    }
  };
  const R = {};
  const S = () => G.db().settings;

  // ---- invoice report: every invoice in number order, paid / unpaid ----
  R.invoices = () => {
    const rg = G.reportRange(), st = G.state.filter.invRep || 'all';
    const all = G.all('invoices').filter(i => i.status !== 'draft' && !i.opening && inR(i.issued, rg.from, rg.to)).sort((a, b) => (+b.num || 0) - (+a.num || 0));
    const S = G.invStatus, F = { all: () => true, unpaid: i => ['unpaid', 'partial', 'overdue'].includes(S(i)), paid: i => S(i) === 'paid', overdue: i => S(i) === 'overdue', void: i => S(i) === 'void' };
    const list = all.filter(F[st] || F.all), live = xs => xs.filter(i => i.status !== 'void');
    const total = i => G.calcDoc(i).total, paid = G.paidOn;
    const L = live(all), tot = sum(L, total), pd = sum(L, paid), bal = sum(L, G.balanceOf), n = k => all.filter(F[k]).length;
    const FL = live(list);
    setExport(`invoice-report-${rg.from}-${rg.to}`, [['Invoice #', 'Date', 'Customer', 'Status', 'Subtotal', 'Tax', 'Total', 'Paid', 'Balance', 'Due date']].concat(list.map(i => { const t = G.calcDoc(i); return [i.num, i.issued, G.customer(i.customerId).name, S(i), r2(t.sub - t.disc), t.tax, t.total, i.status === 'void' ? 0 : paid(i), G.balanceOf(i), i.due || '']; })),
      { summary: [['Invoices', String(list.length)], ['Invoiced', money(sum(FL, total))], ['Paid', money(sum(FL, paid))], ['Unpaid', money(sum(FL, G.balanceOf))]], sub: rg.label + (st === 'all' ? '' : ' · ' + st) });
    const rowsOf = (xs, fn) => xs.map(i => ({ href: `#/invoice/${i.id}`, icon: '🧾', title: `${G.docNo(i)} · ${G.customer(i.customerId).name}`, sub: `${G.fmtDateY(i.issued)} · ${S(i)}`, amount: fn(i) }));
    return rangeBar() + `<div class="chips">${[['all', 'All'], ['unpaid', 'Unpaid'], ['paid', 'Paid'], ['overdue', 'Overdue']].concat(n('void') ? [['void', 'Void']] : []).map(([k, t]) => `<button class="chip ${st === k ? 'on' : ''}" data-act="filter" data-key="invRep" data-val="${k}">${t} ${n(k)}</button>`).join('')}</div>
      <div class="stats">
        ${stat(`Invoiced · ${L.length}`, tot, drillable('ir_tot', () => ({ title: 'Invoiced (incl. tax)', rows: rowsOf(L, total) })))}
        ${stat('Paid', pd, drillable('ir_paid', () => ({ title: 'Paid on these invoices', rows: rowsOf(L.filter(i => paid(i) > 0), paid) })))}
        ${stat(`Unpaid · ${n('unpaid')}`, bal, drillable('ir_bal', () => ({ title: 'Unpaid balance', rows: rowsOf(L.filter(i => G.balanceOf(i) > 0), G.balanceOf) })), '', bal > 0)}
      </div>
      ${list.length ? `<div class="list">${list.slice(0, 500).map(i => { const s2 = S(i), b = G.balanceOf(i); return `<a class="row" href="#/invoice/${i.id}"><div class="main"><b>${h(G.docNo(i))} · ${h(G.customer(i.customerId).name)}</b><small>${h(G.fmtDateY(i.issued))}${s2 === 'partial' ? ' · owes ' + money(b) : ''}</small></div><div class="right"><span class="amt ${s2 === 'overdue' ? 'owe' : ''}">${money(total(i))}</span>${G.badge(s2)}</div></a>`; }).join('')}</div>
        ${list.length > 500 ? `<p class="small muted pad-l">Showing the newest 500 of ${list.length}. The PDF and CSV include all of them.</p>` : ''}` : G.empty('No invoices in this period.')}`;
  };

  // ---- payment report ----
  R.payments = () => {
    const rg = G.reportRange(), ps = Q.pays(rg.from, rg.to).slice().sort((a, b) => b.date.localeCompare(a.date)), by = {};
    ps.forEach(p => { const m = p.method || 'Other'; (by[m] = by[m] || []).push(p); });
    const tot = sum(ps, p => +p.amount || 0), invNum = p => { const i = p.invoiceId && G.get('invoices', p.invoiceId); return i ? G.docNo(i) : 'credit'; };
    const methods = Object.entries(by).map(([m, xs]) => ({ m, xs, t: sum(xs, p => +p.amount || 0) })).sort((a, b) => b.t - a.t);
    setExport(`payment-report-${rg.from}-${rg.to}`, [['Date', 'Customer', 'Method', 'Invoice', 'Amount', 'Note']].concat(ps.map(p => [p.date, G.customer(p.customerId).name, p.method, invNum(p), +p.amount || 0, p.note || p.ref || ''])).concat([[''], ['Method', 'Payments', 'Amount']], methods.map(x => [x.m, x.xs.length, x.t])),
      { summary: [['Payments', String(ps.length)], ['Cash received (credit included)', money(tot)]].concat(methods.slice(0, 2).map(x => [x.m, money(x.t)])) });
    return rangeBar() + `<div class="stats">${stat(`Cash received (credit included) · ${ps.length} payment${ps.length === 1 ? '' : 's'}`, tot, drillable('pr_all', () => ({ title: 'Payments received', rows: payRows(ps) })))}</div>
      ${methods.length ? `<div class="section-h"><h2>By method</h2></div><div class="list">${methods.map((x, k) => `<a class="row" ${drillable('pr_m' + k, () => ({ title: 'Paid by ' + x.m, rows: payRows(x.xs) }))}><div class="main"><b>${h(x.m)}</b><small>${x.xs.length} payment${x.xs.length === 1 ? '' : 's'}</small></div><span class="amt">${money(x.t)}</span></a>`).join('')}</div>
      <div class="section-h"><h2>All payments</h2></div><div class="list">${ps.slice(0, 500).map(p => `<a class="row" href="${p.invoiceId ? '#/invoice/' + p.invoiceId : '#/customer/' + p.customerId}"><div class="main"><b>${h(G.customer(p.customerId).name)}</b><small>${h(G.fmtDateY(p.date))} · ${h(p.method || '')} · ${h(invNum(p))}</small></div><span class="amt">${money(p.amount)}</span></a>`).join('')}</div>` : G.empty('No payments in this period.')}`;
  };

  // ---- expense report ----
  R.expenses = () => {
    const rg = G.reportRange(), es = Q.exps(rg.from, rg.to).slice().sort((a, b) => b.date.localeCompare(a.date)), by = {};
    es.forEach(e => { const c = e.category || 'Other'; (by[c] = by[c] || []).push(e); });
    const pre = e => r2((+e.amount || 0) - (+e.tax || 0)), cats = Object.entries(by).map(([c, xs]) => ({ c, xs, t: sum(xs, pre) })).sort((a, b) => b.t - a.t);
    const tot = sum(es, pre), tax = sum(es, e => +e.tax || 0), jobOf = e => { const j = G.get('jobs', e.jobId); return j ? `${G.jobNo(j)} ${G.customer(j.customerId).name}` : ''; };
    setExport(`expense-report-${rg.from}-${rg.to}`, [['Date', 'Vendor', 'Category', 'Job', 'Before tax', 'Tax', 'Total']].concat(es.map(e => [e.date, e.vendor || '', e.category || '', jobOf(e), pre(e), +e.tax || 0, +e.amount || 0])).concat([[''], ['Category', 'Expenses', 'Before tax']], cats.map(x => [x.c, x.xs.length, x.t])),
      { summary: [['Expenses', String(es.length)], ['Before tax', money(tot)], ['Tax paid', money(tax)], ['Total', money(tot + tax)]] });
    return rangeBar() + `<div class="stats">${stat(`Expenses excl. ${G.taxName()} · ${es.length}`, tot, drillable('er_all', () => ({ title: 'Expenses (excl. ' + G.taxName() + ')', rows: expRows(es) })))}${stat('Tax paid (ITCs)', tax, drillable('er_tax', () => ({ title: 'Tax paid on expenses', rows: expRows(es, e => +e.tax || 0) })))}</div>
      ${cats.length ? `<div class="section-h"><h2>By category</h2></div><div class="list">${cats.map((x, k) => `<a class="row" ${drillable('er_c' + k, () => ({ title: x.c, rows: expRows(x.xs) }))}><div class="main"><b>${h(x.c)}</b><small>${x.xs.length} expense${x.xs.length === 1 ? '' : 's'}</small></div><span class="amt">${money(x.t)}</span></a>`).join('')}</div>
      <div class="section-h"><h2>All expenses</h2></div><div class="list">${es.slice(0, 500).map(e => `<div class="row"><div class="main"><b>${h(e.vendor || e.category || 'Expense')}</b><small>${h(G.fmtDateY(e.date))} · ${h(e.category || '')}${jobOf(e) ? ' · ' + h(jobOf(e)) : ''}</small></div><span class="amt">${money(e.amount)}</span></div>`).join('')}</div>` : G.empty('No expenses in this period.')}`;
  };

  // ---- time clock report ----
  R.time = () => {
    const rg = G.reportRange(), ts = Q.time(rg.from, rg.to), by = {};
    ts.forEach(x => { (by[x.jobId] = by[x.jobId] || []).push(x); });
    const mins = xs => xs.reduce((a, x) => a + (+x.minutes || 0), 0), total = mins(ts);
    const jobs = Object.entries(by).map(([jid, xs]) => { const j = G.get('jobs', jid) || {}; return { j, xs, m: mins(xs) }; }).sort((a, b) => b.m - a.m);
    const label = j => `${G.customer(j.customerId).name}${j.title ? ' · ' + j.title : ''}`;
    setExport(`time-report-${rg.from}-${rg.to}`, [['Date', 'Customer / job', 'Hours', 'Labour cost']].concat(ts.slice().sort((a, b) => b.date.localeCompare(a.date)).map(x => { const j = G.get('jobs', x.jobId) || {}; return [x.date, label(j), r2((+x.minutes || 0) / 60), r2((+x.minutes || 0) / 60 * rate())]; })),
      { summary: [['Entries', String(ts.length)], ['Hours', G.fmtHours(total)]].concat(rate() ? [['Labour cost', money(total / 60 * rate())]] : []) });
    return rangeBar() + `<div class="stats"><div class="stat"><b>${G.fmtHours(total)}</b><span>Time logged · ${ts.length} entr${ts.length === 1 ? 'y' : 'ies'}</span></div>${rate() ? stat('Labour cost', r2(total / 60 * rate()), drillable('tr_lab', () => ({ title: 'Labour cost', rows: timeRows(ts) }))) : ''}</div>
      ${jobs.length ? `<div class="list">${jobs.map(x => `<a class="row" href="#/job/${x.j.id}"><div class="main"><b>${h(G.customer(x.j.customerId).name)}</b><small>${h(x.j.title || '')} · ${x.xs.length} entr${x.xs.length === 1 ? 'y' : 'ies'}</small></div><span class="amt">${G.fmtHours(x.m)}</span></a>`).join('')}</div>` : G.empty('No time logged in this period. Use Clock in on a visit.')}`;
  };

  // ---- weekly money dashboard ----
  R.money = () => {
    const t = G.today(), ws = G.addDays(t, -((G.dow(t) + 6) % 7)), we = G.addDays(ws, 6), ps = G.addDays(ws, -7), pe = G.addDays(ws, -1);
    const a = totalsFor(ws, we), b = totalsFor(ps, pe);
    const overdue = G.all('invoices').filter(i => G.invStatus(i) === 'overdue'), od = sum(overdue, G.balanceOf);
    setExport(`week-${ws}`, [['Measure', 'This week', 'Last week'], ['Invoiced (excl. ' + G.taxName() + ')', a.sales, b.sales], ['Cash received (credit included)', a.recv, b.recv], ['Expenses (excl. ' + G.taxName() + ')', a.exp, b.exp], ['Overdue now', od, '']], { sub: 'Week of ' + G.fmtDateY(ws) + ' vs the week before' });
    return `<p class="small muted pad-l">Week of ${h(G.fmtShort(ws))} vs the week before. Tap a number to see what's behind it.</p>
      <div class="stats">
        ${stat('Invoiced (excl. ' + G.taxName() + ')', a.sales, drillable('wk_sales', () => ({ title: 'Invoiced this week', rows: invRows(a.invs) })), delta(a.sales, b.sales))}
        ${stat('Cash received (credit included)', a.recv, drillable('wk_recv', () => ({ title: 'Cash received this week', rows: payRows(a.pays) })), delta(a.recv, b.recv))}
        ${stat('Expenses (excl. ' + G.taxName() + ')', a.exp, drillable('wk_exp', () => ({ title: 'Expenses this week', rows: expRows(a.exps) })), delta(a.exp, b.exp))}
        ${stat(`Overdue now · ${overdue.length}`, od, drillable('wk_od', () => ({ title: 'Overdue invoices', rows: invRows(overdue, G.balanceOf) })), '', od > 0)}
      </div>
      <div class="card"><dl class="kv"><dt>Last week invoiced</dt><dd>${money(b.sales)}</dd><dt>Last week received</dt><dd>${money(b.recv)}</dd><dt>Last week expenses</dt><dd>${money(b.exp)}</dd></dl></div>`;
  };

  // Item 27 (7 Dec): a row's dates as a span — "Dec 1–7", "Nov 30–Dec 6", one day as "Dec 7".
  const spanText = (f, e) => f === e ? G.fmtShort(f) : f.slice(0, 7) === e.slice(0, 7) ? `${G.fmtShort(f)}–${+e.slice(8)}` : `${G.fmtShort(f)}–${G.fmtShort(e)}`;
  // ---- profit & tax ----
  R.summary = () => {
    const rg = G.reportRange(), a = totalsFor(rg.from, rg.to), b = totalsFor(rg.pFrom, rg.pTo), S = G.db().settings;
    // Trend: by month when the range spans months, otherwise by week.
    const buckets = [];
    if (G.daysBetween(rg.from, rg.to) > 45) { for (let m = monthStart(rg.from); m <= rg.to; m = G.addMonths(m, 1)) { const f = m < rg.from ? rg.from : m, e = monthEnd(m) < rg.to ? monthEnd(m) : rg.to;
      buckets.push([m, e, f === m && e === monthEnd(m) ? G.parse(m).toLocaleDateString('en-CA', { month: 'short' }) : spanText(f, e)]); } }
    else { for (let d = rg.from; d <= rg.to; d = G.addDays(d, 7)) { const e = G.addDays(d, 6) < rg.to ? G.addDays(d, 6) : rg.to; buckets.push([d, e, spanText(d, e)]); } }
    const tr = buckets.map(([f, t, l]) => { const x = totalsFor(f < rg.from ? rg.from : f, t); return { l, inc: x.recv, out: r2(x.exp + x.itc), f: f < rg.from ? rg.from : f, t }; });
    const max = Math.max(1, ...tr.map(x => Math.max(x.inc, x.out)));
    setExport(`profit-${rg.from}-${rg.to}`, [['Measure', rg.label, 'Previous period'], ['Sales invoiced (excl. ' + G.taxName() + ')', a.sales, b.sales], ['Cash received (credit included)', a.recv, b.recv], ['Expenses (excl. ' + G.taxName() + ')', a.exp, b.exp], ['Labour', a.lab, b.lab], ['Profit', a.profit, b.profit], [G.taxName() + ' charged', a.tax, b.tax], [G.taxName() + ' paid (ITCs)', a.itc, b.itc], ['Net ' + G.taxName() + ' to remit', r2(a.tax - a.itc), r2(b.tax - b.itc)]]
      .concat([['', '', ''], ['Period', 'Cash received (credit included)', 'Expenses incl. tax']], tr.map(x => [x.l, x.inc, x.out])));
    return rangeBar(true) + `<div class="stats">
        ${stat('Sales invoiced (excl. ' + G.taxName() + ')', a.sales, drillable('s_sales', () => ({ title: 'Sales invoiced', rows: invRows(a.invs) })), delta(a.sales, b.sales))}
        ${stat('Cash received (credit included)', a.recv, drillable('s_recv', () => ({ title: 'Cash received (credit included)', rows: payRows(a.pays) })), delta(a.recv, b.recv))}
        ${stat('Expenses (excl. ' + G.taxName() + ')', a.exp, drillable('s_exp', () => ({ title: 'Expenses', rows: expRows(a.exps) })), delta(a.exp, b.exp))}
        ${stat('Profit (sales − expenses − labour)', a.profit, drillable('s_profit', () => ({ title: 'Profit', rows: invRows(a.invs).concat(expRows(a.exps, e => -r2((+e.amount || 0) - (+e.tax || 0))), timeRows(a.ts).map(r => Object.assign(r, { amount: -r.amount }))) })), delta(a.profit, b.profit), a.profit < 0)}
      </div>
      ${a.lab ? `<p class="small muted pad-l">Labour ${money(a.lab)} (${G.fmtHours(a.ts.reduce((x, y) => x + (+y.minutes || 0), 0))} at ${money(rate())}/h) is included in profit.</p>` : ''}
      <div class="section-h"><h2>${h(G.taxName())} for this period</h2></div>
      <div class="list">
        <a class="row" ${drillable('s_tax', () => ({ title: G.taxName() + ' charged', rows: invRows(a.invs, i => G.calcDoc(i).tax) }))}><div class="main"><b>${h(G.taxName())} charged on invoices</b></div><span class="amt">${money(a.tax)}</span></a>
        ${G.taxNow() > 0 || a.itc ? `<a class="row" ${drillable('s_itc', () => ({ title: G.taxName() + ' paid on expenses (subtracted)', rows: expRows(a.exps, e => -(+e.tax || 0)) }))}><div class="main"><b>${h(G.taxName())} paid on expenses (ITCs)</b></div><span class="amt">${money(-a.itc)}</span></a>` : ''}
        <div class="row"><div class="main"><b>Net ${h(G.taxName())} to remit</b><small>Estimate — confirm with your accountant</small></div><span class="amt">${money(a.tax - a.itc)}</span></div></div>
      <div class="section-h"><h2>Money in vs out</h2></div>
      <div class="card chart">${tr.map((x, i) => `<div class="bar-row" ${drillable('s_tr' + i, () => ({ title: `Money in − out · ${x.l}`, rows: payRows(Q.pays(x.f, x.t)).concat(expRows(Q.exps(x.f, x.t), e => -(+e.amount || 0))) }))}><span>${h(x.l)}</span>
        <div class="bars"><i class="in" style="width:${x.inc / max * 100}%"></i><i class="out" style="width:${x.out / max * 100}%"></i></div><span class="v">${x.inc || x.out ? money(x.inc - x.out) : ''}</span></div>`).join('')}
        <div class="legend"><span><i class="in"></i> Cash received</span><span><i class="out"></i> Expenses</span><span>Number = net · tap a row</span></div></div>`;
  };

  // ---- job profit ----
  R.jobs = () => {
    const rg = G.reportRange(), cat = G.state.filter.repCat || 'all', best = G.state.filter.repSort === 'best';
    const cats = [...new Set(G.all('services').map(s => s.category).filter(Boolean))];
    let rows = G.all('jobs').map(j => Object.assign({ j }, G.jobProfit(j.id, rg.from, rg.to))).filter(r => r.rev || r.exp || r.lab);
    if (cat !== 'all') rows = rows.filter(r => r.j.items.some(it => (G.serviceOf(it) || {}).category === cat));
    rows.sort((a, b) => best ? b.profit - a.profit : a.profit - b.profit);
    setExport(`job-profit-${rg.from}-${rg.to}`, [['Job #', 'Customer', 'Job', 'Revenue (excl. ' + G.taxName() + ')', 'Expenses', 'Labour', 'Profit', 'Margin %', 'Hours']].concat(rows.map(r => [r.j.num, G.customer(r.j.customerId).name, r.j.title, r.rev, r.exp, r.lab, r.profit, r.margin == null ? '' : r.margin, r2(r.mins / 60)])));
    const tot = { rev: sum(rows, r => r.rev), profit: sum(rows, r => r.profit) };
    return rangeBar() + (cats.length ? G.chips('repCat', [['all', 'All services']].concat(cats.map(c => [c, c])), cat) : '')
      + `<div class="chips"><button class="chip ${best ? '' : 'on'}" data-act="filter" data-key="repSort" data-val="worst">Worst first</button><button class="chip ${best ? 'on' : ''}" data-act="filter" data-key="repSort" data-val="best">Best first</button></div>
      <div class="stats">${stat('Revenue (excl. ' + G.taxName() + ')', tot.rev, drillable('j_rev', () => ({ title: 'Job revenue', rows: rows.map(r => ({ href: `#/job/${r.j.id}`, icon: '🔧', title: `${G.jobNo(r.j)} ${G.customer(r.j.customerId).name}`, sub: r.j.title, amount: r.rev })) })))}${stat('Profit', tot.profit, drillable('j_pr', () => ({ title: 'Job profit', rows: rows.map(r => ({ href: `#/job/${r.j.id}`, icon: '🔧', title: `${G.jobNo(r.j)} ${G.customer(r.j.customerId).name}`, sub: `${money(r.rev)} − ${money(r.exp + r.lab)}`, amount: r.profit })) })), tot.rev ? `<span class="delta">${Math.round(tot.profit / tot.rev * 100)}% margin</span>` : '', tot.profit < 0)}</div>
      <p class="small muted pad-l">Counts invoices linked to a job. An invoice made on its own (not from a job) is not in it, so the revenue here can be lower than sales on Profit &amp; loss.</p>
      ${rows.length ? `<div class="list">${rows.map(r => `<a class="row" href="#/job/${r.j.id}"><div class="main"><b>${h(G.customer(r.j.customerId).name)}</b><small>${G.jobNo(r.j)} ${h(r.j.title)} · ${money(r.rev)} − ${money(r.exp)}${r.lab ? ' − ' + money(r.lab) + ' labour' : ''}${r.mins ? ' · ' + G.fmtHours(r.mins) : ''}</small></div>
        <div class="right"><span class="amt ${r.profit < 0 ? 'owe' : ''}">${money(r.profit)}</span><span class="badge ${r.margin != null && r.margin < 30 ? 'b-overdue' : ''}">${r.margin == null ? '—' : r.margin + '%'}</span></div></a>`).join('')}</div>` : G.empty('No invoiced jobs in this period.')}
      <p class="small muted pad-l">Revenue is the job's share of each invoice (never counted twice), minus expenses linked to the job and labour from timesheets.</p>`;
  };

  // ---- by service ----
  R.services = () => {
    const rg = G.reportRange(), by = {};
    Q.invs(rg.from, rg.to).forEach(i => {
      const t = G.calcDoc(i), k = t.sub ? (t.sub - t.disc) / t.sub : 0;
      i.items.forEach(it => {
        const key = G.serviceKey(it), s = G.serviceOf(it), amt = r2((+it.qty || 0) * (+it.price || 0) * k);
        const b = by[key] || (by[key] = { key, rev: 0, qty: 0, lines: 0, cost: 0, invs: new Set() });
        b.rev += amt; b.qty += +it.qty || 0; b.lines += 1; b.cost += (s ? +s.cost || 0 : 0) * (+it.qty || 0); b.invs.add(i);
      });
    });
    const rows = Object.values(by).map(b => Object.assign(b, { rev: r2(b.rev), cost: r2(b.cost), gp: r2(b.rev - b.cost), avg: b.lines ? r2(b.rev / b.lines) : 0 })).sort((a, b) => b.rev - a.rev);
    setExport(`services-${rg.from}-${rg.to}`, [['Service', 'Revenue (excl. ' + G.taxName() + ')', 'Times sold', 'Quantity', 'Average ticket', 'Cost', 'Gross profit']].concat(rows.map(r => [r.key, r.rev, r.lines, r.qty, r.avg, r.cost, r.gp])));
    return rangeBar() + (rows.length ? `<div class="list">${rows.map((r, n) => `<a class="row" ${drillable('sv' + n, () => ({ title: r.key, rows: [...r.invs].map(i => { const t = G.calcDoc(i), k = t.sub ? (t.sub - t.disc) / t.sub : 0; return { href: `#/invoice/${i.id}`, icon: '🧾', title: `${G.docNo(i)} · ${G.customer(i.customerId).name}`, sub: G.fmtDateY(i.issued), amount: r2(i.items.filter(it => G.serviceKey(it) === r.key).reduce((a, it) => a + r2((+it.qty || 0) * (+it.price || 0) * k), 0)) }; }) }))}>
        <div class="main"><b>${h(r.key)}</b><small>${r.lines}× sold · avg ${money(r.avg)}${r.cost ? ' · profit ' + money(r.gp) : ''}</small></div><span class="amt">${money(r.rev)}</span></a>`).join('')}</div>
        <p class="small muted pad-l">Lines are grouped by price-list service, so "Grass cutting – front only" counts as Grass cutting. Add "Your cost" to a service in the price list to see gross profit.</p>` : G.empty('No sales in this period.'));
  };

  // ================= How the business is doing =================
  const fsaOf = a => { const m = String(a || '').toUpperCase().match(/\b([A-Z]\d[A-Z])\s?\d[A-Z]\d\b/); return m ? m[1] : ''; };
  const areaOfCust = cid => { const c = G.customer(cid); for (const p of G.propsOf(cid)) { const f = fsaOf(p.address); if (f) return f; } return fsaOf(c.billingAddress) || 'No postal code'; };
  const median = xs => { const a = xs.slice().sort((x, y) => x - y), n = a.length; return n ? (n % 2 ? a[(n - 1) / 2] : r2((a[n / 2 - 1] + a[n / 2]) / 2)) : 0; };
  const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
  const custRow = (c, sub, amt) => `<a class="row" href="#/customer/${c.id}"><div class="main"><b>${h(c.name)}</b><small>${h(sub)}</small></div><span class="amt">${money(amt)}</span></a>`;

  // "this month", "last quarter"… for a label; a custom range reads "in this period".
  const periodWords = rg => ({ this_month: 'this month', last_month: 'last month', this_quarter: 'this quarter', this_year: 'this year', last_year: 'last year', all: 'at any time' })[(G.state.filter.rep || {}).p] || 'in this period';
  // Collection rate (of invoices issued in the period) + chase list (owes money, no service in 20+ days).
  const CHASE_DAYS = 20;
  R.collect = () => {
    const rg = G.reportRange(), invs = G.all('invoices').filter(i => G.isSale(i) && inR(i.issued, rg.from, rg.to));
    const billed = sum(invs, i => G.calcDoc(i).total), got = sum(invs, i => Math.min(G.paidOn(i), G.calcDoc(i).total)), rate = pct(got, billed);   // item 26: one rule with Business health
    const lastDone = cid => G.all('visits').filter(v => v.status === 'done' && (G.get('jobs', v.jobId) || {}).customerId === cid).map(v => v.date).sort().pop() || '';
    const chase = G.all('customers').map(c => ({ c, owe: G.customerBalance(c.id), last: lastDone(c.id) }))
      .filter(x => x.owe > 0 && (!x.last || G.daysBetween(x.last, G.today()) >= CHASE_DAYS)).sort((a, b) => b.owe - a.owe);
    setExport(`collection-${rg.from}-${rg.to}`, [['Customer', 'Owes', 'Last service', 'Days since', 'Phone']].concat(chase.map(x => [x.c.name, x.owe, x.last, x.last ? G.daysBetween(x.last, G.today()) : '', G.phoneFmt(G.phoneClean(x.c.phone || x.c.phone2))])),
      { title: 'Collection & chase list', summary: [['Invoiced', money(billed)], ['Paid on these invoices', money(got)], ['Paid of invoiced', rate + '%']] });
    return rangeBar() + `<div class="stats"><div class="stat"><b>${rate}%</b><span>Paid of invoiced</span></div><div class="stat"><b>${money(got)}</b><span>Paid on invoices issued ${h(periodWords(rg))} · of ${money(billed)}</span></div>
        <div class="stat ${chase.length ? 'warn' : ''}"><b>${money(sum(chase, x => x.owe))}</b><span>Owed by ${chase.length} to chase</span></div></div>
      <div class="section-h"><h2>Chase · owes money, no service in ${CHASE_DAYS}+ days</h2></div>
      <p class="small muted pad-l">They have likely stopped using you, so this money will not come in on the next visit.</p>
      ${chase.length ? `<div class="list">${chase.map(x => custRow(x.c, x.last ? `last service ${G.fmtDateY(x.last)} · ${G.nOf(G.daysBetween(x.last, G.today()), 'day ago', 'days ago')}` : 'no service on record', x.owe)).join('')}</div>` : G.empty('Nobody to chase ✓')}`;
  };

  // Revenue by area (first 3 characters of the postal code): money, jobs and average ticket.
  R.areas = () => {
    const rg = G.reportRange(), by = {};
    Q.invs(rg.from, rg.to).forEach(i => { const a = areaOfCust(i.customerId), b = by[a] || (by[a] = { a, rev: 0, n: 0, custs: new Set() }); b.rev += net(i); b.n++; b.custs.add(i.customerId); });
    const visits = {}; G.all('visits').filter(v => v.status === 'done' && inR(v.date, rg.from, rg.to)).forEach(v => { const j = G.get('jobs', v.jobId); if (j) { const a = areaOfCust(j.customerId); visits[a] = (visits[a] || 0) + 1; } });
    const rows = Object.values(by).map(b => ({ a: b.a, rev: r2(b.rev), n: b.n, c: b.custs.size, v: visits[b.a] || 0, avg: b.n ? r2(b.rev / b.n) : 0 })).sort((x, y) => y.rev - x.rev);
    setExport(`areas-${rg.from}-${rg.to}`, [['Area (postal)', 'Revenue (excl. ' + G.taxName() + ')', 'Invoices', 'Customers', 'Visits done', 'Average per invoice']].concat(rows.map(r => [r.a, r.rev, r.n, r.c, r.v, r.avg])), { title: 'Revenue by area' });
    const top = rows[0] ? rows[0].rev : 1;
    return rangeBar() + (rows.length ? `<div class="list">${rows.map(r => `<div class="row"><div class="main"><b>${h(r.a)}</b><small>${r.c} customer${r.c === 1 ? '' : 's'} · ${r.n} invoice${r.n === 1 ? '' : 's'} · avg ${money(r.avg)} per invoice · ${r.v} visit${r.v === 1 ? '' : 's'} done</small><div class="bar"><i style="width:${Math.round(r.rev / top * 100)}%"></i></div></div><span class="amt">${money(r.rev)}</span></div>`).join('')}</div>
      <p class="small muted pad-l">Areas with many customers close together make the cheapest routes to run. Area = first three characters of the postal code.</p>` : G.empty('No sales in this period.'));
  };

  // Pricing check: low / usual / high price per service over the last 12 months, and the customers
  // paying less than your standard price (price list, or the usual price when the service has none).
  R.pricing = () => {
    const from = G.addDays(G.today(), -365), to = G.today(), by = {};
    G.all('invoices').filter(i => G.isSale(i) && inR(i.issued, from, to)).forEach(i => (i.items || []).forEach(it => {
      const k = G.serviceKey(it), price = +it.price || 0; if (price <= 0) return;
      const b = by[k] || (by[k] = { k, prices: [], cust: {}, std: +((G.serviceOf(it) || {}).price) || 0 });
      b.prices.push(price); const c = b.cust[i.customerId] || (b.cust[i.customerId] = { n: 0, last: '', price: 0 });
      c.n += +it.qty || 1; if (i.issued >= c.last) { c.last = i.issued; c.price = price; }
    }));
    const svcs = Object.values(by).map(b => { const usual = median(b.prices), std = b.std || usual;
      const below = Object.entries(b.cust).filter(([, c]) => c.price < std - 0.005).map(([cid, c]) => ({ cid, price: c.price, n: c.n, gap: r2(std - c.price), worth: r2((std - c.price) * c.n) })).sort((x, y) => y.worth - x.worth);
      return { k: b.k, low: Math.min(...b.prices), usual, high: Math.max(...b.prices), std, fromList: !!b.std, lines: b.prices.length, below, worth: sum(below, x => x.worth) };
    }).sort((a, b) => b.lines - a.lines);
    setExport('pricing-check', [['Service', 'Lowest', 'Usual', 'Highest', 'Your standard', 'Times sold', 'Customers below', 'Worth per year']].concat(svcs.map(s => [s.k, s.low, s.usual, s.high, s.std, s.lines, s.below.length, s.worth]))
      .concat([[''], ['Customer', 'Service', 'Pays', 'Standard', 'Gap', 'Times in 12 months', 'Worth per year']], svcs.flatMap(s => s.below.map(x => [G.customer(x.cid).name, s.k, x.price, s.std, x.gap, x.n, x.worth]))), { title: 'Pricing check', sub: 'Last 12 months' });
    return `<p class="small muted pad-l">Last 12 months of invoices. "Standard" is the price in your price list, or the usual (middle) price when the service is not in it.</p>`
      + (svcs.length ? svcs.map(s => `<div class="card"><div class="head-row"><div class="grow"><b>${h(s.k)}</b><div class="small muted">${s.lines}× sold · low ${money(s.low)} · usual ${money(s.usual)} · high ${money(s.high)}</div><div class="small">Standard ${money(s.std)}${s.fromList ? '' : ' (usual price)'}</div></div>${s.worth ? `<span class="amt gold-t">+${money(s.worth)}/yr</span>` : ''}</div>
        ${s.below.length ? `<div class="list">${s.below.slice(0, 15).map(x => custRow(G.customer(x.cid), `pays ${money(x.price)} · ${money(x.gap)} under · ${x.n}× a year`, x.worth)).join('')}</div>` : '<div class="small muted">Everyone pays the standard price or more ✓</div>'}</div>`).join('')
        : G.empty('No invoices in the last 12 months.'));
  };

  // Item 29 (7 Dec): a rate needs at least this much clocked time, or a few minutes make it run wild.
  const MIN_MINS = 30;
  // Real money per hour on site, by property: work done (visit values) ÷ time clocked there.
  R.perhour = () => {
    const rg = G.reportRange(), by = {};
    const key = j => j.propertyId || ('c:' + j.customerId);
    G.all('visits').filter(v => v.status === 'done' && inR(v.date, rg.from, rg.to)).forEach(v => { const j = G.get('jobs', v.jobId); if (!j) return; const b = by[key(j)] || (by[key(j)] = { j, rev: 0, min: 0, n: 0 }); b.rev += G.visitValue(v); b.n++; });
    Q.time(rg.from, rg.to).forEach(t => { const j = G.get('jobs', t.jobId); if (!j) return; const b = by[key(j)] || (by[key(j)] = { j, rev: 0, min: 0, n: 0 }); b.min += +t.minutes || 0; });
    // Every property with time logged is listed (replay Day 19, owner 15 Dec: five 1-minute entries read as "no time logged"):
    // a rate where there are 30 minutes or more, the minutes and "too little time for a fair rate" where there are fewer.
    const mk = b => ({ j: b.j, rev: r2(b.rev), h: b.min / 60, min: b.min, n: b.n, rate: b.min >= MIN_MINS ? r2(b.rev / (b.min / 60)) : null });
    const rows = Object.values(by).filter(b => b.min >= MIN_MINS).map(mk).sort((a, b) => a.rate - b.rate);
    const little = Object.values(by).filter(b => b.min > 0 && b.min < MIN_MINS).map(mk).sort((a, b) => b.min - a.min);
    const noTime = Object.values(by).filter(b => !b.min).length, logged = rows.length + little.length, mins = sum(rows.concat(little), r => r.min);
    const all = rows.length ? r2(sum(rows, r => r.rev) / rows.reduce((s, r) => s + r.h, 0)) : 0;
    const name = r => (G.property(r.j.propertyId) || {}).address || G.customer(r.j.customerId).name;
    setExport(`per-hour-${rg.from}-${rg.to}`, [['Property', 'Customer', 'Visits', 'Hours', 'Revenue (excl. ' + G.taxName() + ')', '$ per hour']].concat(rows.concat(little).map(r => [name(r), G.customer(r.j.customerId).name, r.n, r2(r.h), r.rev, r.rate == null ? `too little time (under ${MIN_MINS} min)` : r.rate])), { title: '$ per hour by property' });
    const line = r => `<a class="row" href="#/job/${r.j.id}"><div class="main"><b>${h(name(r))}</b><small>${h(G.customer(r.j.customerId).name)} · ${G.nOf(r.n, 'visit', 'visits')} · ${G.fmtHours(Math.round(r.min))} · ${money(r.rev)}</small></div>${r.rate == null ? '<span class="small muted">too little time for a fair rate</span>' : `<span class="amt ${r.rate < all * 0.75 ? 'owe' : ''}">${money(r.rate)}/h</span>`}</a>`;
    return rangeBar() + `<div class="stats"><div class="stat"><b>${rows.length ? money(all) : '—'}</b><span>Average per hour</span></div><div class="stat"><b>${logged}</b><span>Properties with time logged</span></div></div>
      <p class="small muted pad-l" id="perHourSays">A rate needs ${MIN_MINS} minutes or more clocked on a property. ${logged ? `${logged} propert${logged === 1 ? 'y has' : 'ies have'} time logged (${G.fmtHours(mins)} in all)${little.length ? `; ${little.length} with under ${MIN_MINS} minutes ${little.length === 1 ? 'is' : 'are'} listed without a rate` : ''}.` : 'No time logged in this period.'}${noTime ? ` ${noTime} propert${noTime === 1 ? 'y' : 'ies'} had work but no time logged.` : ''} Slowest first; uses clock in / out time.</p>
      ${rows.length ? `<div class="list">${rows.map(line).join('')}</div>` : ''}
      ${little.length ? `<div class="section-h"><h2>Too little time for a fair rate · ${little.length}</h2></div><div class="list" id="perHourLittle">${little.map(line).join('')}</div>` : ''}
      ${logged ? '' : G.empty('No time logged in this period. Use Clock in on a visit.')}`;
  };

  // Booked revenue: what scheduled visits in the next 30 and 60 days are worth (before tax).
  R.booked = () => {
    const t = G.today(), d30 = G.addDays(t, 30), d60 = G.addDays(t, 60);
    const vs = G.all('visits').filter(v => v.status === 'scheduled' && v.date >= t && v.date <= d60).map(v => ({ v, val: G.visitValue(v) }));
    const a = vs.filter(x => x.v.date <= d30), b = vs.filter(x => x.v.date > d30), wk = {};
    vs.forEach(x => { const m = G.addDays(x.v.date, -((G.dow(x.v.date) + 6) % 7)); const w = wk[m] || (wk[m] = { m, n: 0, val: 0 }); w.n++; w.val += x.val; });
    const weeks = Object.values(wk).sort((x, y) => x.m.localeCompare(y.m)), top = Math.max(1, ...weeks.map(w => w.val));
    setExport(`booked-${t}`, [['Week of', 'Visits', 'Worth (excl. ' + G.taxName() + ')']].concat(weeks.map(w => [w.m, w.n, r2(w.val)])), { title: 'Booked revenue', sub: `${G.fmtDateY(t)} – ${G.fmtDateY(d60)}` });
    return `<div class="stats"><div class="stat"><b>${money(sum(a, x => x.val))}</b><span>Next 30 days · ${G.nOf(a.length, 'visit', 'visits')}</span></div><div class="stat"><b>${money(sum(b, x => x.val))}</b><span>Days 31–60 · ${G.nOf(b.length, 'visit', 'visits')}</span></div></div>
      <p class="small muted pad-l">Straight from the schedule, excl. ${h(G.taxName())}. Fixed-price jobs count once. The two tiles together equal all the weeks below; the week that holds day 30 is split between them.</p>
      ${weeks.length ? `<div class="list">${weeks.map(w => `<div class="row"><div class="main"><b>Week of ${h(G.fmtShort(w.m))}</b><small>${G.nOf(w.n, 'visit', 'visits')}</small><div class="bar"><i style="width:${Math.round(w.val / top * 100)}%"></i></div></div><span class="amt">${money(r2(w.val))}</span></div>`).join('')}</div>` : G.empty('Nothing scheduled in the next 60 days.')}`;
  };

  // New vs returning customers, and how much of the money the top 10 bring in.
  R.mix = () => {
    const rg = G.reportRange(), first = {};
    G.all('invoices').filter(i => i.status === 'open').forEach(i => { if (!first[i.customerId] || i.issued < first[i.customerId]) first[i.customerId] = i.issued; });
    const by = {}; Q.invs(rg.from, rg.to).forEach(i => { by[i.customerId] = (by[i.customerId] || 0) + net(i); });
    const ids = Object.keys(by), total = sum(ids, id => by[id]);
    const isNew = id => first[id] >= rg.from, nw = ids.filter(isNew), old = ids.filter(id => !isNew(id));
    const top = ids.slice().sort((a, b) => by[b] - by[a]).slice(0, 10), topSum = sum(top, id => by[id]);
    setExport(`new-returning-${rg.from}-${rg.to}`, [['Customer', 'Revenue (excl. ' + G.taxName() + ')', 'New or returning', 'First invoice']].concat(ids.sort((a, b) => by[b] - by[a]).map(id => [G.customer(id).name, r2(by[id]), isNew(id) ? 'New' : 'Returning', first[id]])), { title: 'New vs returning' });
    return rangeBar() + `<div class="stats"><div class="stat"><b>${nw.length}</b><span>New · ${money(sum(nw, id => by[id]))}</span></div><div class="stat"><b>${old.length}</b><span>Returning · ${money(sum(old, id => by[id]))}</span></div>
        <div class="stat ${pct(topSum, total) > 60 ? 'warn' : ''}"><b>${pct(topSum, total)}%</b><span>of money from the top ${top.length}</span></div></div>
      <p class="small muted pad-l">A high top-10 share means a few customers leaving would hurt a lot.</p>
      <div class="section-h"><h2>Top ${top.length}</h2></div>${top.length ? `<div class="list">${top.map(id => custRow(G.customer(id), (isNew(id) ? 'new' : 'returning') + ' · ' + pct(by[id], total) + '% of revenue', r2(by[id]))).join('')}</div>` : G.empty('No sales in this period.')}`;
  };

  // Season vs season (calendar years; uses past seasons loaded under More → Past seasons too).
  R.seasons = () => {
    const sales = G.salesBetween('0000-01-01', '9999-12-31'), years = [...new Set(sales.map(s => s.date.slice(0, 4)))].sort().reverse();
    const thisY = G.today().slice(0, 4), yA = G.state.filter.seasonA || (years.includes(thisY) ? thisY : years[0] || thisY), yB = String(+yA - 1);
    const of = y => sales.filter(s => s.date.slice(0, 4) === y), A = of(yA), B = of(yB);
    const byC = xs => { const m = {}; xs.forEach(s => { const c = m[s.cid] || (m[s.cid] = { net: 0, n: 0, last: '', svc: {} }); c.net += s.net; c.n++; if (s.date > c.last) c.last = s.date; s.lines.forEach(l => { c.svc[l.key] = (c.svc[l.key] || 0) + l.qty * l.price; }); }); return m; };
    const ca = byC(A), cb = byC(B), main = c => Object.entries(c.svc).sort((x, y) => y[1] - x[1]).map(x => x[0])[0] || '';
    const lost = Object.keys(cb).filter(id => !ca[id]).map(id => ({ id, b: r2(cb[id].net), last: cb[id].last, svc: main(cb[id]) })).sort((x, y) => y.b - x.b);
    const back = Object.keys(cb).filter(id => ca[id]), less = back.map(id => ({ id, a: r2(ca[id].net), b: r2(cb[id].net) })).filter(x => x.a < x.b).sort((x, y) => (x.a - x.b) - (y.a - y.b));
    const newC = Object.keys(ca).filter(id => !cb[id]);
    const totA = sum(A, s => s.net), totB = sum(B, s => s.net), lostRev = sum(lost, x => x.b);
    const rate = Object.keys(cb).length ? Math.round(back.length / Object.keys(cb).length * 100) : 0;
    const svcY = xs => { const m = {}; xs.forEach(s => s.lines.forEach(l => { const v = m[l.key] || (m[l.key] = { amt: 0, qty: 0, price: [] }); v.amt += l.qty * l.price; v.qty += l.qty; })); return m; };
    const sa = svcY(A), sb = svcY(B), svcs = [...new Set(Object.keys(sa).concat(Object.keys(sb)))].map(k => ({ k, a: r2((sa[k] || {}).amt || 0), b: r2((sb[k] || {}).amt || 0) })).sort((x, y) => y.a + y.b - x.a - x.b);
    const area = cid => { for (const p of G.propsOf(cid)) { const m = String(p.address || '').toUpperCase().match(/\b([A-Z]\d[A-Z])\s?\d[A-Z]\d\b/); if (m) return m[1]; } const m = String(G.customer(cid).billingAddress || '').toUpperCase().match(/\b([A-Z]\d[A-Z])\s?\d[A-Z]\d\b/); return m ? m[1] : 'No postal code'; };
    const ar = {}; A.forEach(s => { const k = area(s.cid); (ar[k] = ar[k] || { a: 0, b: 0 }).a += s.net; }); B.forEach(s => { const k = area(s.cid); (ar[k] = ar[k] || { a: 0, b: 0 }).b += s.net; });
    const areas = Object.entries(ar).map(([k, v]) => ({ k, a: r2(v.a), b: r2(v.b) })).sort((x, y) => y.a + y.b - x.a - x.b);
    const months = Array.from({ length: 12 }, (_, m) => { const mm = String(m + 1).padStart(2, '0'); return { m, a: sum(A.filter(s => s.date.slice(5, 7) === mm), s => s.net), b: sum(B.filter(s => s.date.slice(5, 7) === mm), s => s.net) }; });
    // Same customer, same service: average price last season vs this season.
    const avgP = (xs, id, k) => { const ls = xs.filter(s => s.cid === id).flatMap(s => s.lines.filter(l => l.key === k)); const q = ls.reduce((t, l) => t + l.qty, 0); return q ? r2(ls.reduce((t, l) => t + l.qty * l.price, 0) / q) : 0; };
    const changes = back.flatMap(id => Object.keys(ca[id].svc).filter(k => cb[id].svc[k]).map(k => ({ id, k, a: avgP(A, id, k), b: avgP(B, id, k) }))).filter(x => x.a && x.b && Math.abs(x.a - x.b) >= 0.01).sort((x, y) => (x.a - x.b) - (y.a - y.b));
    const nm = id => G.customer(id).name;
    setExport(`seasons-${yB}-vs-${yA}`, [['Customer', yB, yA, 'Change', 'Status']].concat([...new Set(Object.keys(ca).concat(Object.keys(cb)))].map(id => [nm(id), r2((cb[id] || {}).net || 0), r2((ca[id] || {}).net || 0), r2(((ca[id] || {}).net || 0) - ((cb[id] || {}).net || 0)), !cb[id] ? 'New' : !ca[id] ? 'Did not come back' : 'Returning'])),
      { title: `Season ${yB} vs ${yA}`, sub: `${yB} compared with ${yA}`, summary: [[yB, money(totB)], [yA, money(totA)], ['Came back', rate + '%'], ['Lost revenue', money(lostRev)]] });
    const yChips = [...new Set(years.concat(thisY))].sort().reverse().slice(0, 6);
    const two = (l, a, b) => `<div class="row"><div class="main"><b>${h(l)}</b><small>${yB} ${money(b)} → ${yA} ${money(a)}</small></div><div class="right"><span class="amt">${money(a)}</span>${delta(a, b)}</div></div>`;
    // Nothing the season before: the screen still shows this season, as its PDF and Excel do (E1, 15 Dec: the screen was empty
    // while the export had the figures), and says what is missing.
    if (!B.length) return `<div class="chips">${yChips.map(y => `<button class="chip ${y === yA ? 'on' : ''}" data-act="seasonA" data-val="${y}">${y}</button>`).join('')}</div>
      <p class="small muted pad-l" id="seasonNone">Nothing for ${yB} to compare with. <a href="#/past">Load past seasons</a> from your old app to compare.</p>
      <div class="stats"><div class="stat"><b>${money(totA)}</b><span>${yA}${yA === thisY ? ' so far' : ''}</span></div><div class="stat"><b>${Object.keys(ca).length}</b><span>Customers</span></div></div>
      ${Object.keys(ca).length ? `<div class="section-h"><h2>Customers in ${yA}</h2></div><div class="list">${Object.keys(ca).sort((x, y) => ca[y].net - ca[x].net).map(id => `<a class="row" href="#/customer/${id}"><div class="main"><b>${h(nm(id))}</b><small>${ca[id].n} invoice${ca[id].n === 1 ? '' : 's'}</small></div><span class="amt">${money(r2(ca[id].net))}</span></a>`).join('')}</div>` : G.empty(`Nothing in ${yA} yet.`)}`;
    return `<div class="chips">${yChips.map(y => `<button class="chip ${y === yA ? 'on' : ''}" data-act="seasonA" data-val="${y}">${y}</button>`).join('')}</div>
      <p class="small muted pad-l">${yA} compared with ${yB}${yA === thisY ? ` (${yA} so far)` : ''}. Revenue before tax; includes past seasons you loaded.</p>
      <div class="stats"><div class="stat"><b>${money(totA)}</b><span>${yA}</span>${delta(totA, totB)}</div><div class="stat"><b>${money(totB)}</b><span>${yB}</span></div>
        <div class="stat ${rate < 70 ? 'warn' : ''}"><b>${rate}%</b><span>Came back (${back.length} of ${Object.keys(cb).length})</span></div><div class="stat ${lost.length ? 'warn' : ''}"><b>${money(lostRev)}</b><span>Lost · ${lost.length} did not come back</span></div></div>
      <p class="small pad-l">${newC.length} new customer${newC.length === 1 ? '' : 's'} in ${yA} · ${money(sum(newC, id => ca[id].net))}</p>
      <div class="section-h"><h2>Did not come back · ${lost.length}</h2></div>
      ${lost.length ? `<div class="list">${lost.map(x => `<a class="row" href="#/customer/${x.id}"><div class="main"><b>${h(nm(x.id))}</b><small>last ${h(G.fmtDateY(x.last))}${x.svc ? ' · ' + h(x.svc) : ''}</small></div><span class="amt">${money(x.b)}</span></a>`).join('')}</div>` : G.empty('Everyone came back ✓')}
      <div class="section-h"><h2>Came back but spend less · ${less.length}</h2></div>
      ${less.length ? `<div class="list">${less.map(x => `<a class="row" href="#/customer/${x.id}"><div class="main"><b>${h(nm(x.id))}</b><small>${yB} ${money(x.b)} → ${yA} ${money(x.a)}</small></div><div class="right"><span class="amt owe">−${money(r2(x.b - x.a))}</span></div></a>`).join('')}</div>` : G.empty('Nobody spends less ✓')}
      <div class="section-h"><h2>By service</h2></div><div class="list">${svcs.map(s => two(s.k, s.a, s.b)).join('')}</div>
      <div class="section-h"><h2>By area</h2></div><div class="list">${areas.map(s => two(s.k, s.a, s.b)).join('')}</div>
      <div class="section-h"><h2>Month by month</h2></div><div class="list">${months.filter(m => m.a || m.b).map(m => two(new Date(2000, m.m, 1).toLocaleDateString('en-CA', { month: 'long' }), m.a, m.b)).join('')}</div>
      <div class="section-h"><h2>Price changes · same customer, same service</h2></div>
      ${changes.length ? `<div class="list">${changes.map(x => `<a class="row" href="#/customer/${x.id}"><div class="main"><b>${h(nm(x.id))}</b><small>${h(x.k)}</small></div><div class="right"><span class="amt">${money(x.b)} → ${money(x.a)}</span>${delta(x.a, x.b)}</div></a>`).join('')}</div>` : G.empty('No price changes.')}`;
  };
  G.act('seasonA', d => { G.state.filter.seasonA = d.val; G.render(); });

  // ---- customer health ----
  R.customers = () => {
    const rg = G.reportRange(), now = {}, before = {};
    Q.invs(rg.from, rg.to).forEach(i => { now[i.customerId] = r2((now[i.customerId] || 0) + net(i)); });
    Q.invs(rg.pFrom, rg.pTo).forEach(i => { before[i.customerId] = r2((before[i.customerId] || 0) + net(i)); });
    const ids = [...new Set(Object.keys(now).concat(Object.keys(before)))];
    const rows = ids.map(id => ({ id, a: now[id] || 0, b: before[id] || 0 })).sort((x, y) => y.a - x.a);
    // Churn warning: had visits, none done in 60+ days, nothing booked ahead.
    const cut = G.addDays(G.today(), -60);
    const quiet = G.all('customers').filter(c => !c.archived).map(c => {
      const jobs = G.all('jobs').filter(j => j.customerId === c.id).map(j => j.id);
      const vs = G.all('visits').filter(v => jobs.includes(v.jobId));
      const last = vs.filter(v => v.status === 'done').map(v => v.date).sort().pop();
      const ahead = vs.some(v => v.status === 'scheduled' && v.date >= G.today());
      return last && last < cut && !ahead ? { c, last } : null;
    }).filter(Boolean).sort((a, b) => a.last.localeCompare(b.last));
    setExport(`customers-${rg.from}-${rg.to}`, [['Customer', 'This period', 'Previous period', 'Change']].concat(rows.map(r => [G.customer(r.id).name, r.a, r.b, r2(r.a - r.b)])).concat([[''], ['No visit in 60+ days', 'Last visit', 'Phone']], quiet.map(q => [q.c.name, q.last, q.c.phone || q.c.phone2])));
    return rangeBar(true) + `<div class="section-h"><h2>Revenue per customer</h2></div>`
      + (rows.length ? `<div class="list">${rows.slice(0, 60).map(r => `<a class="row" href="#/customer/${r.id}"><div class="main"><b>${h(G.customer(r.id).name)}</b><small>before ${money(r.b)}</small></div><div class="right"><span class="amt">${money(r.a)}</span>${delta(r.a, r.b)}</div></a>`).join('')}</div>` : G.empty('No invoices in these periods.'))
      + `<div class="section-h"><h2>⚠ No visit in 60+ days · ${quiet.length}</h2></div>`
      + (quiet.length ? `<div class="list">${quiet.slice(0, 60).map(q => `<a class="row" href="#/customer/${q.c.id}"><div class="main"><b>${h(q.c.name)}</b><small>last visit ${h(G.fmtDateY(q.last))} · ${G.nOf(G.daysBetween(q.last, G.today()), 'day ago', 'days ago')}</small></div></a>`).join('')}</div>` : G.empty('Every recent customer has a visit in the last 60 days or one booked.'));
  };

  // ---- last serviced (reactivation tool) ----
  const cityOf = a => { const parts = String(a || '').split(',').map(x => x.trim()).filter(Boolean); return (parts[1] || '').replace(/\b[A-Z]\d[A-Z]\s?\d[A-Z]\d\b/i, '').replace(/\bON\b/i, '').trim() || '—'; };
  R.props = () => {
    const f = G.state.filter, city = f.lsCity || 'all', since = f.lsSince || 'all', svc = f.lsSvc || 'all';
    const sel = G.state.lsSel || (G.state.lsSel = new Set());
    let rows = G.all('properties').filter(p => { const c = G.get('customers', p.customerId); return c && !G.isInactive(c); }).map(p => {
      const jobs = G.all('jobs').filter(j => j.propertyId === p.id);
      const done = G.all('visits').filter(v => v.status === 'done' && jobs.some(j => j.id === v.jobId));
      return { p, c: G.customer(p.customerId), last: done.map(v => v.date).sort().pop() || '', city: cityOf(p.address), svcs: new Set(jobs.flatMap(j => j.items.map(G.serviceKey))) };
    });
    const cities = [...new Set(rows.map(r => r.city))].sort(), svcs = [...new Set(rows.flatMap(r => [...r.svcs]))].sort();
    if (city !== 'all') rows = rows.filter(r => r.city === city);
    if (svc !== 'all') rows = rows.filter(r => r.svcs.has(svc));
    const days = r => r.last ? G.daysBetween(r.last, G.today()) : Infinity;
    if (since === 'never') rows = rows.filter(r => !r.last); else if (since !== 'all') rows = rows.filter(r => r.last && days(r) >= +since);
    rows.sort((a, b) => (a.last || '0').localeCompare(b.last || '0'));
    setExport('last-serviced', [['Customer', 'Address', 'City', 'Last serviced', 'Days ago', 'Phone', 'Email']].concat(rows.map(r => [r.c.name, r.p.address, r.city, r.last || 'never', r.last ? days(r) : '', r.c.phone2 || r.c.phone, r.c.email])), { sub: `${G.nOf(rows.length, 'property', 'properties')}` });
    const selRows = rows.filter(r => sel.has(r.p.id));
    return `<div class="grid2">${G.sel('City', 'lsCity', city, [['all', 'All cities']].concat(cities.map(c => [c, c])), 'data-act-change="lsFilter"')}${G.sel('Last visit', 'lsSince', since, [['all', 'Any'], ['30', '30+ days ago'], ['60', '60+ days ago'], ['90', '90+ days ago'], ['365', '1+ year ago'], ['never', 'Never serviced']], 'data-act-change="lsFilter"')}</div>
      ${svcs.length ? G.sel('Service', 'lsSvc', svc, [['all', 'All services']].concat(svcs.map(s => [s, s])), 'data-act-change="lsFilter"') : ''}
      <div class="actions route-bar"><button class="btn alt" data-act="lsAll">${selRows.length === rows.length && rows.length ? 'Clear selection' : 'Select all ' + rows.length}</button><button class="btn" data-act="lsText" ${selRows.length ? '' : 'disabled'}>💬 Text ${selRows.length || ''}</button></div>
      ${rows.length ? `<div class="list">${rows.slice(0, 300).map(r => `<label class="row"><input type="checkbox" class="ls-cb" data-pid="${r.p.id}" ${sel.has(r.p.id) ? 'checked' : ''}>
        <div class="main"><b>${h(r.c.name)}</b><small>${h(r.p.address)}</small></div><div class="right small">${r.last ? h(G.fmtShort(r.last)) + '<br><span class="muted">' + days(r) + (days(r) === 1 ? ' day' : ' days') + '</span>' : '<span class="muted">never</span>'}</div></label>`).join('')}</div>` : G.empty('No properties match.')}`;
  };
  G.actChange.lsFilter = el => { G.state.filter[el.name] = el.value; G.render(); };
  document.addEventListener('change', e => { const cb = e.target.closest('.ls-cb'); if (!cb) return; const s = G.state.lsSel || (G.state.lsSel = new Set()); cb.checked ? s.add(cb.dataset.pid) : s.delete(cb.dataset.pid); G.render(); });
  G.act('lsAll', () => {
    const s = G.state.lsSel || (G.state.lsSel = new Set());
    const ids = [...document.querySelectorAll('.ls-cb')].map(x => x.dataset.pid);
    const allOn = ids.length && ids.every(id => s.has(id));
    ids.forEach(id => allOn ? s.delete(id) : s.add(id)); G.render();
  });
  // Opens your messages app with the selected customers as recipients — nothing is sent until you press Send.
  G.act('lsText', () => {
    const s = G.state.lsSel || new Set();
    const phones = [...new Set([...s].map(id => { const p = G.property(id), c = p && G.get('customers', p.customerId); return c ? String(c.phone2 || c.phone || '').replace(/[^\d+]/g, '') : ''; }).filter(Boolean))];
    if (!phones.length) { G.warn('None of the selected customers has a phone number'); return; }
    const S = G.db().settings;
    location.href = 'sms:' + phones.join(',') + '?body=' + encodeURIComponent(`Hi${S.bizName ? ', this is ' + S.bizName : ''}! We have openings this week — reply to book your visit.`);
  });

  // ---- aging ----
  R.aging = () => {
    const t = G.today(), asOf = G.state.filter.agingAsOf || t, past = asOf !== t;
    // As of today: the same invoices and balances as the Unpaid tile and everywhere else (G.isOpenInv, G.balanceOf — replay
    // Day 19, owner 15 Dec: a payment dated after today counted on the tile but not here). Only another date filters
    // payments by their date: invoice total minus payments received up to that date.
    const today = () => G.all('invoices').filter(i => G.isOpenInv(i) && G.balanceOf(i) > 0.004).map(i => ({ i, bal: r2(G.balanceOf(i)), late: i.due && i.due < t ? G.daysBetween(i.due, t) : 0 }));
    const open = (!past ? today() : G.all('invoices').filter(i => i.status === 'open' && i.issued <= asOf).map(i => {
      const bal = r2(G.calcDoc(i).total - G.paymentsFor(i.id).filter(p => p.date <= asOf).reduce((a, p) => a + (+p.amount || 0), 0));
      return { i, bal, late: i.due && i.due < asOf ? G.daysBetween(i.due, asOf) : 0 };
    })).filter(x => x.bal > 0.004).sort((a, b) => b.late - a.late || b.bal - a.bal);
    // Average days to pay, per customer: the one shared rule (G.daysToPay — the owner's decision of 8 Dec: paid invoices
    // only, payments made by the "as of" date); an open bill's own lateness is on its line.
    const dtp = {}, avgDays = cid => (cid in dtp ? dtp[cid] : (dtp[cid] = G.daysToPay(cid, asOf)));
    const B = [['Not due', x => x.late <= 0], ['1–30 days', x => x.late > 0 && x.late <= 30], ['31–60 days', x => x.late > 30 && x.late <= 60], ['61–90 days', x => x.late > 60 && x.late <= 90], ['90+ days', x => x.late > 90]];
    setExport(`aging-${asOf}`, [['Invoice', 'Customer', 'Issued', 'Due', 'Days late', 'Balance', 'Reminders sent', 'Customer avg days to pay']].concat(open.map(x => [x.i.num, G.customer(x.i.customerId).name, x.i.issued, x.i.due, x.late, x.bal, (x.i.reminders || []).length, avgDays(x.i.customerId) == null ? '' : avgDays(x.i.customerId)])), { sub: 'As of ' + G.fmtDateY(asOf), summary: [['Invoices owing', String(open.length)], ['Total owing', money(sum(open, x => x.bal))], ['Late', money(sum(open.filter(x => x.late > 0), x => x.bal))]] });
    // another date than today says so, with today's figure, so a date left from earlier is never read as today
    const pastLine = past ? `<p class="note" id="agingPast">Owed on ${h(G.fmtDate(asOf))}, not today. Today: <b>${money(sum(today(), x => x.bal))}</b> · <a href="#" data-act="agingToday">Show today</a></p>` : '';
    return `${pastLine}${G.fld('As of', 'agingAsOf', asOf, 'date', 'data-act-change="agingAsOf"')}
      <div class="aging">${B.map(([l, f], n) => { const xs = open.filter(f), tot = sum(xs, x => x.bal); return `<div class="${tot ? 'tone t-' + G.agingTone(n) : ''}" ${drillable('ag' + n, () => ({ title: `Owing ${l}`, rows: xs.map(x => ({ href: `#/invoice/${x.i.id}`, icon: '🧾', title: `${G.docNo(x.i)} · ${G.customer(x.i.customerId).name}`, sub: x.late ? x.late + ' days late' : 'not due', amount: x.bal })) }))}><small>${l}</small><b>${G.WEB ? money(tot) : G.moneyShort(tot)}</b></div>`; }).join('')}</div>
      ${open.length ? `<p class="aging-total" id="agingTotal"><b>Total owing ${money(sum(open, x => x.bal))}</b> · late ${money(sum(open.filter(x => x.late > 0), x => x.bal))}</p>` : ''}
      ${open.length ? `<div class="list">${open.map(x => { const c = G.customer(x.i.customerId), ad = avgDays(c.id); return `<a class="row" href="#/invoice/${x.i.id}"><div class="main"><b>${h(c.name)}</b><small>${G.docNo(x.i)} · ${x.late ? `<span class="red-t">${G.nOf(x.late, 'day late', 'days late')}</span>` : 'not due'}${(x.i.reminders || []).length ? ' · ' + x.i.reminders.length + ' reminder' + (x.i.reminders.length > 1 ? 's' : '') : ''}${ad != null ? ' · pays in ~' + ad + ' days' : ''}</small></div><span class="amt ${x.late ? 'owe' : ''}">${money(x.bal)}</span></a>`; }).join('')}</div>` : G.empty('Nothing owing as of this date 🎉')}`;
  };
  G.actChange.agingAsOf = el => { G.state.filter.agingAsOf = el.value; G.render(); };
  G.act('agingToday', () => { delete G.state.filter.agingAsOf; G.render(); });

  // ---- quote win rate ----
  R.quotes = () => {
    const months = Array.from({ length: 12 }, (_, k) => G.addMonths(monthStart(G.today()), k - 11));
    const rows = months.map(m => { const qs = G.all('quotes').filter(q => (q.created || '').startsWith(m.slice(0, 7)) && q.status !== 'draft'); const won = qs.filter(q => ['approved', 'converted'].includes(q.status)); return { m, qs, won, rate: qs.length ? Math.round(won.length / qs.length * 100) : null, value: sum(won, q => G.calcDoc(q).total) }; });
    const all = rows.flatMap(r => r.qs), won = rows.flatMap(r => r.won);
    setExport('quote-win-rate', [['Month', 'Quotes sent', 'Won', 'Win rate %', 'Won value']].concat(rows.map(r => [r.m.slice(0, 7), r.qs.length, r.won.length, r.rate == null ? '' : r.rate, r.value])), { sub: 'Last 12 months' });
    return `<div class="stats"><div class="stat"><b>${all.length ? Math.round(won.length / all.length * 100) + '%' : '—'}</b><span>Win rate · last 12 months (${won.length}/${all.length})</span></div>${stat('Won quotes value', sum(won, q => G.calcDoc(q).total), drillable('q_won', () => ({ title: 'Won quotes', rows: won.map(q => ({ href: `#/quote/${q.id}`, icon: '📄', title: `${G.docNo(q)} · ${G.customer(q.customerId).name}`, sub: G.fmtDateY(q.created), amount: G.calcDoc(q).total })) })))}</div>
      <div class="card chart">${rows.map(r => `<div class="bar-row"><span>${G.parse(r.m).toLocaleDateString('en-CA', { month: 'short' })}</span><div class="bars"><i class="in" style="width:${r.rate || 0}%"></i></div><span class="v">${r.rate == null ? '' : r.rate + '% · ' + r.won.length + '/' + r.qs.length}</span></div>`).join('')}
      <div class="legend"><span><i class="in"></i> % of sent quotes approved</span></div></div>`;
  };

  // ---- lead report: enquiries per week by source, quoted to won, time to first contact, lost reasons ----
  // One entry per enquiry round: a lead's current round, and each earlier round it was reopened from (lead.rounds). A lead
  // merged into another is left out (the same person, counted on the lead kept). Dated by the day the round opened.
  const leadRounds = () => G.all('leads').filter(l => !l.mergedInto).flatMap(l => (l.rounds || []).map(r => ({ l, opened: +r.opened || 0,
    status: r.outcome, quoteSentAt: r.quoteSentAt, quotedPrice: r.quotedPrice, reason: r.reason, first: +r.firstContactAt || 0, past: true }))
    .concat([{ l, opened: +l.openedAt || +l.created || +l.createdAt || 0, status: l.status, quoteSentAt: l.quoteSentAt, quotedPrice: l.quotedPrice,
      reason: l.lostReason, first: +l.firstContactAt || 0, past: false }]))
    .filter(r => r.opened).map(r => Object.assign(r, { day: G.iso(new Date(r.opened)), source: String(r.l.source || '').trim() || 'No source' }));
  const leadWeek = d => G.addDays(d, -((G.dow(d) + 6) % 7));
  // Hours, or days past two days.
  const leadSpan = ms => ms == null ? '—' : ms < 3600000 ? Math.max(0, Math.round(ms / 60000)) + ' min' : ms < 48 * 3600000 ? (Math.round(ms / 360000) / 10) + ' h' : (Math.round(ms / 8640000) / 10) + ' days';
  const leadMid = xs => { if (!xs.length) return null; const s = xs.slice().sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const leadHrs = ms => ms == null ? '' : Math.round(ms / 36000) / 100;
  const leadPct = (a, b) => b ? Math.round(a / b * 100) : null;
  R.leads = () => {
    const rg = G.reportRange(), all = leadRounds();
    let from = rg.from, to = rg.to;
    if (rg.all && all.length) { const ds = all.map(r => r.day).sort(); if (ds[0] < from) from = ds[0]; if (ds[ds.length - 1] > to) to = ds[ds.length - 1]; }
    const rs = all.filter(r => inR(r.day, from, to)).sort((a, b) => a.opened - b.opened);
    const quoted = rs.filter(r => r.quoteSentAt), wonQ = quoted.filter(r => r.status === 'won'), won = rs.filter(r => r.status === 'won');
    const lost = rs.filter(r => r.status === 'lost'), contacted = rs.filter(r => r.first), waiting = rs.filter(r => !r.first && !r.past && r.status === 'new');
    const waits = contacted.map(r => Math.max(0, r.first - r.opened)), med = leadMid(waits), avg = waits.length ? waits.reduce((a, b) => a + b, 0) / waits.length : null;
    const when = r => G.fmtDateY(r.day);
    const leadRows = (xs, note = () => '') => xs.map(r => ({ href: '#/lead/' + r.l.id, icon: '📥', title: r.l.name || r.l.phone || 'No name',
      sub: `${r.source} · ${when(r)}${r.past ? ' · an earlier round' : ''}`, note: note(r) }));
    const cnt = (key, n, label, title, xs, note) => `<a class="stat" ${drillable(key, () => ({ title, rows: leadRows(xs, note), unit: ['enquiry', 'enquiries'] }))}><b>${n}</b><span>${label}</span></a>`;
    // per source
    const srcs = [...new Set(rs.map(r => r.source))].sort((a, b) => rs.filter(r => r.source === b).length - rs.filter(r => r.source === a).length || a.localeCompare(b));
    const bySrc = srcs.map(s => { const x = rs.filter(r => r.source === s), q = x.filter(r => r.quoteSentAt), wq = q.filter(r => r.status === 'won');
      return { s, x, q, wq, won: x.filter(r => r.status === 'won'), lost: x.filter(r => r.status === 'lost'), med: leadMid(x.filter(r => r.first).map(r => Math.max(0, r.first - r.opened))) }; });
    // per week (Monday to Sunday)
    const weeks = []; if (rs.length || !rg.all) for (let w = leadWeek(from); w <= to; w = G.addDays(w, 7)) weeks.push(w);
    const byWeek = weeks.map(w => { const x = rs.filter(r => leadWeek(r.day) === w); return { w, x, by: srcs.map(s => [s, x.filter(r => r.source === s).length]).filter(p => p[1]) }; });
    const top = Math.max(1, ...byWeek.map(b => b.x.length));
    // lost reasons
    const reasons = {}; lost.forEach(r => { const k = String(r.reason || '').trim() || 'No reason given'; (reasons[k] || (reasons[k] = [])).push(r); });
    const rsn = Object.entries(reasons).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
    const rate = leadPct(wonQ.length, quoted.length);
    setExport(`lead-report-${from}-${to}`, [['Source', 'Enquiries', 'Contacted', 'Median first contact (hours)', 'Quoted', 'Won', 'Won of quoted', 'Quoted to won %', 'Lost']]
      .concat(bySrc.map(b => [b.s, b.x.length, b.x.filter(r => r.first).length, leadHrs(b.med), b.q.length, b.won.length, b.wq.length, leadPct(b.wq.length, b.q.length) == null ? '' : leadPct(b.wq.length, b.q.length), b.lost.length]))
      .concat([['All sources', rs.length, contacted.length, leadHrs(med), quoted.length, won.length, wonQ.length, rate == null ? '' : rate, lost.length]])
      .concat([[''], ['Week of', 'Source', 'Enquiries']], byWeek.flatMap(b => b.by.map(([s, n]) => [b.w, s, n]).concat([[b.w, 'All sources', b.x.length]])))
      .concat([[''], ['Lost reason', 'Count', '% of lost']], rsn.map(([k, xs]) => [k, xs.length, leadPct(xs.length, lost.length)])),
      { sub: rg.all ? 'All time (' + G.fmtShort(from) + ' – ' + G.fmtShort(to) + ' ' + to.slice(0, 4) + ')' : rg.label,
        summary: [['Enquiries', String(rs.length)], ['Quoted to won', rate == null ? '—' : rate + '% (' + wonQ.length + '/' + quoted.length + ')'], ['Median first contact', leadSpan(med)], ['Lost', String(lost.length)]] });
    return rangeBar() + `<div class="stats">
        ${cnt('l_all', rs.length, 'Enquiries', 'Enquiries', rs)}
        ${cnt('l_q', quoted.length, 'Quoted (quote sent)', 'Quoted', quoted, r => r.quotedPrice != null ? money(r.quotedPrice) : '')}
        ${cnt('l_wq', wonQ.length, `Won of the quoted · ${rate == null ? '—' : rate + '%'}`, 'Won after a quote', wonQ, r => r.quotedPrice != null ? money(r.quotedPrice) : '')}
        ${cnt('l_won', won.length, 'Won (all)', 'Won', won)}
        ${cnt('l_c', leadSpan(med), `Median first contact · average ${leadSpan(avg)} · ${contacted.length} contacted`, 'Contacted', contacted, r => leadSpan(Math.max(0, r.first - r.opened)))}
        ${cnt('l_wait', waiting.length, 'Still waiting for a first contact', 'Waiting for a first contact', waiting, r => leadSpan(Date.now() - r.opened) + ' so far')}
        ${cnt('l_lost', lost.length, 'Lost', 'Lost', lost, r => String(r.reason || '').trim() || 'No reason given')}</div>
      <div class="section-h"><h2>Enquiries per week by source</h2></div>
      ${byWeek.length ? `<div class="card chart lead-weeks">${byWeek.map(b => `<div class="bar-row"><span>${h(G.fmtShort(b.w))}</span><div class="bars"><i class="in" style="width:${Math.round(b.x.length / top * 100)}%"></i></div><span class="v">${b.x.length}${b.by.length ? ' · ' + h(b.by.map(([s, n]) => s + ' ' + n).join(', ')) : ''}</span></div>`).join('')}
        <div class="legend"><span><i class="in"></i> enquiries in the week starting Monday</span></div></div>` : G.empty('No enquiries yet.')}
      <div class="section-h"><h2>By source</h2></div>
      ${bySrc.length ? `<div class="list">${bySrc.map((b, i) => `<a class="row" ${drillable('l_s' + i, () => ({ title: b.s, rows: leadRows(b.x, r => STATUS_L[r.status] || r.status), unit: ['enquiry', 'enquiries'] }))}><div class="main"><b>${h(b.s)}</b><small>${b.q.length} quoted · ${b.won.length} won · ${b.lost.length} lost · first contact ${leadSpan(b.med)}</small></div><div class="right"><span class="amt">${b.x.length}</span><small>${leadPct(b.wq.length, b.q.length) == null ? '' : leadPct(b.wq.length, b.q.length) + '% of quoted won'}</small></div></a>`).join('')}</div>` : G.empty('No enquiries in this period.')}
      <div class="section-h"><h2>Lost reasons</h2></div>
      ${rsn.length ? `<div class="list">${rsn.map(([k, xs], i) => `<a class="row" ${drillable('l_r' + i, () => ({ title: 'Lost · ' + k, rows: leadRows(xs), unit: ['enquiry', 'enquiries'] }))}><div class="main"><b>${h(k)}</b></div><div class="right"><span class="amt">${xs.length}</span><small>${leadPct(xs.length, lost.length)}%</small></div></a>`).join('')}</div>` : G.empty('Nothing lost in this period.')}
      <p class="small muted pad-l">Each enquiry counts once, on the day it came in; a lead reopened when the person came back counts again for the new enquiry. Quoted means the quote was marked sent. First contact is our first reply, call, note or status move.</p>`;
  };
  const STATUS_L = { new: 'New', talking: 'Talking', quoted: 'Quoted', won: 'Won', lost: 'Lost' };

  // ---- day / route profitability ----
  R.days = () => {
    const rg = G.reportRange(), by = {};
    const visitValue = G.visitValue;
    G.all('visits').filter(v => v.status === 'done' && inR(v.date, rg.from, rg.to)).forEach(v => { const d = by[v.date] || (by[v.date] = { d: v.date, rev: 0, n: 0, mins: 0, vs: [] }); d.rev = r2(d.rev + visitValue(v)); d.n++; d.vs.push(v); });
    Q.time(rg.from, rg.to).forEach(x => { const d = by[x.date] || (by[x.date] = { d: x.date, rev: 0, n: 0, mins: 0, vs: [] }); d.mins += +x.minutes || 0; });
    const rows = Object.values(by).sort((a, b) => b.d.localeCompare(a.d));
    setExport(`days-${rg.from}-${rg.to}`, [['Date', 'Visits done', 'Work value (excl. ' + G.taxName() + ')', 'Hours logged', '$ per hour']].concat(rows.map(r => [r.d, r.n, r.rev, r2(r.mins / 60), r.mins >= MIN_MINS ? r2(r.rev / (r.mins / 60)) : ''])));
    return rangeBar() + (rows.length ? `<div class="list">${rows.map((r, n) => `<a class="row" ${drillable('dy' + n, () => ({ title: G.fmtDate(r.d), rows: r.vs.map(v => { const j = G.get('jobs', v.jobId) || {}; return { href: `#/job/${j.id}`, icon: '✅', title: G.customer(j.customerId).name, sub: j.title, amount: visitValue(v) }; }) }))}>
        <div class="main"><b>${h(G.fmtDate(r.d))}</b><small>${r.n} visit${r.n === 1 ? '' : 's'}${r.mins ? ' · ' + G.fmtHours(r.mins) + (r.mins >= MIN_MINS ? ' · ' + money(r.rev / (r.mins / 60)) + '/h' : '') : ''}</small></div><span class="amt">${money(r.rev)}</span></a>`).join('')}</div>
        <p class="small muted pad-l">Work value = the price of the visits completed that day (excl. ${h(G.taxName())}). Use the timer to see $ per hour.</p>` : G.empty('No completed visits in this period.'));
  };

  // Export everything (the whole books, as files) is in the locked space (security package). Decision 4 revised by the owner
  // (15 Dec, after E1): every spreadsheet export is in it — a report's own Excel and a list's own export too; a single
  // invoice, quote or statement PDF and a report's PDF stay outside.
  // Since 15 Dec every spreadsheet export asks the lock itself (G.xlsxExport, the QuickBooks file), so these only pass on.
  G.act('spaceExport', (d, el, e) => { const f = G.actions[d.do]; if (f) return f(d, el, e); });
  // QuickBooks Online invoice import format (one row per line item). Dates as DD/MM/YYYY (Canadian QuickBooks).
  G.act('exportQbo', async () => {
    const btn = G.fbLast(); if (!(await G.unlockSpace('Exporting a spreadsheet'))) return;
    const S = G.db().settings, d = s => s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : '';
    const rows = [['InvoiceNo', 'Customer', 'InvoiceDate', 'DueDate', 'Terms', 'Memo', 'Item(Product/Service)', 'ItemDescription', 'ItemQuantity', 'ItemRate', 'ItemAmount', 'ItemTaxCode', 'ServiceDate']];
    G.all('invoices').filter(G.isSale).sort((a, b) => a.num - b.num).forEach(i => {
      const t = G.calcDoc(i), k = t.sub ? (t.sub - t.disc) / t.sub : 1;
      i.items.filter(it => !it.optional || it.accepted).forEach(it => rows.push([i.num, G.customer(i.customerId).name, d(i.issued), d(i.due), G.termLabel(i.payTerm || G.custTerm(i.customerId)), i.notes || '', G.serviceKey(it), it.desc, it.qty, r2(it.price * k), r2(it.qty * it.price * k), it.taxable === false ? 'Exempt' : `${G.taxName()} ON`, d(it.date)]));
    });
    G.saveFile('quickbooks-invoices.csv', G.toCSV(rows), 'text/csv', false, { choose: true, btn: btn || undefined });   // on the phone: Save and Share (owner, 7 Dec)
  });

  // ---------- Business health (N12): one page like the owner's Ledger app, from the app's own data ----------
  // Tabs: Insights · Customers · Ledger. Every figure is compared with the period before and the same
  // period last year; tap a figure for the records behind it. Sales are before tax; "Invoiced" includes tax.
  const healthLabels = (rows) => {
    const spenders = rows.filter(r => r.spent > 0).sort((a, b) => b.spent - a.spent), n = spenders.length;
    const topN = Math.max(1, Math.ceil(n * 0.2)), lowFrom = Math.floor(n * 0.7);
    spenders.forEach((r, i) => { r.tier = i < topN ? 'top' : i >= lowFrom && n >= 4 ? 'low' : 'mid'; });
    rows.forEach(r => {
      const tags = [];
      if (r.tier === 'top') tags.push(['Top 20%', '']); else if (r.tier === 'mid') tags.push(['Regular', '']); else if (r.tier === 'low') tags.push(['Low spend', 'warn']);
      if (r.owe <= 0.004) tags.push(['Fully paid', '']);
      if (r.slow) tags.push(['Slow payer', 'bad']);
      if (r.tier === 'top' && !r.slow) tags.unshift(['Key customer', 'good']);
      r.tags = tags;
    });
    return rows;
  };
  const custHealth = (from, to) => {
    const t = G.today(), by = {};
    const get = cid => by[cid] || (by[cid] = { cid, c: G.customer(cid), spent: 0, inv: 0, owe: 0, n: 0 });
    G.salesBetween(from, to).forEach(s => { const r = get(s.cid); r.spent += s.net; r.n++; });
    G.all('invoices').filter(G.isOpenInv).forEach(i => { get(i.customerId).owe += G.balanceOf(i); });
    Object.values(by).forEach(r => {
      r.spent = r2(r.spent); r.owe = r2(r.owe);
      r.avgPay = G.daysToPay(r.cid);   // the one shared rule, as Aging (the owner's decision of 8 Dec)
      const oldest = G.all('invoices').filter(i => i.customerId === r.cid && G.isOpenInv(i) && G.balanceOf(i) > 0).map(i => i.due || i.issued).sort()[0];
      r.oldest = oldest ? Math.max(0, G.daysBetween(oldest, t)) : 0;
      r.slow = (r.avgPay != null && r.avgPay > 30) || r.oldest > 45;
    });
    return healthLabels(Object.values(by).filter(r => r.c && r.c.id));
  };
  const pctOf = (a, b) => (b ? Math.round(a / b * 100) : 0);
  // "▲ 12% vs before · ▼ 3% vs last year"; nothing when there is no earlier figure to compare with.
  const two = (now, prev, ly) => {
    const one = (b, l) => (b ? `<span class="dl">${delta(now, b)}<small>${l}</small></span>` : '');
    const out = one(prev, 'vs before') + (ly != null ? one(ly, 'vs last year') : '');
    return out ? `<span class="delta-pair">${out}</span>` : '';
  };
  R.health = () => {
    const rg = G.reportRange(), t = G.today(), tab = G.state.tab.health || 'insights';
    const ly = { from: G.addMonths(rg.from, -12), to: G.addMonths(rg.to, -12) };
    const T = totalsFor(rg.from, rg.to), P = rg.all ? null : totalsFor(rg.pFrom, rg.pTo), L = rg.all ? null : totalsFor(ly.from, ly.to);
    const invoiced = i => G.calcDoc(i).total, collected = i => Math.min(G.paidOn(i), invoiced(i));
    const inv = sum(T.invs, invoiced), col = sum(T.invs, collected), rate = pctOf(col, inv);
    const heldCredit = sum(G.all('customers'), c => G.customerCredit(c.id) || 0);   // the note under "Paid on these invoices" (replay Day 3)
    const owing = G.all('invoices').filter(i => G.isOpenInv(i) && G.balanceOf(i) > 0), owe = sum(owing, G.balanceOf), over = owing.filter(i => G.invStatus(i) === 'overdue'), overAmt = sum(over, G.balanceOf);
    const tabs = `<div class="tabs small-tabs">${[['insights', 'Insights'], ['customers', 'Customers'], ['ledger', 'Ledger']].map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" data-act="tab" data-key="health" data-val="${k}">${l}</button>`).join('')}</div>`;
    const custs = custHealth(rg.from, rg.to);
    // ----- ledger lines (every line item of the period's sales) -----
    const lf = G.state.filter.hLed || 'all', q = String(G.state.filter.hQ || '').toLowerCase();
    const lines = [];
    T.invs.slice().sort((a, b) => (b.issued || '').localeCompare(a.issued || '') || (+b.num || 0) - (+a.num || 0)).forEach(i => {
      const st = G.invStatus(i), bal = G.balanceOf(i), paidAny = G.paidOn(i) > 0;
      (i.items || []).filter(it => !(it.optional && !it.accepted)).forEach(it => lines.push({ i, it, st, bal, paidAny, date: it.date || i.issued, cust: G.customer(i.customerId).name, amt: r2((+it.qty || 0) * (+it.price || 0)) }));
    });
    lines.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (+b.i.num || 0) - (+a.i.num || 0));
    const lineOk = l => (lf === 'all' || (lf === 'paid' && l.st === 'paid') || (lf === 'unpaid' && l.bal > 0 && !l.paidAny) || (lf === 'owing' && l.bal > 0))
      && (!q || (l.cust + ' ' + l.it.desc + ' #' + l.i.num).toLowerCase().includes(q));
    const shown = lines.filter(lineOk);
    // ----- exports: Summary, Customers, Ledger -----
    const summary = [['Invoiced (incl. tax)', money(inv)], ['Paid on these invoices', money(col)], ['Collection rate', rate + '%'], ['Outstanding now', money(owe)], ['  of which overdue', money(overAmt)],
      ['Sales (excl. ' + G.taxName() + ')', money(T.sales)], ['Expenses (excl. ' + G.taxName() + ')', money(T.exp)], ['Profit (excl. ' + G.taxName() + ')', money(T.profit)]];
    const custSheet = [['Customer', 'Spent (excl. ' + G.taxName() + ')', 'Owes now', 'Average days to pay', 'Labels']].concat(custs.slice().sort((a, b) => b.spent - a.spent).map(r => [r.c.name, r.spent, r.owe, r.avgPay == null ? '' : r.avgPay, r.tags.map(x => x[0]).join(', ')]));
    const ledSheet = [['Date', 'Invoice #', 'Customer', 'Item', 'Amount', 'Status']].concat(shown.map(l => [l.date, l.i.num, l.cust, l.it.desc, l.amt, G.invLabel(l.i)]));
    setExport(`business-health-${rg.from}-${rg.to}`, tab === 'ledger' ? ledSheet : custSheet, { title: 'Business health', summary, sub: rg.label,
      sheets: [{ name: 'Summary', rows: [['Measure', 'Value']].concat(summary) }, { name: 'Customers', rows: custSheet }, { name: 'Ledger', rows: ledSheet }] });
    const head = rangeBar(true) + tabs;
    if (tab === 'customers') {
      const list = custs.slice().sort((a, b) => b.spent - a.spent || b.owe - a.owe);
      return head + (list.length ? `<div class="list">${list.map(r => `<a class="row" href="#" data-act="healthCust" data-id="${r.cid}"><div class="main"><b>${h(r.c.name)}</b><small>${r.tags.map(([l, k]) => `<span class="htag ${k}">${h(l)}</span>`).join(' ')}${r.avgPay != null ? ` · pays in ${r.avgPay} days on average` : ''}</small></div><div class="right"><div class="amt">${money(r.spent)}</div>${r.owe > 0 ? `<small class="red-t">owes ${money(r.owe)}</small>` : ''}</div></a>`).join('')}</div>
        <p class="small muted pad-l">Top 20% / Regular / Low spend = what they spent in this period. Slow payer = pays in more than 30 days on average, or has a bill unpaid for more than 45 days.</p>` : G.empty('No customers with sales in this period.'));
    }
    if (tab === 'ledger') {
      return head + `<div class="chips">${[['all', 'All'], ['paid', 'Paid'], ['unpaid', 'Unpaid'], ['owing', 'Owing only']].map(([k, l]) => `<button class="chip ${lf === k ? 'on' : ''}" data-act="filter" data-key="hLed" data-val="${k}">${l}</button>`).join('')}</div>
        <div class="fld"><input type="search" placeholder="Search customer or item" value="${h(G.state.filter.hQ || '')}" data-act-change="healthQ" aria-label="Search"></div>
        <p class="small muted pad-l">${shown.length} line${shown.length === 1 ? '' : 's'} · ${money(sum(shown, l => l.amt))} (line amounts, before discount and tax)</p>
        ${shown.length ? `<div class="list">${shown.slice(0, 400).map(l => `<a class="row" href="#/invoice/${l.i.id}"><div class="main"><b>${h(l.cust)}</b><small>${h(G.fmtShort(l.date))} · ${h(G.docNo(l.i))} · ${h(l.it.desc)}</small></div><div class="right"><div class="amt">${money(l.amt)}</div>${G.invBadge ? G.invBadge(l.i) : ''}</div></a>`).join('')}</div>` : G.empty('No lines match.')}`;
    }
    // ----- insights -----
    const card = (label, now, prev, lyv, attr, warn = false, fmt = money) => `<a class="stat ${warn ? 'warn' : ''}" ${attr || ''}><b>${fmt(now)}</b><span>${label}</span>${prev == null ? '' : two(now, prev, lyv)}</a>`;
    const pInv = P ? sum(P.invs, invoiced) : null, lInv = L ? sum(L.invs, invoiced) : null;
    const pRate = P ? pctOf(sum(P.invs, collected), pInv) : null, lRate = L ? pctOf(sum(L.invs, collected), lInv) : null;
    // chase: owes money, no service in 20+ days
    const lastDone = cid => G.all('visits').filter(v => v.status === 'done' && (G.get('jobs', v.jobId) || {}).customerId === cid).map(v => v.date).sort().pop() || '';
    const chase = custs.filter(r => r.owe > 0).map(r => ({ r, last: lastDone(r.cid) })).filter(x => !x.last || G.daysBetween(x.last, t) >= CHASE_DAYS).sort((a, b) => b.r.owe - a.r.owe);
    // revenue by month: the last 12 months to the end of the period, with last year beside it
    const months = Array.from({ length: 12 }, (_, k) => G.addMonths(rg.to.slice(0, 7) + '-01', k - 11));
    const mSales = (m, back) => { const f = G.addMonths(m, -back), e = G.addDays(G.addMonths(f, 1), -1); return r2(G.salesBetween(f, e).reduce((a, s) => a + s.net, 0)); };
    const mrows = months.map(m => ({ m, now: mSales(m, 0), ly: mSales(m, 12) })), mtop = Math.max(1, ...mrows.map(x => Math.max(x.now, x.ly)));
    // by service and by area
    const svc = {}; G.salesBetween(rg.from, rg.to).forEach(s => s.lines.forEach(l => { svc[l.key] = r2((svc[l.key] || 0) + l.qty * l.price); }));
    const svcRows = Object.entries(svc).sort((a, b) => b[1] - a[1]).slice(0, 8), stop = Math.max(1, ...svcRows.map(x => x[1]));
    const area = {}; G.salesBetween(rg.from, rg.to).forEach(s => { const a = areaOfCust(s.cid), b = area[a] || (area[a] = { rev: 0, c: new Set() }); b.rev += s.net; b.c.add(s.cid); });
    const areaRows = Object.entries(area).map(([a, b]) => [a, r2(b.rev), b.c.size]).sort((x, y) => y[1] - x[1]).slice(0, 6), atop = Math.max(1, ...areaRows.map(x => x[1]));
    // customers: active, new, lost
    const firstSale = {}; G.salesBetween('0000-01-01', '9999-12-31').forEach(s => { if (!firstSale[s.cid] || s.date < firstSale[s.cid]) firstSale[s.cid] = s.date; });
    const active = new Set(G.salesBetween(rg.from, rg.to).map(s => s.cid)); G.all('visits').forEach(v => { if (v.status === 'done' && inR(v.date, rg.from, rg.to)) { const j = G.get('jobs', v.jobId); if (j) active.add(j.customerId); } });
    const newC = [...active].filter(cid => firstSale[cid] && inR(firstSale[cid], rg.from, rg.to)).length;
    const yr = t.slice(0, 4), lastYr = String(+yr - 1);
    const thisSeason = new Set(G.salesBetween(yr + '-01-01', t).map(s => s.cid)); G.all('visits').forEach(v => { if (v.status === 'done' && v.date >= yr + '-01-01') { const j = G.get('jobs', v.jobId); if (j) thisSeason.add(j.customerId); } });
    const lost = [...new Set(G.salesBetween(lastYr + '-01-01', lastYr + '-12-31').map(s => s.cid))].filter(cid => !thisSeason.has(cid));
    // work: visits done, average price per cut, $ per hour, booked next 30 days
    const done = G.all('visits').filter(v => v.status === 'done' && inR(v.date, rg.from, rg.to));
    const cuts = []; T.invs.forEach(i => (i.items || []).forEach(it => { if (/cut|mow|grass/i.test(it.desc || '')) cuts.push(+it.price || 0); }));
    const avgCut = cuts.length ? r2(cuts.reduce((a, x) => a + x, 0) / cuts.length) : 0;
    const mins = sum(T.ts, x => +x.minutes || 0), perHour = mins >= MIN_MINS ? r2(T.sales / (mins / 60)) : 0;
    const booked = r2(G.all('visits').filter(v => v.status === 'scheduled' && v.date >= t && v.date <= G.addDays(t, 30)).reduce((a, v) => a + G.visitValue(v), 0));
    const top = custs.filter(r => r.spent > 0).sort((a, b) => b.spent - a.spent).slice(0, 5);
    const bars = (rows, mx) => rows.map(([l, v, sub]) => `<div class="hrow"><div class="hlab"><span>${h(l)}</span><b>${money(v)}</b></div><div class="bar"><i style="width:${Math.max(2, v / mx * 100)}%"></i></div>${sub ? `<small class="muted">${h(sub)}</small>` : ''}</div>`).join('');
    return head + `<div class="stats">
        ${card('Invoiced (incl. tax)', inv, pInv, lInv, drillable('h_inv', () => ({ title: 'Invoiced', rows: invRows(T.invs, invoiced) })))}
        ${card('Paid on these invoices', col, P ? sum(P.invs, collected) : null, L ? sum(L.invs, collected) : null, drillable('h_col', () => ({ title: 'Collected on these invoices', rows: invRows(T.invs, collected) })))}
        ${card('Outstanding now', owe, null, null, drillable('h_owe', () => ({ title: 'Outstanding', rows: invRows(owing, G.balanceOf) })), over.length > 0)}
        <a class="stat ${rate >= 85 ? 'good' : 'warn'}"><b>${rate}%</b><span>Collection rate</span>${(() => { const pt = (b, has, l) => has ? `<span class="dl"><span class="delta ${rate >= b ? 'up' : 'down'}">${rate > b ? '▲' : rate < b ? '▼' : '='} ${Math.abs(rate - b)} pts</span><small>${l}</small></span>` : ''; const o = pt(pRate, pInv > 0, 'vs before') + pt(lRate, lInv > 0, 'vs last year'); return o ? `<span class="delta-pair">${o}</span>` : ''; })()}</a>
        ${card('Expenses (excl. ' + G.taxName() + ')', T.exp, P ? P.exp : null, L ? L.exp : null, drillable('h_exp', () => ({ title: 'Expenses', rows: expRows(T.exps) })))}
        ${card('Profit (excl. ' + G.taxName() + ')', T.profit, P ? P.profit : null, L ? L.profit : null, '', T.profit < 0)}
      </div>${heldCredit > 0.004 ? `<p class="small muted pad-l">Paid on these invoices: what came in on the period's invoices, up to each invoice's total. Not counted: ${money(heldCredit)} your customers hold as credit now (Cash received counts it).</p>` : ''}
      ${over.length ? `<p class="small red-t pad-l">${money(overAmt)} of the outstanding is overdue (${over.length} invoice${over.length === 1 ? '' : 's'}).</p>` : ''}
      <div class="section-h"><h2>Chase · owes money, no service in ${CHASE_DAYS}+ days</h2></div>
      ${chase.length ? `<div class="list">${chase.slice(0, 10).map(x => `<a class="row" href="#/customer/${x.r.cid}"><div class="main"><b>${h(x.r.c.name)}</b><small>${x.last ? 'last service ' + h(G.fmtShort(x.last)) + ' · ' + G.nDays(G.daysBetween(x.last, t)) + ' ago' : 'no service on record'}</small></div><span class="amt owe">${money(x.r.owe)}</span></a>`).join('')}</div>` : G.empty('Nobody to chase ✓')}
      <div class="section-h"><h2>Customers</h2></div>
      <div class="stats"><div class="stat"><b>${active.size}</b><span>Active in this period</span></div><div class="stat"><b>${newC}</b><span>New in this period</span></div>
        <a class="stat ${lost.length ? 'warn' : ''}" href="#/reports/seasons"><b>${lost.length}</b><span>Lost · had work in ${lastYr}, none in ${yr}</span></a><div class="stat"><b>${money(booked)}</b><span>Booked · next 30 days</span></div></div>
      <div class="section-h"><h2>Work</h2></div>
      <div class="stats"><div class="stat"><b>${done.length}</b><span>Visits done</span></div><div class="stat"><b>${avgCut ? money(avgCut) : '—'}</b><span>Average price per cut</span></div>
        <div class="stat"><b>${perHour ? money(perHour) : '—'}</b><span>Per hour${mins >= MIN_MINS ? '' : mins ? ` (under ${MIN_MINS} min clocked)` : ' (no time clocked)'}</span></div><div class="stat"><b>${money(T.sales)}</b><span>Sales (excl. ${h(G.taxName())})</span>${P ? two(T.sales, P.sales, L.sales) : ''}</div></div>
      <div class="section-h"><h2>Revenue by month</h2><span class="small muted">before tax · grey = last year</span></div>
      <div class="card">${mrows.map(x => `<div class="hrow"><div class="hlab"><span>${h(G.parse(x.m).toLocaleDateString('en-CA', { month: 'short', year: '2-digit' }))}</span><b>${money(x.now)}</b></div><div class="bar"><i style="width:${x.now ? Math.max(2, x.now / mtop * 100) : 0}%"></i></div><div class="bar ly"><i style="width:${x.ly ? Math.max(2, x.ly / mtop * 100) : 0}%"></i></div></div>`).join('')}</div>
      <div class="section-h"><h2>Revenue by service</h2></div>
      ${svcRows.length ? `<div class="card">${bars(svcRows, stop)}</div>` : G.empty('No sales in this period.')}
      <div class="section-h"><h2>Route density · revenue by area</h2></div>
      ${areaRows.length ? `<div class="card">${bars(areaRows.map(([a, v, c]) => [a, v, c + ' customer' + (c === 1 ? '' : 's')]), atop)}</div>` : G.empty('No sales in this period.')}
      <div class="section-h"><h2>Top customers · tap for details</h2><a href="#" data-act="tab" data-key="health" data-val="customers">All</a></div>
      ${top.length ? `<div class="list">${top.map(r => `<a class="row" href="#" data-act="healthCust" data-id="${r.cid}"><div class="main"><b>${h(r.c.name)}</b><small>${r.tags.map(([l, k]) => `<span class="htag ${k}">${h(l)}</span>`).join(' ')}</small></div><span class="amt">${money(r.spent)}</span></a>`).join('')}</div>` : G.empty('No sales in this period.')}
      <p class="small muted pad-l">From your invoices, payments, visits and expenses${G.all('pastInvoices').length ? ', plus the past seasons you loaded' : ''}. Sales are before tax; "Invoiced" includes tax.</p>`;
  };
  G.actChange.healthQ = el => { G.state.filter.hQ = el.value; G.render(); };
  // A customer's details: what they buy, their jobs and payments (newest first).
  G.act('healthCust', d => {
    const c = G.customer(d.id), rg = G.reportRange(), r = custHealth(rg.from, rg.to).find(x => x.cid === d.id) || { tags: [], spent: 0, owe: 0 };
    const svc = {}; G.salesBetween(rg.from, rg.to).filter(s => s.cid === d.id).forEach(s => s.lines.forEach(l => { const x = svc[l.key] || (svc[l.key] = { n: 0, amt: 0 }); x.n += l.qty; x.amt += l.qty * l.price; }));
    const ev = [];
    G.all('invoices').filter(i => i.customerId === d.id && i.status !== 'draft').forEach(i => ev.push({ d: i.issued, href: `#/invoice/${i.id}`, t: `🧾 Invoice ${G.docNo(i)}${i.opening ? ' · opening balance' : ''}`, s: G.invLabel(i), a: G.calcDoc(i).total }));
    G.all('payments').filter(p => p.customerId === d.id && !p.voided).forEach(p => { const on = G.allocsOf(p.id).filter(a => !a.reverses && a.kind === 'paid' && G.allocNet(a) > 0.004);
      ev.push({ d: p.date, href: on.length === 1 ? `#/invoice/${on[0].invoiceId}` : `#/customer/${d.id}`, t: `💵 ${p.method || 'Payment'}`, s: on.length ? 'paid' : 'credit', a: -(+p.amount || 0) }); });
    G.all('visits').filter(v => v.status === 'done' && (G.get('jobs', v.jobId) || {}).customerId === d.id).forEach(v => ev.push({ d: v.date, href: `#/visit/${v.id}`, t: `🔧 ${(G.get('jobs', v.jobId) || {}).title || 'Visit'}`, s: 'done', a: null }));
    ev.sort((a, b) => (b.d || '').localeCompare(a.d || ''));
    G.openSheet(`<h2>${h(c.name)}</h2><p>${r.tags.map(([l, k]) => `<span class="htag ${k}">${h(l)}</span>`).join(' ')}</p>
      <div class="stats"><div class="stat"><b>${money(r.spent)}</b><span>Spent · ${h(rg.label)}</span></div><div class="stat ${r.owe > 0 ? 'warn' : ''}"><b>${money(r.owe)}</b><span>Owes now</span></div></div>
      <div class="section-h"><h2>Services they buy</h2></div>${Object.keys(svc).length ? `<div class="list">${Object.entries(svc).sort((a, b) => b[1].amt - a[1].amt).map(([k, x]) => `<div class="row"><div class="main"><b>${h(k)}</b><small>× ${r2(x.n)}</small></div><span class="amt">${money(x.amt)}</span></div>`).join('')}</div>` : G.empty('Nothing in this period.')}
      <div class="section-h"><h2>Jobs & payments · newest first</h2></div><div class="list">${ev.slice(0, 60).map(e => `<a class="row" href="${e.href}"><div class="main"><b>${h(e.t)}</b><small>${h(G.fmtDateY(e.d))} · ${h(e.s)}</small></div>${e.a == null ? '' : `<span class="amt">${money(e.a)}</span>`}</a>`).join('') || '<div class="empty">Nothing yet</div>'}</div>
      <div class="actions"><a class="btn alt" href="#/customer/${c.id}">Open customer</a><button class="btn alt" data-act="close">Close</button></div>`);
  });
})(window.G);

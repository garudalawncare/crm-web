/* Garuda CRM — customers, properties, notes, receiving payments, price-per-cut updates. */
(function (G) {
  'use strict';
  const { h, money, badge } = G;
  const V = G.views = G.views || {};
  G.state = G.state || { filter: {}, q: {}, tab: {} };

  // ---------- list ----------
  V.customers = {
    title: 'Customers', tab: 'more',
    render() {
      const q = (G.state.q.cust || '').toLowerCase(), f = G.state.filter.cust || 'active';
      let list = G.all('customers').filter(c => f === 'archived' ? G.isInactive(c) : !G.isInactive(c));
      if (f === 'owing') list = list.filter(c => G.customerBalance(c.id) > 0);
      if (f === 'prospect') list = list.filter(c => c.prospect);
      if (f === 'active') list = list.filter(c => !c.prospect);
      if (q) list = list.filter(c => [G.customerSearchText(c), G.phoneFmt(c.phone), G.phoneFmt(c.phone2)].join(' ').toLowerCase().includes(q));
      list.sort((a, b) => a.name.localeCompare(b.name));
      const chips = [['active', 'Customers'], ['prospect', 'Prospects'], ['owing', 'Owe money'], ['archived', 'Inactive']];
      return `<input class="search" data-search="cust" placeholder="Search name, phone, address, tag…" value="${h(G.state.q.cust || '')}">
        <div class="chips">${chips.map(([k, t]) => `<button class="chip ${k === f ? 'on' : ''}" data-act="filter" data-key="cust" data-val="${k}">${t}</button>`).join('')}</div>
        <div class="muted small pad-l">${list.length} ${f === 'prospect' ? 'prospect' : 'customer'}${list.length === 1 ? '' : 's'}</div>
        ${list.length ? `<div class="list">${list.map(c => { const bal = G.customerBalance(c.id); const addr = (G.propsOf(c.id)[0] || {}).address || c.billingAddress || c.phone || '';
          return `<a class="row" href="#/customer/${c.id}"><div class="avatar">${h(G.initials(c.name))}</div><div class="main"><b>${h(c.name)}</b><small>${h(addr)}</small></div>${(cr => cr > 0.004 ? `<span class="credit-chip">credit ${money(cr)}</span>` : '')(G.customerCredit(c.id))}${bal > 0 ? `<span class="amt owe">owes ${money(bal)}</span>` : c.prospect ? badge('prospect') : ''}</a>`; }).join('')}</div>`
          : G.empty(G.all('customers').length ? 'No matches.' : 'No customers yet.<br><a href="#/import" style="display:inline-block;margin-top:10px">Import your customers from a CSV file</a>')}
        <button class="btn block" data-act="newCustomer">+ New customer</button>`;
    }
  };

  // ---------- detail ----------
  // One ordering rule for every list on this page: newest first, in the order things were really
  // done (the date, then the time it was recorded). Older records with no time fall back to the
  // natural order: note/quote → job → visit done → invoice → credit used → payment → credit added
  // (one payment that is more than owed makes a payment and then a credit, in that order).
  const ymdOf = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const newestFirst = (a, b) => b.d.localeCompare(a.d) || (a.t && b.t && a.t !== b.t ? b.t - a.t : (b.step || 0) - (a.step || 0));
  const timeOf = e => e.t && ymdOf(e.t) === e.d ? new Date(e.t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';

  // Money events for one customer, rebuilt from the payment records without changing them.
  // A credit (money received with no invoice to pay yet) shows once, at the time it came in, for its
  // full amount; each time it is used on an invoice that shows as its own "Credit used" line.
  // Build 2: from payments (money received) and their allocations (where it went).
  // A payment's rows open the payment itself (its sheet links on to the invoices and the quote; replay Day 1, 10 Dec).
  const payAttr = p => `href="#" data-act="payOpen" data-id="${p.id}"`;
  function moneyEvents(cid) {
    const ev = [];
    const invLink = id => { const inv = G.get('invoices', id); return inv ? { num: inv.num, no: G.docNo(inv), href: `href="#/invoice/${inv.id}"`, issued: inv.issued, t: inv.createdAt } : null; };
    G.all('payments').filter(p => p.customerId === cid).forEach(p => {
      if (p.voided) { ev.push({ kind: 'pay', d: p.date, t: p.createdAt || 0, step: 4, i: '⛔', amt: 0, title: `Payment ${money(p.amount)} — ${p.method} · void`, sub: [p.voided.why, p.ref].filter(Boolean).join(' · '), attr: '' }); return; }
      const al = G.allocsOf(p.id).filter(a => !a.reverses), q = p.quoteId && G.get('quotes', p.quoteId);
      const paid = al.filter(a => a.kind === 'paid' && G.allocNet(a) > 0.004);
      paid.forEach(a => { const inv = invLink(a.invoiceId), x = G.allocNet(a);
        ev.push({ kind: 'pay', d: p.date, t: p.createdAt || 0, step: 4, i: '💵', amt: x, title: `Payment ${money(x)} — ${p.method}`, sub: [inv ? 'Invoice ' + inv.no : '', p.ref].filter(Boolean).join(' · '), attr: payAttr(p) }); });
      // What did not go straight onto an invoice came in as credit, or as a quote's deposit.
      const credit = G.r2(p.amount - paid.reduce((s, a) => s + G.allocNet(a), 0));
      if (credit > 0.004) { const held = G.isHeld(p);
        ev.push({ kind: 'credit', d: p.date, t: p.createdAt || 0, step: 4.5, i: '💳', amt: credit, title: held ? `Deposit held ${money(credit)} — ${p.method}` : q ? `Deposit ${money(credit)} — ${p.method}` : `Credit ${money(credit)} — ${p.method}`,
          sub: [q ? `for quote ${G.docNo(q)}` + (held && G.unallocated(p) < credit - 0.004 ? ` · ${money(G.unallocated(p))} still held` : '') : /^Overpayment on (#|invoice dated )/.test(p.note || '') ? p.note : 'paid in advance', p.ref].filter(Boolean).join(' · '), attr: payAttr(p) }); }
      al.filter(a => a.kind !== 'paid' && G.allocNet(a) > 0.004).forEach(a => { const inv = invLink(a.invoiceId), x = G.allocNet(a), t = a.at || a.createdAt || 0;
        ev.push({ kind: 'use', d: t ? ymdOf(t) : p.date, t, step: 3.5, i: '↪', amt: x, title: `${a.kind === 'deposit' ? 'Deposit used' : 'Credit used'} ${money(x)}${inv ? ' → Invoice ' + inv.no : ''}`, sub: p.method, attr: inv ? inv.href : '' }); });
    });
    G.all('refunds').filter(x => x.customerId === cid).forEach(x => { const inv = x.invoiceId && G.get('invoices', x.invoiceId);
      ev.push({ kind: 'refund', d: x.date, t: x.createdAt || 0, step: 5, i: '↩', amt: -x.amount, title: `Refund −${money(x.amount)}${inv ? ' on ' + G.docNo(inv) : ' of credit'} — ${x.method}`,
        sub: [x.note, x.ref].filter(Boolean).join(' · '), attr: `data-act="refundView" data-id="${x.id}"` }); });
    return ev;
  }

  // Everything that happened for this customer, as timeline events.
  function events(cid) {
    const ev = [];
    G.all('notes').filter(n => n.customerId === cid).forEach(n => ev.push({ cat: 'notes', note: true, pinned: !!n.pinned, d: n.date || '', t: n.createdAt || 0, step: 0, i: n.pinned ? '📌' : '📝', title: n.text, sub: '', attr: `data-act="editNote" data-id="${n.id}"` }));
    G.all('quotes').filter(q => q.customerId === cid).forEach(q => ev.push({ cat: 'jobs', d: q.created || '', t: q.createdAt || 0, step: 0, i: '📄', title: `Quote ${G.docNo(q)} ${q.title ? '— ' + q.title : ''}`, sub: `${money(G.calcDoc(q).total)} · ${G.quoteStatus(q)}`, attr: `href="#/quote/${q.id}"` }));
    const jobs = G.all('jobs').filter(j => j.customerId === cid);
    jobs.forEach(j => ev.push({ cat: 'jobs', d: j.created || '', t: j.createdAt || 0, step: 1, i: '🔧', title: `Job ${G.jobNo(j)} created — ${j.title}`, sub: G.ruleText(j.rule), attr: `href="#/job/${j.id}"` }));
    // Items 17–18 (7 Dec): a finished visit is dated by the visit's own day (not the day Complete was tapped); a skipped
    // visit enters the history too.
    G.all('visits').filter(v => v.status === 'done' && jobs.some(j => j.id === v.jobId)).forEach(v => { const j = G.get('jobs', v.jobId); ev.push({ cat: 'jobs', d: v.date, t: v.doneAt || 0, step: 2, i: '✅', title: `Visit completed — ${j.title}`, sub: v.notes || '', attr: `href="#/visit/${v.id}"` }); });
    G.all('visits').filter(v => v.status === 'skipped' && jobs.some(j => j.id === v.jobId)).forEach(v => { const j = G.get('jobs', v.jobId); ev.push({ cat: 'jobs', d: v.date, t: v.skippedAt || 0, step: 2, i: '⏭', title: `Visit skipped — ${j.title}`, sub: v.notes || '', attr: `href="#/visit/${v.id}"` }); });
    G.all('invoices').filter(i => i.customerId === cid).forEach(i => ev.push({ cat: 'money', d: i.issued || '', t: i.createdAt || 0, step: 3, i: '🧾', title: i.num ? `Invoice ${G.docNo(i)} issued` : 'Draft invoice', sub: `${money(G.calcDoc(i).total)} · ${G.invStatus(i)}`, attr: `href="#/invoice/${i.id}"` }));
    moneyEvents(cid).forEach(e => ev.push(Object.assign({ cat: 'money' }, e)));
    G.all('pastInvoices').filter(p => p.customerId === cid).forEach(p => ev.push({ cat: 'money', d: p.date || '', t: 0, step: 3, i: '📦', title: `Past season invoice${p.num ? ' #' + p.num : ''} · ${money(p.total)}`, sub: `${p.status} · from your old app`, attr: '' }));
    return ev;
  }

  const evRow = (e, o) => { const tm = o && o.noTime ? '' : timeOf(e), meta = [G.fmtDateY(e.d) + (tm ? ' ' + tm : ''), e.sub].filter(Boolean).join(' · ');
    return `<a class="row${e.note ? ' note-row' : ''}${e.kind === 'use' ? ' use-row' : ''}" ${e.attr || ''}><div class="avatar sm">${e.i}</div><div class="main"><b class="wrap">${h(e.title)}</b><small>${h(meta)}</small></div>${e.note ? '<span class="muted small">Edit</span>' : ''}</a>`; };

  // Upcoming visits (owner, 7 Dec — points 4 and 5): the next 5 by count; with more than one property they group under
  // each property's address, shown once; a row shows the date and the service. A paused job has no visits, so each one
  // gets its own "Job paused" line here, opening the job.
  const upcomingBlock = (upcoming, jobs, props) => {
    const next5 = upcoming.slice(0, 5), paused = jobs.filter(j => j.status === 'active' && j.rule && j.rule.paused);
    if (!next5.length && !paused.length) return '';
    const many = props.length > 1, pid = v => (G.get('jobs', v.jobId) || {}).propertyId || '', addr = p => G.shortAddr((G.property(p) || {}).address || '');
    const rows = !next5.length ? '' : !many ? G.visitRows(next5, { cust: true })
      : [...new Set(next5.map(pid))].map(p => `<div class="small muted pad-l prop-h">📍 ${h(addr(p) || 'No property')}</div>${G.visitRows(next5.filter(v => pid(v) === p), { cust: true })}`).join('');
    const pz = paused.map(j => `<a class="row paused-line" href="#/job/${j.id}"><div class="avatar sm">⏸</div><div class="main"><b>Job paused</b><small>${h([j.title || 'Job', many ? addr(j.propertyId) : ''].filter(Boolean).join(' · '))}</small></div><span class="muted">›</span></a>`).join('');
    return `<div class="section-h"><h2>Upcoming visits</h2></div>${rows}${pz ? `<div class="list">${pz}</div>` : ''}`;
  };
  // Billing address (owner, 7 Dec): not repeated when it is the property's address.
  const sameAsProperty = (a, props) => !!a && props.some(p => String(p.address || '').trim().toLowerCase() === String(a).trim().toLowerCase());

  // Past seasons loaded from the old app: listed under the real invoices, read-only.
  const pastList = (cid, html) => { const ps = G.all('pastInvoices').filter(p => p.customerId === cid).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    if (!ps.length) return html;
    const yrs = {}; ps.forEach(p => { const y = (p.date || '').slice(0, 4) || '—'; yrs[y] = G.r2((yrs[y] || 0) + p.total); });
    return html + `<div class="section-h"><h2>Past seasons · from your old app</h2></div><p class="small muted pad-l">${Object.entries(yrs).sort((a, b) => b[0].localeCompare(a[0])).map(([y, t]) => `${h(y)}: ${money(t)}`).join(' · ')}</p>
      <div class="list">${ps.map(p => `<div class="row"><div class="avatar sm">📦</div><div class="main"><b>${p.num ? '#' + h(p.num) : 'Invoice'} · ${h(G.fmtDateY(p.date))}</b><small>${h((p.items || []).map(x => x.name).join(', ') || 'no lines')} · ${h(p.status)}</small></div><span class="amt">${money(p.total)}</span></div>`).join('')}</div>`; };
  // Deposits held for a quote: not credit until the quote's invoice takes them, the quote is declined,
  // or the owner releases one by hand (owner, 24 Nov 2026).
  const heldRows = cid => { const hs = G.heldDeposits(cid); if (!hs.length) return '';
    return `<div class="section-h"><h2>Deposits held</h2></div><div class="list">${hs.map(p => { const q = G.get('quotes', p.quoteId) || {};
      return `<div class="row held-dep"><a class="avatar sm" href="#/quote/${q.id}">🔒</a><a class="main" href="#/quote/${q.id}"><b>Deposit held for quote ${h(G.docNo(q))}</b><small>${h(G.fmtDateY(p.date))} · ${h(p.method || '')} · used on the quote's invoice, not as credit</small></a><span class="amt">${money(p.amount)}</span><button class="btn alt sm" data-act="releaseDeposit" data-id="${p.id}">Use as credit</button></div>`; }).join('')}</div>`; };
  G.act('releaseDeposit', d => {
    const p = G.get('payments', d.id); if (!p || !G.isHeld(p)) return;
    const q = G.get('quotes', p.quoteId) || {};
    G.undoable(`${money(p.amount)} is now credit`, () => { p.released = true; p.releasedAt = Date.now(); p.releasedBy = G.userId(); },
      { ask: `Use the ${money(p.amount)} deposit for quote ${G.docNo(q)} as ordinary credit? It can then pay any invoice, and the quote's invoice will not take it as a deposit. The quote still shows it as received.`, yes: 'Use as credit', danger: false });
  });
  // ---------- refunds ----------
  // Two kinds, one button: pay back leftover credit, or refund (part of) a paid invoice. An invoice
  // refund is a credit note: the invoice total, its sale and its tax go down, and it stays settled.
  const refundChoices = cid => {
    const out = [], cr = G.customerCredit(cid);
    if (cr > 0) out.push({ k: 'credit', label: `Leftover credit · ${money(cr)} available`, max: cr });
    G.all('invoices').filter(i => i.customerId === cid && i.status === 'open' && G.paidOn(i) > 0).sort((a, b) => (b.issued || '').localeCompare(a.issued || '') || b.num - a.num)
      .forEach(i => out.push({ k: i.id, label: `Invoice ${G.docNo(i)} · ${G.fmtDateY(i.issued)} · ${money(G.paidOn(i))} paid`, max: G.paidOn(i) }));
    return out;
  };
  const refundable = cid => refundChoices(cid).length > 0;
  G.act('refundNew', d => {
    const cid = d.id, ch = refundChoices(cid); if (!ch.length) return;
    G.openSheet(`<h2>Refund</h2><form>
      <p class="small muted">Records money you paid back. Nothing is sent from the app.</p>
      <div class="fld"><span>What are you refunding?</span>${ch.map((c, i) => `<label class="checkline"><input type="radio" name="what" value="${c.k}" data-max="${c.max}" ${i ? '' : 'checked'}> ${h(c.label)}</label>`).join('')}</div>
      ${G.fld('Amount *', 'amount', ch[0].max.toFixed(2), 'number', 'step="0.01" min="0.01" required inputmode="decimal"')}
      <p class="small muted" id="rfHelp"></p>
      <div class="grid2">${G.fld('Date', 'date', G.today(), 'date', 'required')}<label class="fld"><span>Paid back by</span><select name="method">${G.PAY_METHODS.map(m => `<option>${h(m)}</option>`).join('')}</select></label></div>
      ${G.fld('Reference', 'ref', '', 'text', 'placeholder="e-Transfer ref, cheque #…"')}
      ${G.fld('Reason', 'note', '', 'text', 'placeholder="e.g. missed the back yard"')}
      ${G.formEnd('Record refund')}</form>`, fd => {
      const what = fd.get('what'), c = ch.find(x => x.k === what), amt = G.r2(+fd.get('amount'));
      if (!c || !(amt > 0)) { G.warn('Enter an amount'); return false; }
      if (amt > c.max + 0.001) { G.warn(`At most ${money(c.max)}`); return false; }
      const rec = { customerId: cid, invoiceId: what === 'credit' ? '' : what, date: fd.get('date') || G.today(), amount: amt, method: fd.get('method'), ref: fd.get('ref').trim(), note: fd.get('note').trim() };
      G.undoable(`Refund ${money(amt)} recorded`, () => { G.add('refunds', rec); });
    });
    const f = document.querySelector('#sheet form'), help = document.getElementById('rfHelp');
    const upd = () => { const r = f.querySelector('[name=what]:checked'), max = +r.dataset.max;
      if (+f.amount.value > max || f.amount.dataset.auto !== '0') { f.amount.value = max.toFixed(2); }
      f.amount.max = max;
      help.textContent = r.value === 'credit' ? 'Their credit goes down by this amount.' : 'The invoice total, its sale and its tax go down by this amount; the invoice stays settled.'; };
    f.amount.addEventListener('input', () => { f.amount.dataset.auto = '0'; });
    f.querySelectorAll('[name=what]').forEach(r => r.addEventListener('change', () => { f.amount.dataset.auto = '1'; upd(); }));
    upd();
  });
  G.act('refundView', async d => {
    const x = G.get('refunds', d.id); if (!x) return;
    const inv = x.invoiceId && G.get('invoices', x.invoiceId);
    if (await G.confirm(`Refund ${money(x.amount)}${inv ? ' on invoice ' + G.docNo(inv) : ' of credit'} — ${x.method}, ${G.fmtDateY(x.date)}${x.note ? ' · ' + x.note : ''}. Delete this refund?`, 'Delete refund'))
      G.undoable('Refund deleted', () => G.remove('refunds', r => r.id === x.id), { trash: { kind: 'Refund', label: `Refund ${money(x.amount)} · ${G.customer(x.customerId).name}`, amount: x.amount } });
  });
  // N18: the active work at an address — what, how often, the price, the next visit; tap opens the job.
  const workLines = list => list.map(j => {
    const t = G.calcDoc(j), per = ['per_visit', 'monthly'].includes(j.billing), nx = G.jobNext(j);
    const price = j.billing === 'none' ? '' : `${money(t.total)}${per ? ' per visit' : ' job price'}`;
    return `<a class="row work-line" href="#/job/${j.id}"><div class="avatar sm">🔧</div><div class="main"><b>${h(j.title || 'Job')}</b><small>${h([G.ruleText(j.rule), price, nx ? 'next ' + G.nextText(nx) : ''].filter(Boolean).join(' · '))}</small></div><span class="muted">›</span></a>`;
  }).join('');
  const propRow = p => { const ls = G.lastServiced(p.id); return `<div class="row" data-act="editProperty" data-id="${p.id}"><div class="avatar sm">🏡</div><div class="main"><b>${h(p.address)}</b><small>${[p.type, +p.pricePerCut ? money(p.pricePerCut) + '/cut' : '', p.lawnSize ? 'lawn ' + p.lawnSize : '', ls ? 'last serviced ' + G.fmtShort(ls) : '', p.lat ? '📍 GPS' : ''].concat(G.customFieldsPairs('property', p).map(x => x[0] + ': ' + x[1])).filter(Boolean).map(h).join(' · ') || 'Tap to edit'}</small></div><a class="icon-link" href="${G.mapUrl(p.address, p)}" target="_blank" rel="noopener" data-link>🧭</a></div>`; };
  const phoneShow = raw => { const p = G.phoneClean(raw); return p ? G.phoneFmt(p) + (G.phoneOk(p) ? '' : '  ⚠ check number (not 10 digits)') : ''; };

  V.customer = {
    tab: 'more',
    render(id) {
      const c = G.get('customers', id); if (!c) return G.notFound();
      G.setTitle(c.name);
      let tab = G.state.tab.cust || 'overview';
      if (tab === 'props' || tab === 'jobs') tab = G.state.tab.cust = 'overview';   // properties and jobs live in Info (N18)
      const jobs = G.all('jobs').filter(j => j.customerId === id), quotes = G.all('quotes').filter(q => q.customerId === id),
        invs = G.all('invoices').filter(i => i.customerId === id), pays = G.all('payments').filter(p => p.customerId === id),
        props = G.propsOf(id), bal = G.customerBalance(id), credit = G.customerCredit(id);
      const visits = G.all('visits').filter(v => jobs.some(j => j.id === v.jobId));
      const upcoming = visits.filter(v => v.status === 'scheduled' && v.date >= G.today()).sort((a, b) => a.date.localeCompare(b.date));
      const photos = visits.flatMap(v => (v.photos || []).map(p => Object.assign({ date: v.date }, p))).sort((a, b) => b.date.localeCompare(a.date));
      const money_ = moneyEvents(id);
      // Tab names only, no counts (owner, 24 Nov — N16). Jobs are in Info under each address (N18).
      const tabs = [['overview', 'Info'], ['invoices', 'Invoices'], ['payments', 'Payments'], ['photos', 'Photos'], ['history', 'Notes & history'], ['quotes', 'Quotes']];
      let body = '';
      if (tab === 'overview') {
        body = `${c.notes ? `<div class="note">${h(c.notes)}</div>` : ''}
          ${c.jobInstructions ? `<div class="note"><b>Job instructions:</b> ${h(c.jobInstructions)}</div>` : ''}
          ${G.show('custUpcoming') ? upcomingBlock(upcoming, jobs, props) : ''}
          ${heldRows(id)}
          ${!G.show('custDetails') ? '' : `<div class="section-h"><h2>Details</h2><a href="#" data-act="editCustomer" data-id="${id}">Edit</a></div>
          <dl class="kv card">${[['Phone', phoneShow(c.phone)], ['Mobile', phoneShow(c.phone2)], ['Email', c.email], ['Business', c.company], ['Billing address', sameAsProperty(c.billingAddress, props) ? '' : c.billingAddress], ['Payment terms', G.termLabel(G.custTerm(id))], ['Discount', c.discountPct ? c.discountPct + '%' : ''], ['Send invoices by', (G.DELIVERY.find(x => x[0] === c.delivery) || [])[1] || ''], ['Source', c.source], ['Referred by', c.referredBy], ['Customer since', G.fmtDateY(c.created)], ['Tags', (c.tags || []).join(', ')]]
            .concat(G.customFieldsPairs('customer', c)).filter(x => x[1]).map(([k, v]) => `<dt>${h(k)}</dt><dd${/⚠/.test(v) ? ' class="red-t"' : ''}>${h(v)}</dd>`).join('')}</dl>`}
          <div class="section-h"><h2>${props.length > 1 ? `Properties · ${props.length}` : 'Property'}</h2><a href="#" data-act="newProperty" data-cid="${id}">+ Add property</a></div>
          ${props.length ? `<div class="list prop-card">${props.map(p => propRow(p) + workLines(jobs.filter(j => j.status === 'active' && j.propertyId === p.id))).join('')}</div>` : `<div class="card"><p class="small muted">No property yet.</p><button class="btn alt block" data-act="newProperty" data-cid="${id}">+ Add property</button></div>`}
          ${(() => { const loose = jobs.filter(j => j.status === 'active' && !props.some(p => p.id === j.propertyId)); return loose.length ? `<div class="section-h"><h2>Other work</h2></div><div class="list">${workLines(loose)}</div>` : ''; })()}
          ${(() => { const past = jobs.filter(j => j.status !== 'active').sort((a, b) => (b.created || '').localeCompare(a.created || '')); return past.length ? `<details class="card past-jobs"><summary><b>Past jobs</b> <span class="small muted">finished and cancelled</span></summary>${G.jobRows(past, { cust: true })}</details>` : ''; })()}`;
      } else if (tab === 'jobs') {
        // Last thing done on each job: created, or a visit completed.
        const last = j => G.jobVisits(j.id).filter(v => v.status === 'done').map(v => ({ d: v.completedAt || v.date, t: v.doneAt || 0, step: 2 }))
          .concat([{ d: j.created || '', t: j.createdAt || 0, step: 1 }]).sort(newestFirst)[0];
        body = (jobs.length ? G.jobRows(jobs.map(j => ({ j, k: last(j) })).sort((a, b) => newestFirst(a.k, b.k)).map(x => x.j)) : G.empty('No jobs.')) + `<button class="btn alt block" data-act="newJob" data-cid="${id}">+ New job</button>`;
      }
      else if (tab === 'quotes') body = (quotes.length ? G.quoteRows(quotes.sort((a, b) => newestFirst({ d: a.created || '', t: a.createdAt }, { d: b.created || '', t: b.createdAt })), { cust: true }) : G.empty('No quotes.')) + `<button class="btn alt block" data-act="newQuote" data-cid="${id}">+ New quote</button>`;
      else if (tab === 'invoices') body = pastList(id, (invs.length ? G.invoiceRows(invs.sort((a, b) => newestFirst({ d: a.issued || '', t: a.createdAt }, { d: b.issued || '', t: b.createdAt }) || b.num - a.num), { cust: true }) : G.empty('No invoices.')) + `<button class="btn alt block" data-act="newInvoice" data-cid="${id}">+ New invoice</button>`);
      else if (tab === 'payments') body = (money_.length ? `<div class="list">${money_.sort(newestFirst).map(e => evRow(e, { noTime: true })).join('')}</div>` : G.empty('No payments.'))
        + `<div class="actions"><button class="btn alt" data-act="custPayment" data-id="${id}">+ Record payment</button>${refundable(id) ? `<button class="btn alt" data-act="refundNew" data-id="${id}">↩ Refund</button>` : ''}</div>`;
      else if (tab === 'photos') body = photos.length ? `<div class="photos card">${photos.map(p => `<figure><img data-photo="${p.id}" data-act="viewPhoto" data-id="${p.id}" alt=""><figcaption>${h(p.tag !== 'general' ? p.tag : '')} ${h(G.fmtShort(p.date))}</figcaption></figure>`).join('')}</div>` : G.empty('No photos yet. Add before/after photos when you complete a visit.');
      else if (tab === 'history') body = timeline(id);

      return `<div class="card head-card">
          <div class="head-row"><div class="avatar lg">${h(G.initials(c.name))}</div>
          <div class="grow"><h2>${h(c.name)}</h2>${(c.tags || []).length ? `<div class="head-tags">${c.tags.map(t => `<span class="badge">${h(t)}</span>`).join('')}</div>` : ''}${(a => a ? `<div class="small head-addr">${h(a)}${props.length > 1 ? ` <span class="muted">+ ${G.nOf(props.length - 1, 'more property', 'more properties')}</span>` : ''}</div>` : '')((props[0] || {}).address || c.billingAddress)}<div class="small muted">${h(c.company || '')} ${c.prospect ? badge('prospect') : ''} ${c.archived ? badge('archived') : ''}</div></div>
          <button class="icon-btn dark" data-act="customerMenu" data-id="${id}" aria-label="More">⋮</button></div>
          ${G.contactBar(c, (props[0] || {}).address || c.billingAddress, props[0], { fourth: `<a class="ct" href="#" data-act="custPayment" data-id="${id}"><span>💵</span>Payment</a>` })}
          <div class="quick"><button class="btn alt" data-act="newJob" data-cid="${id}">+ Job</button><button class="btn alt" data-act="newQuote" data-cid="${id}">+ Quote</button><button class="btn alt" data-act="newInvoice" data-cid="${id}">+ Invoice</button></div>
        </div>
        <div id="custPinMark"></div>
        <div class="cust-pin">
          <div class="cust-sum">
            <div class="cs-figs"><span><small>Balance owing</small><b class="${bal > 0 ? 'red-t' : ''}">${money(bal)}</b></span><span><small>Credit available</small><b>${money(credit)}</b>${credit > 0 ? `<a href="#" class="cs-link" data-act="refundNew" data-id="${id}">↩ Refund</a>` : ''}</span><span><small>Total paid (lifetime)</small><b>${money(G.customerLifetime(id))}</b></span></div></div>
          <div class="tabs" id="custTabs">${tabs.map(([k, t]) => `<button class="${k === tab ? 'on' : ''}" data-act="custTab" data-val="${k}">${t}</button>`).join('')}</div>
        </div>
        <div class="cust-body">${body}</div>`;
    },
    after(root) {
      // Pinned summary + tab bar sit right under the green top bar. The tab bar keeps exactly the
      // sideways position you left it at; tapping a tab never slides it.
      const pin = root.querySelector('.cust-pin'), tb = root.querySelector('#custTabs'), top = document.querySelector('.topbar');
      if (pin && top) pin.style.top = top.offsetHeight + 'px';
      // A short tab is padded just enough that the pinned bar can stay put (no jump, no big gap).
      const body = root.querySelector('.cust-body'), nav = document.querySelector('.tabbar');
      if (body && pin && top) body.style.minHeight = Math.max(0, window.innerHeight - top.offsetHeight - pin.offsetHeight - (nav ? nav.offsetHeight : 0)) + 'px';
      if (tb) { tb.scrollLeft = G.state.custTabsX || 0; tb.addEventListener('scroll', () => { G.state.custTabsX = tb.scrollLeft; }, { passive: true }); }
    }
  };
  G.act('custTab', d => {
    const tb = document.getElementById('custTabs'); if (tb) G.state.custTabsX = tb.scrollLeft;
    const mark = document.getElementById('custPinMark'), pinned = mark && window.scrollY > mark.offsetTop;
    G.state.tab.cust = d.val; G.render();
    // If the summary was pinned, keep it pinned: start the new tab right under it.
    const m2 = document.getElementById('custPinMark'); if (pinned && m2) window.scrollTo(0, m2.offsetTop);
  });
  G.act('histFilter', d => { G.state.filter.custHist = d.val; G.render(); });

  // Notes & history: one timeline, newest first. Your own notes are highlighted, editable and can be
  // pinned to the top; automatic entries are plain. (A printed statement reads oldest → newest.)
  function timeline(cid) {
    const f = G.state.filter.custHist || 'all';
    const ev = events(cid).filter(e => f === 'all' || e.cat === f);
    const pinned = ev.filter(e => e.pinned).sort(newestFirst), rest = ev.filter(e => !e.pinned).sort(newestFirst);
    const chips = [['all', 'All'], ['notes', 'Notes'], ['money', 'Money'], ['jobs', 'Jobs']];
    return `<div class="chips">${chips.map(([k, t]) => `<button class="chip ${k === f ? 'on' : ''}" data-act="histFilter" data-val="${k}">${t}</button>`).join('')}</div>
      <button class="btn alt block" data-act="newNote" data-cid="${cid}">+ Add note</button><div style="height:10px"></div>
      ${pinned.length + rest.length ? `<div class="list">${pinned.concat(rest).map(evRow).join('')}</div>` : G.empty('Nothing yet.')}`;
  }

  // ---------- forms ----------
  // The customer's optional details, shared by the full form and the quick one opened while making a job (Sunday pack,
  // 14 Dec: "More details…" there shows the same fields).
  G.customerMoreHtml = (c, isNew) => { const S = G.db().settings; return `${G.fld('Business name (optional)', 'company', c.company)}
      ${G.fld('Billing address' + (isNew ? ' (if different)' : ''), 'billingAddress', c.billingAddress)}
      <div class="grid2">${G.sel('Payment terms', 'payTerm', c.payTerm || '', [['', 'Default (' + G.termLabel(S.payTerm) + ')']].concat(G.TERMS.map(t => [t[0], t[1]])))}${G.fld('Discount %', 'discountPct', c.discountPct || '', 'number', 'step="0.1" min="0" max="100"')}</div>
      <div class="grid2">${G.sel('Send invoices by', 'delivery', c.delivery || '', G.DELIVERY)}${G.sel('Lead source', 'source', c.source || '', G.LEAD_SOURCES)}</div>
      <div class="grid2">${G.fld('Referred by', 'referredBy', c.referredBy)}${G.fld('Tags', 'tags', (c.tags || []).join(', '), 'text', 'placeholder="weekly, VIP"')}</div>
      <label class="checkline"><input type="checkbox" name="prospect" ${c.prospect ? 'checked' : ''}> Prospect (quoted, not a customer yet)</label>
      ${G.area('Job instructions (shown on every visit)', 'jobInstructions', c.jobInstructions, 'placeholder="Gate code 1234, dog in backyard"')}
      ${G.area('Private notes', 'notes', c.notes)}
      ${G.customFieldsHtml('customer', c)}`; };
  G.customerMoreRead = (c, fd) => {
    Object.assign(c, { company: fd.get('company').trim(), email: (fd.get('email') || '').trim(), phone2: G.phoneClean(fd.get('phone2') || ''), billingAddress: fd.get('billingAddress').trim(),
      source: fd.get('source'), notes: fd.get('notes').trim(), tags: fd.get('tags').split(',').map(x => x.trim()).filter(Boolean), payTerm: fd.get('payTerm'),
      discountPct: +fd.get('discountPct') || 0, delivery: fd.get('delivery'), referredBy: fd.get('referredBy').trim(), prospect: !!fd.get('prospect'), jobInstructions: fd.get('jobInstructions').trim() });
    G.readCustomFields('customer', c, fd);
  };
  G.customerForm = function (c, after) {
    const isNew = !c; c = c || { tags: [] };
    const sheet = G.openSheet(`<h2>${isNew ? 'New customer' : 'Edit customer'}</h2><form autocomplete="off">
      ${G.fld('Name *', 'name', c.name, 'text', 'required placeholder="First and last name"')}
      <div class="grid2">${G.fld('Phone', 'phone', G.phoneFmt(c.phone), 'tel', 'placeholder="+1-000-000-0000" data-phone')}${G.fld('Mobile', 'phone2', G.phoneFmt(c.phone2), 'tel', 'placeholder="+1-000-000-0000" data-phone')}</div>
      ${G.fld('Email', 'email', c.email, 'email')}
      ${isNew ? G.fld('Service address (property)', 'propAddress', '', 'text', 'placeholder="123 Main St, City"') + G.fld('Price per cut ($, optional)', 'pricePerCut', '', 'number', 'step="0.01" inputmode="decimal"') : ''}
      <details ${isNew ? '' : 'open'}><summary class="more-sum">More details</summary>
      ${G.customerMoreHtml(c, isNew)}
      </details>
      ${G.formEnd('Save customer')}</form>`, fd => {
      c.name = fd.get('name').trim(); c.phone = G.phoneClean(fd.get('phone'));
      G.customerMoreRead(c, fd);
      if (isNew) {
        c.created = G.today(); G.add('customers', c);
        const pa = (fd.get('propAddress') || '').trim() || c.billingAddress;
        if (pa) {
          const prop = G.add('properties', { customerId: c.id, address: pa, type: 'Single family', pricePerCut: +fd.get('pricePerCut') || 0, notes: '', created: G.today() });
          G.addrCoords(G.$('#sheet [name=propAddress]'), prop);
        }
        if (!c.billingAddress && pa) c.billingAddress = pa;
      }
      G.save(); G.toast('Customer saved');
      if (after) return after(c);
      G.go('#/customer/' + c.id);
    });
    ['propAddress', 'billingAddress'].forEach(n => G.wireAddress(sheet.querySelector(`[name=${n}]`)));
  };
  G.act('newCustomer', () => G.customerForm());
  G.act('editCustomer', d => G.customerForm(G.get('customers', d.id)));

  G.propertyForm = function (p, cid) {
    const isNew = !p; p = p || { customerId: cid, type: 'Single family' };
    G.openSheet(`<h2>${isNew ? 'New property' : 'Edit property'}</h2><form>
      ${G.fld('Address *', 'address', p.address, 'text', 'required')}
      <div class="grid2">${G.sel('Type', 'type', p.type || '', [''].concat(G.PROPERTY_TYPES))}${G.fld('Price per cut ($)', 'pricePerCut', p.pricePerCut || '', 'number', 'step="0.01" inputmode="decimal"')}</div>
      <div class="grid3">${G.fld('Lawn size', 'lawnSize', p.lawnSize, 'text', 'placeholder="5,000 sq ft"')}${G.fld('Lot size', 'propertySize', p.propertySize)}${G.fld('Mulch qty', 'mulch', p.mulch, 'text', 'placeholder="3 yd"')}</div>
      ${G.fld('Name on invoices (optional)', 'displayName', p.displayName, 'text', 'placeholder="e.g. Cottage"')}
      ${G.area('Job instructions for this property', 'jobInstructions', p.jobInstructions, 'placeholder="Side gate, don\'t mow the wildflower bed"')}
      ${G.area('Notes', 'notes', p.notes)}
      ${G.customFieldsHtml('property', p)}
      <div class="fld"><span>GPS location</span><div class="small">${p.lat ? `📍 ${p.lat}, ${p.lng}` : 'Not saved yet. It lets the app put your day in drive order.'}</div>
      ${isNew ? '' : '<button type="button" class="btn alt block" id="propGps" style="margin-top:6px">📍 Save my current location (stand at the property)</button>'}</div>
      ${G.formEnd('Save', isNew ? '' : '<button type="button" class="btn red" id="delProp">Delete</button>')}</form>`, fd => {
      Object.assign(p, { address: fd.get('address').trim(), type: fd.get('type'), pricePerCut: +fd.get('pricePerCut') || 0, lawnSize: fd.get('lawnSize').trim(), propertySize: fd.get('propertySize').trim(), mulch: fd.get('mulch').trim(), displayName: fd.get('displayName').trim(), jobInstructions: fd.get('jobInstructions').trim(), notes: fd.get('notes').trim() });
      G.readCustomFields('property', p, fd);
      if (isNew) { p.created = G.today(); G.add('properties', p); }
      G.addrCoords(G.$('#sheet [name=address]'), p);   // a picked position, or the new address looked up (pre-replay build)
      G.save(); G.render();
    });
    G.wireAddress(G.$('#sheet [name=address]'));
    if (G.$('#propGps')) G.$('#propGps').onclick = () => G.saveGPS(p);
    const del = G.$('#delProp');
    if (del) del.onclick = () => { G.closeSheet(); G.undoable('Property deleted', () => G.remove('properties', x => x.id === p.id), { ask: 'Delete this property?', yes: 'Delete', trash: { kind: 'Property', label: `${p.address || 'Property'} · ${G.customer(p.customerId).name}` } }); };
  };
  G.act('newProperty', d => G.propertyForm(null, d.cid));
  G.act('editProperty', d => G.propertyForm(G.get('properties', d.id)));

  G.noteForm = function (n, cid) {
    const isNew = !n; n = n || { customerId: cid, date: G.today() };
    G.openSheet(`<h2>${isNew ? 'Add note' : 'Edit note'}</h2><form>
      ${G.fld('Date', 'date', n.date, 'date')}${G.area('Note *', 'text', n.text, 'required')}
      <label class="checkline"><input type="checkbox" name="pinned" ${n.pinned ? 'checked' : ''}> 📌 Pin to the top of Notes &amp; history</label>
      ${G.formEnd('Save', isNew ? '' : '<button type="button" class="btn red" id="delNote">Delete</button>')}</form>`, fd => {
      Object.assign(n, { date: fd.get('date') || G.today(), text: fd.get('text').trim(), pinned: !!fd.get('pinned') });
      if (isNew) G.add('notes', n);
      G.save(); G.render();
    });
    const del = G.$('#delNote');
    if (del) del.onclick = () => { G.closeSheet(); G.undoable('Note deleted', () => G.remove('notes', x => x.id === n.id), { ask: 'Delete this note?', yes: 'Delete', trash: { kind: 'Note', label: `${G.customer(n.customerId).name}: ${String(n.text || '').slice(0, 60)}` } }); };
  };
  G.act('newNote', d => G.noteForm(null, d.cid));
  G.act('editNote', d => G.noteForm(G.get('notes', d.id)));

  G.act('customerMenu', d => {
    const c = G.get('customers', d.id);
    const row = (id, icon, t, s, cls = '') => `<div class="row" id="${id}"><div class="avatar sm">${icon}</div><div class="main"><b class="${cls}">${t}</b>${s ? `<small>${s}</small>` : ''}</div></div>`;
    G.openSheet(`<h2>${h(c.name)}</h2><div class="list">
      ${row('cmEdit', '✏️', 'Edit details', '')}
      ${row('cmStmt', '📑', 'Account statement (PDF)', 'All invoices, payments and balance')}
      ${c.prospect ? row('cmConv', '⭐', 'Make customer', 'No longer a prospect') : ''}
      ${row('cmArch', '🗄', (c.archived ? 'Unarchive' : 'Archive') + ' customer', 'Hide from lists, keep all history')}
      ${row('cmOpen', '📒', 'Opening balance', 'What they owed you (or you owed them) before using this app')}
      ${row('cmMerge', '🔗', 'Merge into another customer…', 'Same person entered twice: move everything to one')}
      ${row('cmDel', '🗑', 'Delete customer', 'Only when they have no invoices or payments', 'red-t')}
      ${G.isOwner() && !c.removed ? row('cmForget', '🧹', 'Remove for good…', 'They asked to be forgotten: erase this person (owner only)', 'red-t') : ''}
      </div><button class="btn alt block" data-act="close">Close</button>`);
    G.$('#cmEdit').onclick = () => G.customerForm(c);
    G.$('#cmStmt').onclick = () => { G.closeSheet(); G.pdfStatement(c.id); };
    if (G.$('#cmConv')) G.$('#cmConv').onclick = () => { c.prospect = false; G.save(); G.closeSheet(); G.render(); };
    G.$('#cmArch').onclick = () => { c.archived = !c.archived; G.save(); G.closeSheet(); G.render(); };
    G.$('#cmDel').onclick = () => { G.closeSheet(); G.askDeleteCustomer(c); };
    if (G.$('#cmForget')) G.$('#cmForget').onclick = () => { G.closeSheet(); G.askRemoveForGood(c); };
    G.$('#cmMerge').onclick = () => { G.closeSheet(); G.mergeInto(c); };
    G.$('#cmOpen').onclick = () => { G.closeSheet(); G.openingForm(c); };
  });

  // Payment method as big chips (e-Transfer first — this is Canada).
  // Only the methods the business takes (Settings); the first is chosen unless the one asked for is among them.
  G.methodChips = cur => { const list = G.payMethods(), pick = list.includes(cur) ? cur : list[0];
    return `<div class="fld"><span>Method</span><div class="chips wrap">${list.map(m => `<label class="chip-radio"><input type="radio" name="method" value="${h(m)}" ${m === pick ? 'checked' : ''}><span>${h(m)}</span></label>`).join('')}</div></div>`; };

  // Record a payment for a customer: oldest invoices first, anything extra kept as credit.
  G.act('custPayment', d => {
    const c = G.get('customers', d.id), bal = G.customerBalance(c.id);
    const open = G.all('invoices').filter(i => i.customerId === c.id && G.isOpenInv(i));
    G.openSheet(`<h2>Record payment — ${h(c.name)}</h2>
      <p class="muted small">${open.length ? `Owes ${money(bal)} on ${open.length} invoice${open.length > 1 ? 's' : ''}. Paid oldest first; anything extra becomes credit for future invoices.` : 'Nothing owing — this will be saved as credit (pre-payment) and used on their next invoice.'}</p><form>
      ${G.fld('Amount *', 'amount', d.amount || (bal ? bal.toFixed(2) : ''), 'number', 'step="0.01" min="0.01" required inputmode="decimal"')}
      ${G.methodChips(d.method || 'e-Transfer')}
      ${G.fld('Date', 'date', d.date || G.today(), 'date')}
      ${G.fld('Reference / note (e-Transfer ref, cheque #)', 'ref', d.ref || '')}
      ${G.formEnd('Save payment')}</form>`, (fd, form) => {
      if (!G.futurePayOk(form, fd.get('date'))) return false;
      const r = G.applyPayment(c.id, +fd.get('amount'), fd.get('date') || G.today(), fd.get('method'), fd.get('ref').trim());
      G.save();
      G.toast(r.made.length ? `Paid ${r.made.length} invoice${r.made.length > 1 ? 's' : ''}${r.left > 0 ? ' · ' + money(r.left) + ' kept as credit' : ''}` : `${money(r.left)} saved as credit`);
      G.render();
    });
  });

  // ---------- price per cut: mass update ----------
  V.prices = {
    title: 'Price per cut', tab: 'more',
    render() {
      const props = G.all('properties').filter(p => !(G.get('customers', p.customerId) || {}).archived).sort((a, b) => G.customer(a.customerId).name.localeCompare(G.customer(b.customerId).name));
      return `<div class="card"><h3>Seasonal price change</h3><form id="pctForm" class="grid2" style="align-items:end">${G.fld('Change all prices by %', 'pct', 5, 'number', 'step="0.5"')}<button class="btn">Apply</button></form>
        <label class="checkline"><input type="checkbox" id="updJobs" checked> Also update the per-visit price on active recurring mowing jobs</label></div>
        <p class="small muted pad-l">Edit a price and it saves right away.</p>
        ${props.length ? `<div class="list">${props.map(p => `<div class="row"><div class="main"><b>${h(G.customer(p.customerId).name)}</b><small>${h(p.address)}${p.lawnSize ? ' · ' + h(p.lawnSize) : ''}</small></div>
          <input class="price-in" type="number" step="0.01" inputmode="decimal" data-pid="${p.id}" value="${+p.pricePerCut || ''}" placeholder="$"></div>`).join('')}</div>` : G.empty('No properties yet.')}`;
    },
    after(root) {
      const updJobs = root.querySelector('#updJobs');
      const syncJobs = p => {
        if (!updJobs || !updJobs.checked) return;
        G.all('jobs').filter(j => j.propertyId === p.id && j.status === 'active' && j.billing === 'per_visit' && j.rule && j.rule.freq !== 'none')
          .forEach(j => { const it = j.items.find(i => /mow|cut|grass/i.test(i.desc)); if (it) it.price = +p.pricePerCut; });
      };
      root.querySelectorAll('.price-in').forEach(inp => inp.onchange = () => { const p = G.property(inp.dataset.pid); p.pricePerCut = +inp.value || 0; syncJobs(p); G.save(); G.fbField(inp); });
      root.querySelector('#pctForm').onsubmit = e => {
        e.preventDefault();
        const pct = +new FormData(e.target).get('pct') || 0; if (!pct) return;
        G.undoable(`Prices changed by ${pct}%`, () => G.all('properties').forEach(p => { if (+p.pricePerCut) { p.pricePerCut = Math.round(p.pricePerCut * (1 + pct / 100) * 100) / 100; syncJobs(p); } }))
          .then(done => { const b = G.$('#pctForm button:not([type=button])'); if (done && b) { b.dataset.fb = 'pct'; G.fb(b, 'ok'); } });
      };
    }
  };

  // ---------- find & merge duplicate customers ----------
  const digits = x => String(x || '').replace(/\D/g, '').slice(-10);
  const addrKey = a => String(a || '').toLowerCase().split(',')[0].replace(/\b(street|st|avenue|ave|road|rd|drive|dr|crescent|cres|court|crt|boulevard|blvd|lane|ln|way|place|pl)\b\.?/g, '').replace(/[^a-z0-9]/g, '');
  G.findDuplicates = function () {
    const cs = G.all('customers'), groups = new Map(), parent = {};
    const find = x => parent[x] === x ? x : (parent[x] = find(parent[x]));
    cs.forEach(c => { parent[c.id] = c.id; });
    const link = (a, b) => { if (a !== b) parent[find(a)] = find(b); };
    const idx = {};
    const put = (k, id) => { if (!k) return; if (idx[k]) link(idx[k], id); else idx[k] = id; };
    cs.forEach(c => {
      [c.phone, c.phone2].map(digits).filter(d => d.length === 10).forEach(d => put('p' + d, c.id));
      if (c.email) put('e' + c.email.trim().toLowerCase(), c.id);
      G.propsOf(c.id).map(p => addrKey(p.address)).filter(k => k.length > 4).forEach(k => put('a' + k, c.id));
      if (/^\d+\s+\S/.test(c.name || '')) put('a' + addrKey(c.name), c.id);   // name that is really an address
    });
    cs.forEach(c => { const r = find(c.id); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(c); });
    return [...groups.values()].filter(g => g.length > 1);
  };
  // Item 58 (7 Dec): a customer in a merge question — the name with an address or phone, so two of the same name differ.
  const who = c => { const a = (G.propsOf(c.id)[0] || {}).address || c.billingAddress, ph = c.phone || c.phone2; return c.name + (a ? ` (${a})` : ph ? ` (${G.phoneFmt(G.phoneClean(ph))})` : ''); };
  const recordCount = cid => ['jobs', 'quotes', 'invoices', 'payments', 'refunds', 'properties', 'notes'].reduce((a, k) => a + G.all(k).filter(x => x.customerId === cid).length, 0);
  V.duplicates = {
    title: 'Duplicates', tab: 'more',
    render() {
      const gs = G.findDuplicates();
      return `<p class="small muted pad-l">Customers sharing a phone number, email or street address — or whose name is an address. Merging moves everything (properties, jobs, invoices, payments, notes) into the one you keep. Undo is available.</p>
        ${gs.length ? gs.slice(0, 80).map((g, n) => `<div class="card"><div class="list">${g.map(c => `<label class="row"><input type="radio" name="keep${n}" value="${c.id}" ${c === g.slice().sort((a, b) => recordCount(b.id) - recordCount(a.id))[0] ? 'checked' : ''}><div class="main"><b>${h(c.name)}</b><small>${h([(G.propsOf(c.id)[0] || {}).address, c.phone || c.phone2, c.email].filter(Boolean).join(' · '))} · ${recordCount(c.id)} records</small></div></label>`).join('')}</div>
          <div class="actions"><button class="btn" data-act="mergeDup" data-n="${n}">Merge into selected</button><button class="btn alt" data-act="notDup" data-ids="${g.map(c => c.id).join(',')}">Not duplicates</button></div></div>`).join('') : G.empty('No duplicates found ✓')}`;
    }
  };
  G.act('notDup', d => { const ids = d.ids.split(','); G.all('customers').forEach(c => { if (ids.includes(c.id)) c.notDup = (c.notDup || []).concat(ids.filter(x => x !== c.id)); }); G.save(); G.render(); });
  const _find = G.findDuplicates;
  G.findDuplicates = () => _find().map(g => g.filter(c => !g.every(o => o === c || (c.notDup || []).includes(o.id)))).filter(g => g.length > 1);
  G.act('mergeDup', d => {
    const g = G.findDuplicates()[+d.n]; if (!g) return;
    const keepId = (document.querySelector(`[name=keep${d.n}]:checked`) || {}).value, keep = G.get('customers', keepId);
    const others = g.filter(c => c.id !== keepId);
    G.undoable(`Merged ${others.length + 1} customers into ${keep.name}`, () => G.mergeCustomers(keep, others), { ask: `Merge ${others.map(who).join(', ')} into ${who(keep)}?`, yes: 'Merge' });
  });
  // What a customer has on file (for the delete and merge previews).
  G.customerFile = cid => {
    const jobs = G.all('jobs').filter(j => j.customerId === cid), jids = new Set(jobs.map(j => j.id));
    const invs = G.all('invoices').filter(i => i.customerId === cid), pays = G.all('payments').filter(p => p.customerId === cid && !p.voided), refs = G.all('refunds').filter(r => r.customerId === cid);
    return { jobs: jobs.length, visits: G.all('visits').filter(v => jids.has(v.jobId)).length, quotes: G.all('quotes').filter(q => q.customerId === cid).length,
      invoices: invs.filter(i => i.status !== 'draft').length, drafts: invs.filter(i => i.status === 'draft').length, payments: pays.length,
      paid: G.r2(pays.reduce((s2, p) => s2 + (+p.amount || 0), 0)), refunds: refs.length, properties: G.propsOf(cid).length, notes: G.all('notes').filter(n => n.customerId === cid).length,
      past: G.all('pastInvoices').filter(p => p.customerId === cid).length };
  };
  const fileText = f => [[f.invoices, 'invoice'], [f.drafts, 'draft invoice'], [f.payments, 'payment'], [f.refunds, 'refund'], [f.quotes, 'quote'], [f.jobs, 'job'], [f.visits, 'visit'], [f.properties, 'property', 'properties'], [f.notes, 'note'], [f.past, 'past-season invoice']]
    .filter(([n]) => n).map(([n, s1, pl]) => `${n} ${n === 1 ? s1 : (pl || s1 + 's')}`).join(', ');
  // N4: a customer with invoices or payments cannot be deleted (it would change the money reports with no
  // trace) — archive them instead. Others: show exactly what goes; it lands in More → Deleted items.
  G.askDeleteCustomer = c => {
    const f = G.customerFile(c.id);
    if (f.invoices || f.payments || f.refunds) {
      G.openSheet(`<h2>${h(c.name)} can't be deleted</h2><p>They have ${h(fileText({ invoices: f.invoices, payments: f.payments, refunds: f.refunds }))}${f.paid ? ` (${money(f.paid)} paid)` : ''}. Deleting would change your money reports.</p>
        <p class="small muted">Archive them instead: they leave your lists and pickers, and all their history stays.</p>
        <div class="actions"><button class="btn alt" data-act="close">Cancel</button>${c.archived ? '' : `<button class="btn" id="cdArch">Archive ${h(c.name)}</button>`}</div>`);
      const b = G.$('#cdArch'); if (b) b.onclick = () => { c.archived = true; G.save(); G.closeSheet(); G.render(); };
      return;
    }
    const what = fileText(f);
    G.undoable(`${c.name} deleted`, () => { G.deleteCustomer(c.id); location.hash = '#/customers'; },
      { ask: `Delete ${c.name}${what ? ' with ' + what : ''}? You can put it back from More → Deleted items.`, yes: 'Delete', trash: { kind: 'Customer', label: c.name + (what ? ' · ' + what : '') } });
  };
  // Remove for good (owner, 24 Nov 2026): owner only, asks twice, cannot be undone. No money records:
  // everything erased, not kept in Deleted items. With money records: the person erased, the invoices and
  // payments kept under "Removed customer" for the 6 years tax rules require (see G.eraseCustomer).
  G.askRemoveForGood = async c => {
    if (!G.isOwner()) { G.warn('Only the owner can remove a customer for good.'); return; }
    if (!(await G.unlockSpace('Remove for good'))) return;   // the locked space (security package)
    const f = G.customerFile(c.id), money = G.hasMoneyRecords(c.id);
    const first = money
      ? `Remove ${c.name} for good? Their name, phone, email, addresses, notes and photos are erased. Their ${fileText({ invoices: f.invoices, payments: f.payments, refunds: f.refunds })} stay, under "Removed customer", for the 6 years tax rules require.`
      : `Remove ${c.name} for good? Everything about them is erased${fileText(f) ? ' (' + fileText(f) + ')' : ''}. Unlike Delete, it is not kept in Deleted items and cannot be put back.`;
    if (!(await G.confirm(first, 'Continue'))) return;
    if (!(await G.confirm(`This cannot be undone. Remove ${c.name} for good?`, 'Remove for good'))) return;
    if (!(await G.forGoodCode('Remove for good'))) return;
    G.eraseCustomer(c.id); G.save(); await G.flush(); await G.cleanPhotos(); G.forGoodSend();
    location.hash = '#/customers';
  };
  // N8: merge any customer into another (same person entered twice).
  // Undo for this one change (build 4): More → Deleted items puts every moved record back.
  G.mergeCustomers = (keep, others) => G.recordChange({ kind: 'Merge', label: `${others.map(o => o.name).join(', ')} merged into ${keep.name}` }, () => {
      others.forEach(o => {
        ['jobs', 'quotes', 'invoices', 'payments', 'allocations', 'refunds', 'properties', 'notes', 'expenses', 'pastInvoices'].forEach(k => G.all(k).forEach(x => { if (x.customerId === o.id) x.customerId = keep.id; }));
        ['phone', 'phone2', 'email', 'company', 'billingAddress', 'source', 'referredBy', 'jobInstructions', 'payTerm', 'delivery'].forEach(f => { if (!keep[f] && o[f]) keep[f] = o[f]; });
        if (!keep.phone2 && o.phone && o.phone !== keep.phone) keep.phone2 = o.phone;
        keep.tags = [...new Set((keep.tags || []).concat(o.tags || []))];
        if (o.notes) keep.notes = [keep.notes, o.notes].filter(Boolean).join('\n');
        if (/^\d+\s/.test(keep.name) && !/^\d+\s/.test(o.name)) keep.name = o.name;   // prefer a real name over an address
        G.remove('customers', c => c.id === o.id);
      });
      // Same address twice now under one customer: keep one property, repoint its jobs.
      G.remove('properties', p => p.customerId === keep.id && !String(p.address || '').trim() && !G.all('jobs').some(j => j.propertyId === p.id));
      const seen = {};
      G.propsOf(keep.id).forEach(p => { const k = addrKey(p.address); if (seen[k]) { G.all('jobs').forEach(j => { if (j.propertyId === p.id) j.propertyId = seen[k]; }); G.remove('properties', x => x.id === p.id); } else seen[k] = p.id; });
  });
  G.mergeInto = c => {
    const list = G.all('customers').filter(x => x.id !== c.id).sort((a, b) => a.name.localeCompare(b.name));
    if (!list.length) { G.warn('No other customer to merge into.'); return; }
    G.openSheet(`<h2>Merge ${h(c.name)} into…</h2><form>${G.customerField('')}<div id="mgPrev" class="small muted"></div>
      <p class="small muted">Everything of ${h(c.name)} (${h(fileText(G.customerFile(c.id)) || 'nothing on file')}) moves to the customer you pick, and ${h(c.name)} is removed. Phone, email and notes fill in where the other one has none.</p>${G.formEnd('Merge')}</form>`, fd => {
      const keep = G.get('customers', fd.get('customerId')); if (!keep || keep.id === c.id) { G.warn('Choose the other customer — the one to keep'); return false; }
      G.undoable(`${c.name} merged into ${keep.name}`, () => G.mergeCustomers(keep, [c]), { ask: `Merge ${who(c)} into ${who(keep)}? Undo is in Deleted items.`, yes: 'Merge' });
    });
    G.wireCustomerField(G.$('#sheet'));
  };

  // N7: opening balance — what a customer owed (or had as credit) before the app was used. Owed: an invoice
  // marked "opening" (it can be paid, shows on statements and in what is owed; it is NOT this period's sales).
  // Credit: a payment marked "opening" (usable on invoices; not money received now).
  G.openingForm = c => {
    G.openSheet(`<h2>Opening balance · ${h(c.name)}</h2><form>
      <div class="fld"><span>Before using this app</span><div class="seg" id="obSeg"><button type="button" class="on" data-v="owe">They owed me</button><button type="button" data-v="credit">I owed them (credit)</button></div></div>
      <input type="hidden" name="kind" value="owe">
      ${G.fld('Amount ($) *', 'amount', '', 'number', 'required step="0.01" min="0.01" inputmode="decimal"')}
      ${G.fld('As of', 'date', G.today(), 'date')}${G.fld('Note', 'note', '', 'text', 'placeholder="e.g. from my old app, invoice 1187"')}
      <p class="small muted">Counts in what they owe and on statements — not in this season's sales or money received.</p>${G.formEnd('Save')}</form>`, fd => {
      const amt = G.r2(+fd.get('amount') || 0), date = fd.get('date') || G.today(), note = String(fd.get('note') || '').trim();
      if (!(amt > 0)) { G.warn('Enter the amount'); return false; }
      if (fd.get('kind') === 'credit') G.add('payments', { customerId: c.id, invoiceId: '', date, amount: amt, method: 'Opening balance', ref: '', note: 'Opening credit' + (note ? ' · ' + note : ''), opening: true });
      else G.createInvoice({ customerId: c.id, issued: date, due: date, payTerm: 'receipt', items: [{ desc: 'Opening balance' + (note ? ' — ' + note : ''), qty: 1, price: amt, taxable: false }], taxRate: 0, opening: true, notes: '' });
      G.save(); G.render();
    });
    const seg = G.$('#obSeg'), k = G.$('#sheet [name=kind]');
    seg.querySelectorAll('button').forEach(b => b.onclick = () => { seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); k.value = b.dataset.v; });
  };
})(window.G);

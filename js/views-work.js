/* Garuda CRM — quotes, jobs, recurring schedules, visits (complete flow) and the schedule. */
(function (G) {
  'use strict';
  const { h, money, fmtDate, fmtTime, badge, r2 } = G;
  const V = G.views = G.views || {};
  // How a job is invoiced. It is set once, from the job's "Schedule & more…" menu (and when a
  // recurring job is created) — not on the edit form, where it is just noise.
  const isRec = j => !!(j.rule && j.rule.freq !== 'none');
  const billText = j => j.billing === 'none' ? 'Not billed' : j.billing === 'monthly' ? 'Invoice monthly'
    : j.billing === 'fixed' ? 'One price for the whole job' : isRec(j) ? 'Invoice after each visit' : 'Invoice when done';
  const billHint = (b, rec) => b === 'none' ? 'This job will not be billed.'
    : b === 'monthly' ? 'Price for ONE visit. On the 1st of each month, last month\'s completed visits go on one invoice.'
      : b === 'fixed' ? 'Full job price. Billed once when the job is done.'
        : rec ? 'Price for ONE visit. Every completed visit is billed.' : 'Billed once — it goes to To invoice when you complete it.';
  const billOptions = j => (isRec(j)
    ? [['per_visit', 'After each visit'], ['monthly', 'Monthly — one invoice a month']].concat(j.billing === 'fixed' ? [['fixed', 'Once for the whole job']] : [])
    : [[j.billing === 'fixed' ? 'fixed' : 'per_visit', 'When the job is done']]).concat([['none', 'Don\'t bill (free / warranty)']]);

  // ---------- shared rows ----------
  // opt.drag: show a drag handle and allow press-and-hold reordering (drive order for one day).
  // opt.numbers: show each stop's place in the drive order, the same number the map pin carries.
  // A visit's state, shown by the colour of the name: missed (date passed, not done) red · done and not
  // paid yet (invoiced or not) orange · done and paid green · to do dark. Done ones are crossed out.
  G.visitState = v => {
    if (v.status === 'scheduled') return v.date < G.today() ? 'missed' : 'todo';
    if (v.status !== 'done') return 'other';
    const j = G.get('jobs', v.jobId) || {}, inv = v.invoiceId && G.get('invoices', v.invoiceId);
    if (inv) return G.invStatus(inv) === 'paid' ? 'paid' : 'unpaid';
    return j.billing === 'none' ? 'done' : 'unpaid';
  };
  // To-do first (in drive order), finished ones below.
  G.doneLast = vs => vs.filter(v => v.status === 'scheduled').concat(vs.filter(v => v.status !== 'scheduled'));
  // Pre-replay build (owner, 1 Dec 2026): the circle never completes or sets back a visit — that happens only on the visit
  // page. On a scheduled visit it is a selection tick (always there, no select mode): ticking one or more raises an action
  // bar (count, Clear, Reschedule). A done or skipped visit's circle only shows its state (a tap on it opens the visit), and
  // crew, who reschedule nothing, see the state only.
  G.ticked = G.ticked || new Set();
  const circle = (v, num) => {
    const shown = num !== '' ? num : v.status === 'done' ? '✓' : v.status === 'skipped' ? '–' : '';
    if (v.status !== 'scheduled' || (G.crewMode && G.crewMode())) return `<span class="check ${v.status} ${num !== '' ? 'num' : ''}" aria-label="${v.status === 'scheduled' ? 'Scheduled' : v.status === 'done' ? 'Done' : 'Skipped'}">${shown}</span>`;
    const on = G.ticked.has(v.id);
    return `<button class="check ${v.status} sel-tick ${on ? 'on' : ''} ${num !== '' ? 'num' : ''}" data-act="visitTick" data-id="${v.id}" role="checkbox" aria-checked="${on}" aria-label="Select this visit">${on ? '✓' : shown}</button>`;
  };
  G.act('visitTick', d => { const v = G.get('visits', d.id); if (!v || v.status !== 'scheduled') return;
    if (G.ticked.has(v.id)) G.ticked.delete(v.id); else G.ticked.add(v.id); G.render(); });
  G.act('selClear', () => { G.ticked.clear(); G.render(); });
  G.act('selDay', d => { const todo = G.visitsOn(d.val).filter(v => v.status === 'scheduled');
    if (todo.length && todo.every(v => G.ticked.has(v.id))) todo.forEach(v => G.ticked.delete(v.id)); else todo.forEach(v => G.ticked.add(v.id));
    G.render(); });
  G.act('selReschedule', () => { const ids = [...G.ticked]; if (ids.length) G.actions.reschedule({ ids }); });
  // The action bar: shown while one or more scheduled visits are ticked (stale ticks — a visit done or gone — drop out).
  G.selBar = () => {
    [...G.ticked].forEach(id => { const v = G.get('visits', id); if (!v || v.status !== 'scheduled') G.ticked.delete(id); });
    let bar = document.getElementById('selBar');
    if (!G.ticked.size || (G.crewMode && G.crewMode())) { if (bar) bar.remove(); document.body.classList.remove('has-sel'); return; }
    if (!bar) { bar = document.createElement('div'); bar.id = 'selBar'; bar.className = 'sel-bar'; document.body.appendChild(bar); }
    bar.innerHTML = `<b>${G.ticked.size} selected</b><button class="btn alt sm" data-act="selClear">Clear</button><button class="btn sm" data-act="selReschedule">Reschedule</button>`;
    document.body.classList.add('has-sel');
  };
  G.visitRows = function (vs, opt = {}) {
    if (!vs.length) return G.empty(opt.empty || 'No visits.');
    return `<div class="list ${opt.drag ? 'drag-list' : ''}">${vs.map((v, n) => {
      const j = G.get('jobs', v.jobId) || {}, c = G.customer(j.customerId), addr = G.addressOf(j.propertyId, j.customerId);
      const st = G.visitState(v);
      // $ sign (owner, 24 Nov): none on Today and Route; on Schedule only done-but-not-paid (opt.money).
      const tag = (opt.money === 'unpaid' && st === 'unpaid' ? '<span class="pay-ic unpaid" title="Not paid yet" aria-label="Not paid yet">$</span>' : '')
        + (G.show('rowTags') && v.status !== 'scheduled' && v.status !== 'done' ? badge(v.status) : '');
      // Address first (street and city), then the job — both can be turned off in Settings → Display.
      const sub = (opt.cust ? [j.title || 'Visit'] : opt.job ? [v.notes || (v.moved && v.slot !== v.date ? 'Moved from ' + G.fmtShort(v.slot) : '')]
        : [opt.date ? fmtDate(v.date) : '', G.show('rowTime') ? fmtTime(v.time) : '', G.show('rowAddress') ? G.shortAddr(addr) : '', opt.title || !G.show('rowJob') ? '' : j.title]).filter(Boolean).join(' · ');
      // opt.cust: a row on the customer's own page — the date and the service, no name, no address (owner, 7 Dec).
      const head = opt.job || opt.cust ? [fmtDate(v.date), fmtTime(v.time)].filter(Boolean).join(' · ') : opt.title ? (j.title || c.name) : c.name;
      const changed = (v.items || (v.extras || []).length) ? ` <span class="small gold-t">${money(G.visitValue(v))}</span>` : '';
      const num = opt.nums ? opt.nums.get(v.id) || '' : (opt.from || 0) + n + 1;
      return `<div class="row visit-row st-${st} ${v.status === 'done' ? 'row-done' : ''} ${opt.swipe ? 'swipe-row' + (opt.swipe === 'right' ? ' swipe-right-only' : '') : ''}" data-act="openVisit" data-id="${v.id}" ${opt.drag ? `data-drag-id="${v.id}"` : ''} ${opt.swipe ? `data-swipe="1" data-nav="${h(G.mapUrl(addr, G.property(j.propertyId)))}"` : ''}>
        ${circle(v, opt.numbers && v.status !== 'skipped' ? num : '')}
        <div class="main"><b>${j.priority === 'high' ? '<span class="red-t">⚑</span> ' : ''}${h(head)}</b>${changed}${sub ? `<small>${h(sub)}</small>` : ''}</div>
        ${tag}${G.show('rowTags') && (v.photos || []).length ? '<span class="small">📷</span>' : ''}${G.show('rowTags') && v.signatureId ? '<span class="small">✍</span>' : ''}
        ${opt.add ? `<button class="btn alt sm" data-act="routeAdd" data-id="${v.id}">＋ Add</button>` : ''}
        ${opt.nav && addr ? `<a class="icon-link" href="${G.mapUrl(addr, G.property(j.propertyId))}" target="_blank" rel="noopener" data-link aria-label="Navigate">🧭</a>` : ''}
        ${opt.remove && v.status === 'scheduled' ? `<button class="rm-stop" data-act="routeRemove" data-id="${v.id}" aria-label="Remove from the route">Remove</button>` : ''}
        ${opt.drag && opt.handle !== false ? '<span class="drag-handle" aria-label="Drag to reorder">≡</span>' : ''}</div>`;
    }).join('')}</div>`;
  };
  // Save a new drive order for a day.
  // A stop's number on the Route (owner's rule, Sunday pack, 14 Dec): a stop moved by hand keeps the number it had until
  // Optimize or Reverse numbers the day again, so the person sees what they moved. Until a hand move a stop's number is its
  // place (a stop taken off: the rest move up); the first hand move keeps each stop's number on the visit for its day
  // (stopNo, stopDay); a stop added after that shows none; Optimize and Reverse let go of them (places again).
  const hasNo = v => !!v.stopNo && v.stopDay === v.date;
  G.stopNos = route => { const m = new Map(), kept = route.some(hasNo); route.forEach((v, i) => m.set(v.id, kept ? (hasNo(v) ? v.stopNo : '') : i + 1)); return m; };
  const numberDay = list => list.forEach(v => { delete v.stopNo; delete v.stopDay; });
  G.saveOrder = ids => {
    const vs = ids.map(id => G.get('visits', id)).filter(Boolean), day = vs.length && vs[0].date;
    if (day && vs.every(v => v.date === day)) { const route = routeParts(G.visitsOn(day)).route; if (!route.some(hasNo)) { const m = G.stopNos(route); route.forEach(v => { v.stopNo = m.get(v.id); v.stopDay = v.date; }); } }
    ids.forEach((id, i) => { const v = G.get('visits', id); if (v) G.setOrder(v, i); }); G.save(); G.render(); };
  G.wireDrag = root => root.querySelectorAll('.drag-list').forEach(l => G.enableDrag(l, G.saveOrder));
  G.jobRows = (list, opt = {}) => `<div class="list">${list.map(j => {
    const vs = G.jobVisits(j.id), done = vs.filter(v => v.status === 'done').length;
    const nx = G.jobNext(j), next = nx && nx.date && !nx.overdue ? nx : null;
    const nextT = next ? ' · next ' + h(fmtDate(next.date)) : nx ? ` · <span class="${nx.overdue ? 'red-t' : ''}">next ${h(G.nextText(nx))}</span>` : '';
    return `<a class="row" href="#/job/${j.id}"><div class="main"><b>${j.priority === 'high' ? '<span class="red-t">⚑</span> ' : ''}${opt.cust ? G.jobNo(j) + ' ' + h(j.title) : h(G.customer(j.customerId).name)}</b><small>${opt.cust ? '' : G.jobNo(j) + ' ' + h(j.title) + ' · '}${h(G.ruleText(j.rule))}${nextT} · ${done} done</small></div>
      <div class="right">${G.jobReadyToInvoice(j) ? '<span class="badge b-ready">to invoice</span><br>' : ''}${badge(j.rule && j.rule.paused && j.status === 'active' ? 'paused' : j.status)}</div></a>`;
  }).join('')}</div>`;
  G.quoteRows = (list, opt = {}) => `<div class="list">${list.map(q => `<a class="row" href="#/quote/${q.id}"><div class="main"><b>${G.docNo(q)}${opt.cust ? '' : ' · ' + h(G.customer(q.customerId).name)}</b><small>${h(q.title || '')} · ${h(fmtDate(q.created))}</small></div>
    <div class="right"><div class="amt">${money(G.calcDoc(q).total)}</div>${badge(G.quoteStatus(q))}</div></a>`).join('')}</div>`;
  G.docItems = function (doc, extraRows = '') {
    const t = G.calcDoc(doc), S = G.db().settings;
    return `<div class="card"><table class="items"><thead><tr><th>Item</th><th class="n qp">Qty</th><th class="n qp">Price</th><th class="n">Total</th></tr></thead><tbody>
      ${doc.items.map(i => `<tr class="${[i.optional && !i.accepted ? 'opt' : '', +i.price < 0 ? 'neg' : ''].join(' ').trim()}"><td class="d" data-meta="${h(i.qty)} × ${money(i.price)}">${i.optional ? `<span class="badge b-optional">${i.accepted ? 'added' : 'optional'}</span> ` : ''}${h(i.desc)}${i.date ? `<br><span class="small muted">${h(G.fmtShort(i.date))}${i.where ? ' · ' + h(i.where) : ''}</span>` : ''}${i.taxable === false ? ' <span class="small muted">(no tax)</span>' : ''}</td><td class="n qp">${h(i.qty)}</td><td class="n qp">${money(i.price)}</td><td class="n">${money(i.qty * i.price)}</td></tr>`).join('')}</tbody></table>
      <div class="totals">${G.showSubtotal(doc, t) ? `<div><span>Subtotal</span><span>${money(t.sub)}</span></div>` : ''}${(t.refund ? t.origDisc : t.disc) ? `<div><span>Discount${doc.discountPct ? ' ' + h(doc.discountPct) + '%' : ''}</span><span>−${money(t.refund ? t.origDisc : t.disc)}</span></div>` : ''}
      ${(tr => tr ? `<div><span>${h(tr[0])}</span><span>${money(tr[1])}</span></div>` : '')(G.taxRow(t))}${t.refund
        ? `<div><span>Total</span><span>${money(t.origTotal)}</span></div><div class="refund-line"><span>Refund (incl. ${h(G.taxName())})</span><span>−${money(t.refund)}</span></div><div class="grand"><span>Total after refund</span><span>${money(t.total)}</span></div>`
        : `<div class="grand"><span>Total</span><span>${money(t.total)}</span></div>`}${extraRows}</div></div>`;
  };

  // ---------- quotes ----------
  V.quotes = {
    title: 'Quotes', tab: 'more',
    render() {
      const f = G.state.filter.quote || 'open';
      const list = G.all('quotes').filter(q => { const s = G.quoteStatus(q); return f === 'all' || (f === 'open' ? ['draft', 'sent'].includes(s) : s === f); }).sort((a, b) => b.num - a.num);
      const val = list.reduce((s, q) => s + G.calcDoc(q).total, 0);
      const qn = k => { const all0 = G.all('quotes'); const m = k === 'all' ? all0.length : all0.filter(x => k === 'open' ? ['draft', 'sent'].includes(G.quoteStatus(x)) : G.quoteStatus(x) === k).length; return m; };
      const ql = (k, t) => [k, `${t} (${qn(k)})`];   // item 61 (7 Dec): every chip says how many it holds
      return G.chips('quote', [ql('open', 'Open'), ql('approved', 'Approved'), ql('converted', 'Converted'), ql('expired', 'Expired'), ql('declined', 'Declined'), ql('all', 'All')], f)
        + `<div class="muted small pad-l">${G.nOf(list.length, 'quote', 'quotes')} · ${money(val)}</div>`
        + (list.length ? G.quoteRows(list) : G.empty('No quotes here.'))
        + `<button class="btn block" data-act="newQuote">+ New quote</button>`;
    }
  };
  V.quote = {
    tab: 'more',
    render(id) {
      const q = G.get('quotes', id); if (!q) return G.notFound();
      G.setTitle('Quote' + (q.num ? ' #' + q.num : ''));   // items 46–47 (7 Dec): no number-placeholder in the title
      const c = G.customer(q.customerId), t = G.calcDoc(q), job = G.get('jobs', q.jobId), inv = G.get('invoices', q.invoiceId), st = G.quoteStatus(q);
      return `<div class="card">
        <div class="head-row"><div class="grow"><a href="#/customer/${c.id}"><b>${h(c.name)}</b></a><div class="small muted">${h(G.addressOf(q.propertyId, q.customerId))}</div></div>${badge(st)}</div>
        <div class="small mt"><b>${q.num ? 'Quote #' + q.num : q.numberPending ? 'Quote number: given at the next sync' : 'Draft quote (no number yet)'}</b></div>
        <h3 style="margin:10px 0 0">${h(q.title || 'Quote')}</h3><div class="big">${money(t.total)}</div>
        <div class="small muted">Created ${h(G.fmtDateY(q.created))}${q.validUntil ? ' · valid until ' + h(G.fmtDateY(q.validUntil)) : ''}</div>
        ${q.approvedCopy && q.status !== 'approved' ? `<p class="note mt">Changed on ${h(G.fmtDateY(q.approvedCopy.changedAt))} after the customer approved ${money(q.approvedCopy.total)}${q.approvedCopy.approvedAt ? ' on ' + h(G.fmtDateY(q.approvedCopy.approvedAt)) : ''}. Needs approval again.</p>` : ''}
        ${G.depositDue(q) ? `<div class="small mt">Deposit ${money(G.depositDue(q))} · ${G.depositPaid(q) >= G.depositDue(q) ? '<b class="gold-t">received ✓</b>' : G.depositPaid(q) ? 'received ' + money(G.depositPaid(q)) : '<b class="red-t">not received</b>'}</div>` : ''}
        ${q.items.some(i => i.optional) ? `<div class="small muted">${q.items.filter(i => i.optional && !i.accepted).length} optional item(s) not included in the total</div>` : ''}
        <div class="actions">
          ${q.status === 'draft' ? `<button class="btn" data-act="quoteStatus" data-id="${id}" data-val="sent">Mark sent</button>` : ''}
          ${G.depositDue(q) && G.depositPaid(q) < G.depositDue(q) && q.status !== 'declined' ? `<button class="btn alt" data-act="quoteDeposit" data-id="${id}">💵 Record deposit</button>` : ''}
          ${['draft', 'sent'].includes(q.status) ? `<button class="btn" data-act="approveQuote" data-id="${id}">Mark approved</button><button class="btn alt" data-act="quoteStatus" data-id="${id}" data-val="declined">Mark declined</button>` : ''}
          ${q.status === 'approved' ? `<button class="btn gold" data-act="quoteToJob" data-id="${id}">Create job →</button><button class="btn alt" data-act="quoteToInvoice" data-id="${id}">Create invoice</button>` : ''}
          ${job ? `<a class="btn alt" href="#/job/${job.id}">Open job ${G.jobNo(job)}</a>` : ''}${inv ? `<a class="btn alt" href="#/invoice/${inv.id}">Open invoice ${G.docNo(inv)}</a>` : ''}
        </div>
        <div class="actions"><button class="btn alt" data-act="quotePdf" data-id="${id}">📄 PDF / share</button><button class="btn alt" data-act="editQuote" data-id="${id}">Edit</button><button class="btn alt" data-act="dupQuote" data-id="${id}">Create similar</button><button class="btn red" data-act="delQuote" data-id="${id}">Delete</button></div></div>
        ${G.docItems(q)}
        ${q.notes ? `<div class="note">${h(q.notes)}</div>` : ''}`;
    }
  };
  // Choosing the customer on a new quote or job fills in that customer's discount % (a starting value).
  const custPct = s => {
    const cs = s.querySelector('[name=customerId]'), pc = s.querySelector('#liPct'); if (!cs || !pc) return;
    cs.addEventListener('change', () => { const c = G.get('customers', cs.value); if (!c) return; pc.value = c.discountPct || ''; pc.dispatchEvent(new Event('input', { bubbles: true })); });
  };
  G.quoteForm = function (q, preset) {
    const isNew = !q, S = G.db().settings;
    q = q || Object.assign({ items: [], discount: 0, validUntil: G.addDays(G.today(), +S.quoteValidDays || 30) }, preset);
    if (isNew && q.customerId && q.discountPct == null) q.discountPct = +(G.customer(q.customerId).discountPct) || 0;
    const s = G.openSheet(`<h2>${isNew ? 'New quote' : 'Edit quote ' + G.docNo(q)}</h2><form>${!isNew && q.status === 'approved' ? '<p class="note">The customer approved this quote. If you change the lines, prices, discount or deposit, it goes back to “needs approval” and the approved version is kept on the quote.</p>' : ''}
      ${G.customerField(q.customerId)}
      ${G.sel('Property', 'propertyId', q.propertyId || (G.propsOf(q.customerId)[0] || {}).id || '', G.propertyOpts(q.customerId))}
      ${G.fld('Title', 'title', q.title, 'text', 'placeholder="e.g. Weekly service 2027"')}
      ${(G._editDiscMode = q.id ? (q.discMode || '') : 'ntFirst', G._editTaxRate = q.id && q.taxRate != null ? q.taxRate : undefined, '')}${G.itemsEditor(q.items, q.discount, q.discountPct, { optional: true })}
      <p class="small muted">Tick “Optional” for add-ons the customer can choose. They aren't in the total until accepted.</p>
      <div class="grid2">${G.sel('Deposit', 'depType', (q.deposit || {}).type || 'none', [['none', 'No deposit'], ['pct', 'Percent %'], ['amt', 'Amount $']])}${G.fld('Deposit value', 'depValue', (q.deposit || {}).value || '', 'number', 'step="0.01" min="0" inputmode="decimal"')}</div>
      ${G.fld('Valid until', 'validUntil', q.validUntil, 'date')}
      ${G.area('Message to customer (shown on the quote)', 'notes', q.notes)}
      ${G.formEnd('Save quote')}</form>`, (fd, form) => {
      if (!fd.get('customerId')) { G.warn('Choose a customer'); return false; }
      const items = G.readItems(form); if (!items.length) { G.warn('Add at least one item'); return false; }
      if (!G.priceCheck(form, items)) return false;
      if (G.itemsProblem(items)) { G.warn(G.itemsProblem(items)); return false; }
      const dep = fd.get('depType') !== 'none' && +fd.get('depValue') ? { type: fd.get('depType'), value: +fd.get('depValue') } : null;
      // N9: an approved quote whose terms change goes back to "needs approval"; the approved version is kept.
      // What the customer agreed to, and nothing else (replay Day 1, owner's go of 10 Dec): each line's description, quantity,
      // price, tax tick, optional and accepted; the discount; the deposit. A save that changes none of it keeps the approval.
      const terms = x => JSON.stringify([(x.items || []).map(i => [String(i.desc || '').trim(), +i.qty || 0, i.price === '' ? '' : +i.price || 0, i.taxable !== false, !!i.optional, !!(i.optional && i.accepted)]),
        +x.discount || 0, +x.discountPct || 0, x.deposit ? [x.deposit.type, +x.deposit.value || 0] : null]);
      const was = !isNew && q.status === 'approved' ? { terms: terms(q), copy: { items: JSON.parse(JSON.stringify(q.items)), discount: q.discount, discountPct: q.discountPct, deposit: q.deposit, total: G.calcDoc(q).total, approvedAt: q.approvedAt || '' } } : null;
      Object.assign(q, { customerId: fd.get('customerId'), propertyId: fd.get('propertyId'), title: fd.get('title').trim(), items, discount: +fd.get('discount') || 0, discountPct: +fd.get('discountPct') || 0, validUntil: fd.get('validUntil'), notes: fd.get('notes').trim(), deposit: dep });
      if (was && terms(q) !== was.terms) { q.approvedCopy = Object.assign(was.copy, { changedAt: G.today(), by: G.userId() }); q.status = q.sentAt ? 'sent' : 'draft'; }
      if (isNew) { q.created = G.today(); q.status = 'draft'; q.jobId = ''; G.add('quotes', q); if (q.leadId && G.leadQuoteSaved) G.leadQuoteSaved(q); }   // leads: a quote made from a lead
      G.save(); G.toast('Quote saved'); G.go('#/quote/' + q.id);
    });
    G.wireItems(s); G.wireCustomerField(s); G.wireCustomerProperty(s.querySelector('form'));
    if (isNew) custPct(s);
  };
  G.act('newQuote', d => G.needCustomer() && G.quoteForm(null, { customerId: d.cid || '' }));
  G.act('editQuote', d => G.quoteForm(G.get('quotes', d.id)));
  // A quote gets its number when it first leaves the phone (build 3).
  // An expired quote (its "valid until" passed) is never sent or approved by accident (E2, owner 15 Dec): it asks first —
  // Extend (a new "valid until", the business's usual length from today) or Go ahead as it is. Never blocks.
  G.expiredAsk = q => new Promise(res => {
    if (!q || G.quoteStatus(q) !== 'expired') { res(true); return; }
    const S = G.db().settings, ext = G.addDays(G.today(), +S.quoteValidDays || 30); let out = false;
    G.openSheet(`<h2>This quote expired on ${h(G.fmtDateY(q.validUntil))}</h2><p class="small">Its prices were promised until then. Extend it to ${h(G.fmtDateY(ext))}, or go ahead as it is.</p>
      <div class="actions"><button class="btn alt" data-act="close">Cancel</button><button class="btn alt" id="qxGo">Go ahead as it is</button><button class="btn" id="qxExt">Extend to ${h(G.fmtShort(ext))}</button></div>`);
    G.$('#qxGo').onclick = () => { out = true; G.closeSheet(); };
    G.$('#qxExt').onclick = () => { q.validUntil = ext; G.save(); out = true; G.closeSheet(); };
    G.sheetGone(() => res(out));
  });
  G.act('quoteStatus', async d => { const q = G.get('quotes', d.id); if ((d.val === 'sent' || d.val === 'approved') && !(await G.expiredAsk(q))) return; q.status = d.val; if (d.val !== 'draft') G.issueNumber(q, 'quotes'); if (d.val === 'sent') q.sentAt = G.today();
    if (q.leadId && d.val === 'sent' && G.leadQuoteSent) G.leadQuoteSent(q); if (q.leadId && d.val === 'declined' && G.leadQuoteDeclined) G.leadQuoteDeclined(q);   // leads: the lead follows its quote
    G.save(); G.render(); });
  G.act('quotePdf', async d => { const q = G.get('quotes', d.id); if (!q.num) { G.issueNumber(q, 'quotes'); G.save(); }
    if (!q.num && G.syncOn && G.syncOn()) await G.syncNow().catch(() => {});   // with sync, the number comes from the server
    if (!q.num) { G.warn('No signal: this quote gets its number from the server on the next sync. Share it then.'); G.render(); return; }
    G.onPdfShare(kind => { if (kind === 'share' && q.status === 'draft') { q.status = 'sent'; q.sentAt = G.today(); if (q.leadId && G.leadQuoteSent) G.leadQuoteSent(q); G.save(); G.render(); } }); G.pdfQuote(q); });
  G.act('dupQuote', d => { const q = G.get('quotes', d.id); G.quoteForm(null, { customerId: q.customerId, propertyId: q.propertyId, title: q.title, items: q.items.map(i => Object.assign({}, i)), discount: q.discount, discountPct: q.discountPct, notes: q.notes }); });
  G.act('delQuote', d => { const q = G.get('quotes', d.id); G.undoable('Quote deleted', () => { G.remove('quotes', x => x.id === d.id); location.hash = '#/quotes'; }, { ask: 'Delete this quote?', yes: 'Delete', trash: { kind: 'Quote', label: `${G.docRef(q, 'Quote')} · ${G.customer(q.customerId).name}`, amount: G.calcDoc(q).total } }); });
  // Items that carry over from a quote: everything except optional add-ons the customer didn't accept.
  const acceptedItems = q => q.items.filter(i => !i.optional || i.accepted).map(i => { const x = Object.assign({}, i); delete x.optional; delete x.accepted; return x; });
  G.act('quoteToJob', d => {
    const q = G.get('quotes', d.id);
    G.jobForm(null, { customerId: q.customerId, propertyId: q.propertyId, title: q.title, items: acceptedItems(q), discount: +q.discount || 0, discountPct: +q.discountPct || 0, notes: q.notes, quoteId: q.id });
  });
  G.act('quoteToInvoice', d => {
    const q = G.get('quotes', d.id);
    G.invoiceForm(null, { customerId: q.customerId, items: acceptedItems(q), discount: q.discount, discountPct: q.discountPct, notes: q.notes, quoteId: q.id });
  });
  // Approve: if the quote has optional add-ons, ask which ones the customer accepted.
  G.act('approveQuote', async d => {
    if (!(await G.expiredAsk(G.get('quotes', d.id)))) return;
    const q = G.get('quotes', d.id), opts = q.items.map((it, n) => [it, n]).filter(([it]) => it.optional);
    if (!opts.length) { q.status = 'approved'; G.issueNumber(q, 'quotes'); q.approvedAt = G.today(); q.approvedBy = G.userId(); G.save(); G.render(); if (q.leadId && G.leadQuoteApproved) G.leadQuoteApproved(q); return; }
    G.openSheet(`<h2>Which optional items did the customer accept?</h2><form>
      ${opts.map(([it, n]) => `<label class="checkline"><input type="checkbox" name="acc" value="${n}" ${it.accepted ? 'checked' : ''}> ${h(it.desc)} · ${money(it.qty * it.price)}</label>`).join('')}
      ${G.formEnd('Mark approved')}</form>`, fd => {
      const acc = fd.getAll('acc').map(Number);
      opts.forEach(([it, n]) => { it.accepted = acc.includes(n); });
      q.status = 'approved'; G.issueNumber(q, 'quotes'); q.approvedAt = G.today(); q.approvedBy = G.userId(); G.save(); G.render(); G.toast(`Approved · total ${money(G.calcDoc(q).total)}`);
      if (q.leadId && G.leadQuoteApproved) G.leadQuoteApproved(q);
    });
  });
  // Deposit: saved as a customer credit linked to the quote; it is used automatically on the invoice.
  G.act('quoteDeposit', d => {
    const q = G.get('quotes', d.id), due = r2(G.depositDue(q) - G.depositPaid(q));
    G.openSheet(`<h2>Record deposit — quote ${G.docNo(q)}</h2><form>
      ${G.fld('Amount *', 'amount', due.toFixed(2), 'number', 'step="0.01" min="0.01" required inputmode="decimal"')}
      ${G.methodChips('e-Transfer')}${G.fld('Date', 'date', G.today(), 'date')}${G.fld('Reference', 'ref', '')}
      <p class="small muted">Kept as credit for ${h(G.customer(q.customerId).name)} and taken off their invoice automatically.</p>
      ${G.formEnd('Save deposit')}</form>`, (fd, form) => {
      if (!G.futurePayOk(form, fd.get('date'))) return false;
      G.issueNumber(q, 'quotes');   // the customer has the quote: it is issued
      G.add('payments', { customerId: q.customerId, invoiceId: '', quoteId: q.id, date: fd.get('date') || G.today(), amount: r2(fd.get('amount')), method: fd.get('method'), ref: fd.get('ref').trim(), note: `Deposit for ${G.docRef(q, 'quote')}` });
      G.save(); G.render(); G.toast('Deposit recorded ✓');
    });
  });

  // ---------- recurrence editor ----------
  G.ruleEditor = function (r) {
    r = r || { freq: 'none', every: 1, days: [], start: G.today(), end: '', time: '' };
    const days = r.days && r.days.length ? r.days : [G.dow(r.start || G.today())];
    return `<div class="rule-box">
      <div class="seg many" id="freqSeg">${[['none', 'One-time'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['daily', 'Daily']].map(([k, t]) => `<button type="button" data-freq="${k}" class="${r.freq === k ? 'on' : ''}">${t}</button>`).join('')}</div>
      <input type="hidden" name="freq" value="${h(r.freq)}">
      <div class="grid2">${G.fld('Start date', 'start', r.start, 'date', 'required')}${G.timeFld('Time (optional)', 'time', r.time)}</div>
      <div class="rec-only">
        <label class="fld"><span>Repeat every</span><div class="every-row"><input name="every" type="number" min="1" max="52" value="${h(r.every || 1)}"> <span id="everyUnit">week(s)</span></div></label>
        <div class="fld wk-only"><span>On</span><div class="daypick">${G.WEEKDAYS.map((w, i) => `<label><input type="checkbox" name="days" value="${i}" ${days.includes(i) ? 'checked' : ''}><span>${w.slice(0, 2)}</span></label>`).join('')}</div><p class="small day-note" id="dayNote" hidden>At least one day. Tick another day first, then untick this one.</p></div>
        ${G.sel('Ends', 'endMode', r.end ? 'date' : 'never', [['never', 'Never (keeps scheduling 90 days ahead)'], ['date', 'On a date']])}
        <div class="end-only">${G.fld('Last day', 'end', r.end || G.defaultEnd(r.start || G.today()), 'date')}</div>
        <p class="small rule-says" id="ruleSays"></p>
      </div></div>`;
  };
  G.wireRule = function (root) {
    const seg = root.querySelector('#freqSeg'); if (!seg) return;
    const f = root.querySelector('[name=freq]'), mode = root.querySelector('[name=endMode]'), start = root.querySelector('[name=start]');
    const sync = () => {
      seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.freq === f.value));
      root.querySelector('.rec-only').hidden = f.value === 'none';
      const billBox = root.querySelector('.bill-only'); if (billBox) billBox.hidden = f.value === 'none';
      root.querySelector('.wk-only').hidden = f.value !== 'weekly';
      root.querySelector('.end-only').hidden = mode.value !== 'date';
      root.querySelector('#everyUnit').textContent = f.value === 'daily' ? 'day(s)' : f.value === 'monthly' ? 'month(s)' : 'week(s)';
    };
    seg.querySelectorAll('button').forEach(b => b.onclick = () => { if (f.value !== b.dataset.freq) root.querySelector('[name=every]').value = 1; f.value = b.dataset.freq; sync(); });
    mode.onchange = sync;
    // Picking a start date selects that weekday if only one day is chosen.
    start.addEventListener('change', () => {
      const boxes = [...root.querySelectorAll('[name=days]')];
      if (boxes.filter(b => b.checked).length <= 1) boxes.forEach(b => { b.checked = +b.value === G.dow(start.value); });
    });
    // Several days together (Mon + Thu); the last day ticked cannot be unticked — the job always says which days it runs on
    // (replay Day 18, owner 15 Dec: unticking the only day looked dead, and Save quietly went back to the start's day).
    const boxes = [...root.querySelectorAll('[name=days]')], note = root.querySelector('#dayNote'); let noteT = null;
    boxes.forEach(b => b.addEventListener('change', () => {
      if (!b.checked && !boxes.some(x => x.checked)) { b.checked = true; if (note) { note.hidden = false; clearTimeout(noteT); noteT = setTimeout(() => { note.hidden = true; }, 4000); } }
      says(); }));
    // What the job will do, in words, always on screen: "Every Mon and Thu · first visit Thu, Dec 17"
    const says = () => { const el = root.querySelector('#ruleSays'); if (!el) return;
      const fv = f.value; if (fv === 'none' || !start.value) { el.textContent = ''; return; }
      const n = Math.max(1, +root.querySelector('[name=every]').value || 1), ds = boxes.filter(x => x.checked).map(x => +x.value).sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
      const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
      const rule = { freq: fv, every: n, days: fv === 'weekly' ? ds : [], start: start.value, end: mode.value === 'date' ? (root.querySelector('[name=end]') || {}).value || '' : '' };
      const first = G.slotsBetween(rule, G.addDays(start.value, -1), G.addDays(start.value, 7 * n + 40))[0];
      const what = fv === 'weekly' ? `${n === 1 ? 'Every' : `Every ${n} weeks on`} ${list(ds.map(d => G.WEEKDAYS[d]))}` : G.ruleText(rule).replace(/ until .*/, '');
      el.textContent = what + (first ? ` · first visit ${G.dayLabel(first).replace(/^Today · /, 'today, ')}` : ''); };
    root.querySelectorAll('[name=every], [name=start], [name=end], [name=endMode]').forEach(x => { x.addEventListener('input', says); x.addEventListener('change', says); });
    seg.querySelectorAll('button').forEach(b => b.addEventListener('click', says));
    sync(); says();
  };
  // Item 16 (7 Dec): the default last day is Nov 30 of the start's year, or of the next year once that is past.
  G.defaultEnd = start => { const y = String(start || G.today()).slice(0, 4), e = y + '-11-30'; return e >= (start || G.today()) ? e : (+y + 1) + '-11-30'; };
  G.ruleProblem = rule => rule.freq !== 'none' && rule.end && rule.end < rule.start ? 'The last day is before the start date — pick a later last day.' : '';
  G.readRule = function (fd) {
    const freq = fd.get('freq');
    const days = fd.getAll('days').map(Number);
    return { freq, every: Math.max(1, +fd.get('every') || 1), days: freq === 'weekly' ? (days.length ? days : [G.dow(fd.get('start'))]) : [], start: fd.get('start'), end: freq !== 'none' && fd.get('endMode') === 'date' ? fd.get('end') : '', time: fd.get('time') || '' };
  };

  // ---------- jobs ----------
  V.jobs = {
    title: 'Jobs', tab: 'more',
    render() {
      const f = G.state.filter.job || 'active', q = (G.state.q.job || '').toLowerCase();
      let list = G.all('jobs').filter(j => f === 'all' || (f === 'ready' ? G.jobReadyToInvoice(j) : f === 'recurring' ? j.status === 'active' && j.rule && j.rule.freq !== 'none' : f === 'paused' ? j.rule && j.rule.paused : j.status === f));
      if (q) list = list.filter(j => (j.title + ' ' + G.customer(j.customerId).name + ' #' + j.num).toLowerCase().includes(q));
      list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0) || b.num - a.num);
      return `<input class="search" data-search="job" placeholder="Search jobs…" value="${h(G.state.q.job || '')}">`
        + G.chips('job', [['active', 'Active'], ['recurring', 'Recurring'], ['ready', 'To invoice'], ['paused', 'Paused'], ['completed', 'Completed'], ['cancelled', 'Cancelled'], ['all', 'All']], f)
        + (list.length ? G.jobRows(list) : G.empty('No jobs here.'))
        + `<button class="btn block" data-act="newJob">+ New job</button>`;
    }
  };
  V.job = {
    tab: 'more',
    render(id) {
      const j = G.get('jobs', id); if (!j) return G.notFound();
      G.setTitle(`Job ${G.jobNo(j)}`);
      const c = G.customer(j.customerId), prop = G.property(j.propertyId), addr = G.addressOf(j.propertyId, j.customerId), t = G.calcDoc(j);
      const vs = G.jobVisits(id), done = vs.filter(v => v.status === 'done'), upcoming = vs.filter(v => v.status === 'scheduled');
      const invs = G.jobInvoices(id), exp = G.all('expenses').filter(e => e.jobId === id);
      const jp = G.jobProfit(id), revenue = jp.rev, mins = jp.mins, labour = jp.lab, cost = r2(jp.exp + jp.lab);
      const ts = G.all('timesheets').filter(t => t.jobId === id).sort((a, b) => b.date.localeCompare(a.date));
      const vt = G.state.tab.visits || 'upcoming';
      const shown = vt === 'upcoming' ? upcoming : vt === 'done' ? vs.filter(v => v.status !== 'scheduled').reverse() : vs;
      const photos = vs.flatMap(v => (v.photos || []).map(p => Object.assign({ date: v.date }, p))).reverse();
      const ready = G.jobReadyToInvoice(j), recurring = j.rule && j.rule.freq !== 'none';
      const instr = [c.jobInstructions, prop && prop.jobInstructions, j.notes].filter(Boolean);
      return `<div class="card">
        <div class="head-row"><div class="grow"><a href="#/customer/${c.id}"><b>${h(c.name)}</b></a><div class="small muted">${h(addr)}</div></div>${badge(j.rule && j.rule.paused && j.status === 'active' ? 'paused' : j.status)}</div>
        <h3 style="margin:10px 0 2px">${j.priority === 'high' ? '<span class="red-t">⚑</span> ' : ''}${h(j.title)}</h3>
        <div class="small muted">🔁 ${h([G.ruleText(j.rule), fmtTime(j.rule && j.rule.time)].filter(Boolean).join(' · '))}</div>
        <div class="small muted">💵 ${h(billText(j))} · ${money(t.total)}${['per_visit', 'monthly'].includes(j.billing) ? ' per visit' : ''}</div>
        ${G.contactBar(c, addr, prop, { smsBody: G.onMyWayText(c, addr), smsIcon: '🚗', smsLabel: 'On my way', fourth: `<a class="ct" href="#/customer/${c.id}"><span>👤</span>Customer</a>` })}
        ${ready ? `<button class="btn gold block" data-act="invoiceCustomer" data-cid="${c.id}">🧾 Create invoice · ${money(G.calcDoc(G.buildInvoiceFromJobs(c.id, [j])).total)}</button>` : ''}
        <div class="actions">${j.status === 'active' ? `<button class="btn alt" data-act="jobStatus" data-id="${id}" data-val="completed">✓ Complete job</button>` : `<button class="btn alt" data-act="jobStatus" data-id="${id}" data-val="active">Reopen</button>`}
          <button class="btn alt" data-act="jobMenu" data-id="${id}">Schedule & more…</button></div></div>
      <div class="stats">
        <div class="stat"><b>${done.length}</b><span>Visits done${upcoming.length ? ' · ' + upcoming.length + ' upcoming' : ''}</span></div>
        <div class="stat"><b>${money(revenue)}</b><span>Invoiced (before tax)</span></div>
        <div class="stat"><b>${money(cost)}</b><span>Costs: expenses${labour ? ' + labour' : ''}</span></div>
        <div class="stat ${jp.profit < 0 ? 'warn' : ''}"><b>${money(jp.profit)}</b><span>Profit${jp.margin != null ? ' · ' + jp.margin + '% margin' : ''}</span></div></div>
      ${G.customFieldsView('job', j)}
      ${G.crewSection ? G.crewSection('jobs', j) : ''}
      ${instr.length ? `<div class="section-h"><h2>Instructions</h2></div><div class="note">${instr.map(h).join('\n\n')}</div>` : ''}
      ${(j.checklist || []).length ? `<div class="section-h"><h2>Checklist each visit</h2></div><div class="note">${j.checklist.map(x => '☐ ' + h(x)).join('<br>')}</div>` : ''}
      <div class="section-h"><h2>Visits</h2><a href="#" data-act="addVisit" data-id="${id}">+ One-off visit</a></div>
      <div class="tabs small-tabs">${[['upcoming', `Upcoming ${upcoming.length}`], ['done', `History ${vs.length - upcoming.length}`], ['all', 'All']].map(([k, tt]) => `<button class="${k === vt ? 'on' : ''}" data-act="tab" data-key="visits" data-val="${k}">${tt}</button>`).join('')}</div>
      ${G.visitRows(shown.slice(0, vt === 'upcoming' ? 8 : 60), { job: true, empty: vt === 'upcoming' ? (recurring && j.rule.paused ? 'Paused. <a href="#" data-act="resumeJob" data-id="' + id + '">Resume</a>' : 'No upcoming visits.') : 'None.' })}
      ${vt === 'upcoming' && shown.length > 8 ? `<p class="center"><a href="#" data-act="tab" data-key="visits" data-val="all">Show all ${shown.length} upcoming</a></p>` : ''}
      ${photos.length ? `<div class="section-h"><h2>Photos</h2></div><div class="photos card">${photos.slice(0, 24).map(p => `<figure><img data-photo="${p.id}" data-act="viewPhoto" data-id="${p.id}" alt=""><figcaption>${h(p.tag !== 'general' ? p.tag : '')} ${h(G.fmtShort(p.date))}</figcaption></figure>`).join('')}</div>` : ''}
      <div class="section-h"><h2>Services</h2></div>${G.docItems(j)}
      <div class="section-h"><h2>Invoices</h2></div>${invs.length ? G.invoiceRows(invs) : G.empty('Not invoiced yet.')}
      <div class="section-h"><h2>Time · ${G.fmtHours(mins)}${labour ? ' · ' + money(labour) : ''}</h2><a href="#" data-act="addTime" data-job="${id}">+ Time</a></div>
      ${ts.length ? `<div class="list">${ts.slice(0, 20).map(t => `<div class="row${t.edited ? ' edited' : ''}" data-act="editTime" data-id="${t.id}"><div class="avatar sm">⏱</div><div class="main"><b>${h(G.fmtHours(t.minutes))}${G.timeSpan(t) ? ' · ' + h(G.timeSpan(t)) : ''}</b><small>${h(G.fmtDateY(t.date))}${t.note ? ' · ' + h(t.note) : ''}${t.edited ? ' · <span class="edited-chip">' + h(G.timeEditedNote(t)) + '</span>' : ''}</small></div></div>`).join('')}</div>` : G.empty('No time logged. Start the timer when you complete a visit.')}
      <div class="section-h"><h2>Costs & expenses</h2><a href="#" data-act="newExpense" data-job="${id}">+ Add</a></div>${exp.length ? G.expenseRows(exp) : G.empty('No expenses linked.')}
      ${j.quoteId && G.get('quotes', j.quoteId) ? `<p class="small muted center">Created from <a href="#/quote/${j.quoteId}">quote #${G.get('quotes', j.quoteId).num}</a></p>` : ''}`;
    }
  };

  const cutLine = pid => {
    const p = G.property(pid); if (!p || !(+p.pricePerCut)) return null;
    const svc = G.all('services').find(x => /cut|mow|grass/i.test(x.name || ''));
    return { desc: svc ? svc.name : 'Grass cutting', qty: 1, price: +p.pricePerCut, taxable: svc ? svc.taxable !== false : true, serviceId: svc ? svc.id : '' };
  };
  G.jobForm = function (j, preset) {
    const isNew = !j;
    j = j || Object.assign({ items: [], discount: 0, billing: 'per_visit', checklist: [], priority: 'normal' }, preset);
    if (isNew && j.customerId && j.discountPct == null) j.discountPct = +(G.customer(j.customerId).discountPct) || 0;
    // N2: a property with a price per cut fills the first line of a new job (still editable).
    if (isNew && !(j.items || []).length) { const ln = cutLine(j.propertyId || (G.propsOf(j.customerId)[0] || {}).id); if (ln) j.items = [ln]; }
    const rule = { freq: 'none', every: 1, days: [], start: (preset && preset.start) || G.today(), end: '', time: '' };
    const s = G.openSheet(`<h2>${isNew ? 'New job' : 'Edit job #' + j.num}</h2><form>
      ${G.customerField(j.customerId)}
      ${G.sel('Property', 'propertyId', j.propertyId || (G.propsOf(j.customerId)[0] || {}).id || '', G.propertyOpts(j.customerId))}
      ${G.fld('Job title', 'title', j.title, 'text', 'placeholder="e.g. Weekly mowing"')}
      ${isNew ? `<div class="section-h"><h2>Schedule</h2></div>${G.ruleEditor(rule)}
        <div class="fld bill-only"><span>Invoice</span><div class="seg" id="billSeg">${[['per_visit', 'After each visit'], ['monthly', 'Monthly']].map(([k, tt]) => `<button type="button" data-bill="${k}" class="${j.billing === k ? 'on' : ''}">${tt}</button>`).join('')}</div></div>`
      : `<p class="small muted">Schedule: ${h(G.ruleText(j.rule))} · ${h(billText(j))} — change them from <b>Schedule & more…</b> on the job.</p>`}
      <input type="hidden" name="billing" value="${h(j.billing)}">
      <div class="section-h"><h2>Price</h2></div>
      ${(G._editDiscMode = j.id ? (j.discMode || '') : 'ntFirst', G._editTaxRate = j.id && j.taxRate != null ? j.taxRate : undefined, '')}${G.itemsEditor(j.items, j.discount, j.discountPct)}
      <p class="small muted" id="billHint"></p>
      <div class="grid2">${G.sel('Priority', 'priority', j.priority || 'normal', [['normal', 'Normal'], ['high', '⚑ High']])}<div></div></div>
      ${G.area('Checklist for each visit (one per line)', 'checklist', (j.checklist || []).join('\n'), 'placeholder="Mow front\nTrim edges\nBlow driveway"')}
      ${G.area('Job instructions (gate code, where to park…)', 'notes', j.notes)}${G.crewSees()}
      ${G.customFieldsHtml('job', j)}
      ${G.formEnd(isNew ? 'Save & schedule' : 'Save job')}</form>`, (fd, form) => {
      if (!fd.get('customerId')) { G.warn('Choose a customer'); return false; }
      const items = G.readItems(form); if (!items.length && fd.get('billing') !== 'none') { G.warn('Add at least one service'); return false; }
      if (!G.priceCheck(form, items)) return false;
      if (G.itemsProblem(items)) { G.warn(G.itemsProblem(items)); return false; }
      if (isNew && fd.get('freq') === 'weekly' && !fd.getAll('days').length) { G.warn('Pick at least one weekday'); return false; }
      if (isNew && G.ruleProblem(G.readRule(fd))) { G.warn(G.ruleProblem(G.readRule(fd))); return false; }
      // A new job whose (first) visit lands on a day its customer already has a visit (replay Day 22, owner 16 Dec): asked in
      // the form, before anything is saved. A one-off: Add to that visit (its lines become extra charges there, no new job),
      // Create a separate visit, or Cancel (back to the form). A repeating job: Create or Cancel. No clash: saved as before.
      if (isNew && form._sameDay !== 'ok') {
        const rule = G.readRule(fd), cid = fd.get('customerId'), oneOff = rule.freq === 'none';
        const first = oneOff ? rule.start : (G.slotsBetween(rule, G.addDays(rule.start, -1), G.addDays(rule.start, 400))[0] || '');
        const jobOf = v => G.get('jobs', v.jobId) || {};
        const there = !first ? [] : G.all('visits').filter(v => v.date === first && v.status !== 'skipped' && jobOf(v).customerId === cid && jobOf(v).status !== 'cancelled')
          .sort((a, b) => (a.time || '').localeCompare(b.time || ''));
        if (there.length) {
          const v0 = there[0], can = oneOff && !j.quoteId && !j.leadId && v0.status === 'scheduled' && !v0.invoiceId && !(+fd.get('discount') || +fd.get('discountPct'));
          G.sameDayAsk(form, v0, first, can); return false;
        }
      }
      Object.assign(j, {
        customerId: fd.get('customerId'), propertyId: fd.get('propertyId'), billing: fd.get('billing'), items, discount: +fd.get('discount') || 0, discountPct: +fd.get('discountPct') || 0,
        title: fd.get('title').trim() || (items[0] || {}).desc || 'Job', notes: fd.get('notes').trim(), priority: fd.get('priority'),
        checklist: fd.get('checklist').split('\n').map(x => x.trim()).filter(Boolean)
      });
      G.readCustomFields('job', j, fd);
      if (isNew) {
        Object.assign(j, { created: G.today(), status: 'active', rule: G.readRule(fd) }); G.issueNumber(j, 'jobs');
        G.add('jobs', j); G.reactivate(j.customerId);
        const n = G.startJobSchedule(j);
        const q = G.get('quotes', j.quoteId); if (q) { q.status = 'converted'; q.jobId = j.id; }
        if (j.leadId && G.leadJobSaved) G.leadJobSaved(j);   // leads: the job set up for a won lead
        G.toast(j.rule.freq === 'none' ? `Job scheduled for ${G.fmtShort(j.rule.start)}` : `Recurring job saved · ${G.nOf(n, 'visit', 'visits')} scheduled for the next 90 days`);
      } else G.toast('Job saved');
      delete j.start;
      G.save(); G.go('#/job/' + j.id);
    });
    G.wireItems(s); G.wireCustomerField(s); G.wireCustomerProperty(s.querySelector('form')); G.wireRule(s);
    if (isNew && !(preset && preset.quoteId)) custPct(s);
    if (isNew) {   // picking another property / customer refills the line while it is still the filled-in one
      let auto = (j.items || [])[0] ? Object.assign({}, j.items[0]) : null;
      const refill = () => setTimeout(() => {
        const ln = cutLine((s.querySelector('[name=propertyId]') || {}).value), rows = s.querySelectorAll('.li-row');
        if (!ln || rows.length > 1) return;
        const r = rows[0], d = r && r.querySelector('[data-k=desc]'), p = r && r.querySelector('[data-k=price]');
        if (!r || !(d.value === '' && p.value === '' || (auto && d.value === auto.desc && +p.value === +auto.price))) return;
        d.value = ln.desc; p.value = ln.price; r.dataset.sid = ln.serviceId || ''; auto = ln; p.dispatchEvent(new Event('input', { bubbles: true }));
      }, 0);
      ['propertyId', 'customerId'].forEach(n => { const el = s.querySelector(`[name=${n}]`); if (el) el.addEventListener('change', refill); });
    }
    const bill = s.querySelector('[name=billing]'), hint = s.querySelector('#billHint'), seg = s.querySelector('#billSeg');
    const freq = s.querySelector('[name=freq]');
    const syncBill = () => { hint.textContent = billHint(bill.value, freq ? freq.value !== 'none' : isRec(j)); };
    if (seg) {
      seg.querySelectorAll('button').forEach(b => b.onclick = () => { bill.value = b.dataset.bill; seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); syncBill(); });
      // A one-time job is always billed when it is done.
      s.querySelector('#freqSeg').addEventListener('click', () => {
        if (freq.value === 'none' && bill.value === 'monthly') { bill.value = 'per_visit'; seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x.dataset.bill === 'per_visit')); }
        syncBill();
      });
    }
    syncBill();
  };
  G.act('newJob', d => G.needCustomer() && G.jobForm(null, { customerId: d.cid || '' }));

  G.act('jobStatus', async d => {
    const j = G.get('jobs', d.id);
    if (d.val === 'completed') {
      // Completing a job marks its visits due by today done, so it lands in "To invoice". A visit dated
      // after today is never marked done (N17): a one-time job's visit must be rescheduled first; a
      // recurring job's future visits are removed — Cancel leaves the job as it was. (Before 24 Nov a
      // Cancel here still ended the job and kept its future visits: "until Nov 22 · next Nov 24".)
      const future = G.jobVisits(j.id).filter(v => v.status === 'scheduled' && v.date > G.today());
      if (j.rule.freq === 'none' && future.length) { G.warn(`The visit is on ${G.fmtDateY(future[0].date)}. Reschedule it to today first, then complete the job.`); return; }
      if (future.length && !(await G.confirm(`Finish the job? Its ${future.length} visit${future.length > 1 ? 's' : ''} still to come will be removed.`, 'Yes, finish the job', false))) return;
      // Undo for this one change (build 4): More → Deleted items.
      await G.recordChange({ kind: 'Job finished', label: `${G.jobRef(j)} · ${j.title || 'Job'} · ${G.customer(j.customerId).name}` }, () => {
        G.jobVisits(j.id).filter(v => v.status === 'scheduled' && v.date <= G.today())
          .forEach(v => { v.status = 'done'; v.completedAt = G.today(); v.doneAt = Date.now(); });
        if (future.length) G.endSeries(j, G.today());
        if (j.rule.freq !== 'none' && !j.rule.end) j.rule.end = G.today();
        j.status = 'completed';
      });
      G.save(); G.render();
    } else {
      // Reopen: scheduling carries on from today — never back-fills days that have passed.
      j.status = 'active'; if (j.rule.end && j.rule.end <= G.today()) j.rule.end = '';
      const yday = G.addDays(G.today(), -1); if (!j.genThrough || j.genThrough < yday) j.genThrough = yday;
      G.topUp(j); G.save(); G.render();
    }
  });
  // Finished work goes to "To invoice" and offers to bill it straight away.
  // Finished work waits in Invoices → To invoice. No pop-up after completing (owner, 21 Nov).
  G.afterComplete = function () {};
  // Cash job in 30 seconds: invoice everything ready for this customer and mark it paid.
  G.act('quickPaid', async d => {
    let inv = null;
    // Undo for this one change (build 4): More → Deleted items.
    await G.recordChange({ kind: 'Paid on the spot', label: G.customer(d.cid).name + ' · ' + d.method }, () => {
      const jobs = G.all('jobs').filter(j => j.customerId === d.cid && G.jobReadyToInvoice(j));
      inv = G.createInvoice(G.buildInvoiceFromJobs(d.cid, jobs));
      const bal = G.balanceOf(inv);
      if (bal > 0) G.payInvoice(inv, bal, G.today(), d.method, '');
    });
    const e = G.all('deleted')[G.all('deleted').length - 1]; if (e && e.change && inv) { e.label = `${G.docRef(inv, 'Invoice')} · ${e.label}`; e.amount = G.calcDoc(inv).total; }
    G.save(); G.closeSheet(); G.render();
  });

  G.act('jobMenu', d => {
    const j = G.get('jobs', d.id), rec = j.rule && j.rule.freq !== 'none';
    const row = (id, icon, t, s, cls = '') => `<div class="row" id="${id}"><div class="avatar sm">${icon}</div><div class="main"><b class="${cls}">${t}</b>${s ? `<small>${s}</small>` : ''}</div></div>`;
    G.openSheet(`<h2>Job ${G.jobNo(j)}</h2><div class="list">
      ${row('jmEdit', '✏️', 'Edit job', 'Services, price, billing, checklist')}
      ${row('jmSched', '🔁', 'Change schedule', h(G.ruleText(j.rule)))}
      ${row('jmBill', '💵', 'Invoicing', h(billText(j)))}
      ${row('jmPush', '⏩', 'Push out', 'Move upcoming visits later (rain, vacation)')}
      ${rec ? (j.rule.paused ? row('jmResume', '▶️', 'Resume schedule', 'Paused since ' + h(G.fmtShort(j.rule.pausedOn))) : row('jmPause', '⏸', 'Pause (off-season / vacation)', 'Stops scheduling until you resume')) : ''}
      ${rec ? row('jmEnd', '🏁', 'End series on a date', 'Removes visits after that date') : ''}
      ${row('jmInv', '🧾', 'Invoice manually', '')}
      ${j.status !== 'cancelled' ? row('jmCancel', '⛔', 'Cancel job', 'Keeps history, removes upcoming visits') : ''}
      ${row('jmDel', '🗑', 'Delete job', 'Deletes its visits too (undo available)', 'red-t')}</div>
      <button class="btn alt block" data-act="close">Close</button>`);
    G.$('#jmEdit').onclick = () => G.jobForm(j);
    G.$('#jmSched').onclick = () => scheduleForm(j);
    G.$('#jmBill').onclick = () => {
      const opts = billOptions(j), cur = opts.some(o => o[0] === j.billing) ? j.billing : opts[0][0];
      G.openSheet(`<h2>How is this job invoiced?</h2><form>
        <div class="fld"><div class="chips wrap">${opts.map(([k, tt]) => `<label class="chip-radio"><input type="radio" name="billing" value="${k}" ${k === cur ? 'checked' : ''}><span>${h(tt)}</span></label>`).join('')}</div></div>
        <p class="small muted" id="bHint">${h(billHint(cur, isRec(j)))}</p>
        ${G.formEnd('Save')}</form>`, fd => { j.billing = fd.get('billing'); G.save(); G.render(); G.toast(billText(j)); });
      G.$('#sheet').querySelectorAll('[name=billing]').forEach(r => r.onchange = () => { G.$('#bHint').textContent = billHint(r.value, isRec(j)); });
    };
    G.$('#jmPush').onclick = () => pushForm(j);
    if (G.$('#jmPause')) G.$('#jmPause').onclick = () => { G.closeSheet(); G.undoable('Paused — upcoming visits removed until you resume', () => G.recordChange({ kind: 'Job paused', label: jobLabel(j) }, () => G.pauseJob(j)), { ask: 'Pause this job? Its upcoming visits are removed; Resume schedule brings them back.', yes: 'Pause' }); };
    if (G.$('#jmResume')) G.$('#jmResume').onclick = () => G.actions.resumeJob({ id: j.id });
    if (G.$('#jmEnd')) G.$('#jmEnd').onclick = () => {
      const lastBooked = (G.jobVisits(j.id).filter(v => v.status === 'scheduled').pop() || {}).date;
      G.openSheet(`<h2>End series</h2><form>${G.fld('Last visit date', 'end', j.rule.end || lastBooked || G.today(), 'date', 'required')}<p class="small muted">Visits after this date are removed. Completed visits are kept.</p>${G.formEnd('End series')}</form>`, fd => {
        G.undoable('Series ends ' + G.fmtShort(fd.get('end')), () => G.recordChange({ kind: 'Series ended', label: jobLabel(j) + ' · last visit ' + G.fmtShort(fd.get('end')) }, () => G.endSeries(j, fd.get('end'))));
      });
    };
    G.$('#jmInv').onclick = () => G.invoiceForm(null, { customerId: j.customerId, jobIds: [j.id], items: j.items.map(i => Object.assign({}, i)), discount: j.discount, discountPct: j.discountPct });
    if (G.$('#jmCancel')) G.$('#jmCancel').onclick = () => { G.closeSheet(); G.undoable('Job cancelled', () => G.recordChange({ kind: 'Job cancelled', label: jobLabel(j) }, () => { j.status = 'cancelled'; G.remove('visits', v => v.jobId === j.id && v.status === 'scheduled'); }), { ask: 'Cancel this job? Its upcoming visits are removed.', yes: 'Cancel job' }); };
    G.$('#jmDel').onclick = () => {
      G.closeSheet();
      G.undoable(`Job ${G.jobNo(j)} deleted`, () => {
        G.remove('visits', v => v.jobId === j.id); G.remove('jobs', x => x.id === j.id);
        G.all('invoices').forEach(i => { if (i.jobIds) i.jobIds = i.jobIds.filter(x => x !== j.id); });
        G.all('expenses').forEach(e => { if (e.jobId === j.id) e.jobId = ''; });
        location.hash = '#/jobs';
      }, { ask: `Delete job ${G.jobNo(j)}?`, yes: 'Delete', trash: { kind: 'Job', label: `${G.jobRef(j)} ${j.title || ''} · ${G.customer(j.customerId).name}` } });
    };
  });
  const jobLabel = j => `${G.jobRef(j)} · ${j.title || 'Job'} · ${G.customer(j.customerId).name}`;
  G.act('resumeJob', d => {
    const j = G.get('jobs', d.id);
    G.openSheet(`<h2>Resume schedule</h2><form>${G.fld('Start again from', 'from', G.today(), 'date', 'required')}${G.formEnd('Resume')}</form>`, fd => {
      G.resumeJob(j, fd.get('from')); G.save(); G.render(); G.toast('Resumed ✓');
    });
  });
  function scheduleForm(j) {
    const r = Object.assign({}, j.rule, { start: j.rule.freq === 'none' ? ((G.jobVisits(j.id).find(v => v.status === 'scheduled') || {}).date || G.today()) : j.rule.start });
    const s = G.openSheet(`<h2>Change schedule</h2><form>${G.ruleEditor(r)}
      ${G.fld('Apply from', 'from', G.today(), 'date', 'required')}
      <p class="small muted">Upcoming visits from this date are rebuilt with the new schedule. Completed visits and history are kept.</p>
      ${G.formEnd('Save schedule')}</form>`, fd => {
      const rule = G.readRule(fd), from = fd.get('from');
      if (G.ruleProblem(rule)) { G.warn(G.ruleProblem(rule)); return false; }
      G.undoable('Schedule updated', () => G.recordChange({ kind: 'Schedule changed', label: jobLabel(j) }, () => { if (j.status !== 'active') j.status = 'active'; G.reschedule(j, rule, rule.freq === 'none' ? rule.start : from); }));
    });
    G.wireRule(s);
  }
  function pushForm(j) {
    const next = G.jobVisits(j.id).find(v => v.status === 'scheduled' && v.date >= G.today());
    if (!next) { G.warn('No upcoming visits to push out'); return; }
    G.openSheet(`<h2>Push out visits</h2><form>
      ${G.fld('Starting with the visit on', 'from', next.date, 'date', 'required')}
      ${G.sel('Move by', 'days', 7, [[1, '1 day'], [2, '2 days'], [7, '1 week'], [14, '2 weeks'], [21, '3 weeks'], [28, '4 weeks']])}
      <p class="small muted">That visit and every one after it moves later. The repeat rhythm continues from the new dates.</p>
      ${j.rule && j.rule.freq !== 'none' && j.rule.end ? `<p class="small" id="pushEnd"></p>` : ''}
      ${G.formEnd('Push out')}</form>`, fd => {
      G.undoable('Visits pushed out', () => G.pushOut(j, fd.get('from'), +fd.get('days')));
    });
    // Owner, 7 Dec (item 15): the series' end moves with the visits, shown before confirming.
    const pe = G.$('#pushEnd'), daysSel = G.$('#sheet [name=days]');
    const showEnd = () => { if (pe) pe.textContent = `The series now ends ${G.fmtShort(G.addDays(j.rule.end, +daysSel.value))} (was ${G.fmtShort(j.rule.end)})`; };
    if (pe && daysSel) { daysSel.onchange = showEnd; showEnd(); }
  }

  // ---------- visits ----------
  G.onMyWayText = (c, addr) => G.fill(G.db().settings.onMyWayText, { first_name: G.firstName(c), business: G.db().settings.bizName, address: addr || '' });

  // One-tap completion: photos, notes, checklist and time live on the visit page, so Complete just
  // marks it done (logging a running clock) and it shows up under Invoices → To invoice. Undo in the toast.
  G.act('completeVisit', d => G.completeVisit(G.get('visits', d.id)));
  // Defects and visit actions (owner's nod, 7 Dec): Reschedule only while a visit is scheduled and not on an invoice — a done
  // visit on the wrong day is reopened first. The band at the top carries the state (owner, 5 Dec: "Completed" and the time,
  // no tick); the crew's visit screen has the same band.
  G.canReschedule = v => !!v && v.status === 'scheduled' && !v.invoiceId;
  G.visitBand = v => {
    const day = v.date === G.today() ? 'today' : G.fmtShort(v.date);
    if (v.status === 'done') { const at = +v.doneAt ? new Date(+v.doneAt) : null, t = at ? at.toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' }) : '';
      const when = at && G.iso(at) === G.today() ? t : at ? `${G.fmtShort(G.iso(at))}, ${t}` : G.fmtShort(v.completedAt || v.date);
      return `<div class="vband vb-done">Completed · ${h(when)}</div>`; }
    if (v.status === 'skipped') return `<div class="vband vb-skip">Skipped · ${h(day)}</div>`;
    return `<div class="vband vb-sch">Scheduled · ${h(day)}</div>`;
  };
  // The ready visits "Create invoice" takes for a customer (it bundles all of them).
  G.readyVisitCount = cid => { const jobs = G.all('jobs').filter(j => j.customerId === cid && G.jobReadyToInvoice(j)); return jobs.length ? G.buildInvoiceFromJobs(cid, jobs).visitIds.length : 0; };
  // N17 (owner, 24 Nov): a visit dated after today cannot be done — reschedule it to today first.
  const notYet = v => v && v.status === 'scheduled' && v.date > G.today();
  // Under a job's and a visit's notes (owner, 16 Dec, before V1): crew phones receive these notes (migration 013's crew_trim:
  // a job's notes, a visit's notes), so the office and the owner are told before typing. A customer's own notes never reach
  // crew. Not shown on a crew phone (it is their own screen).
  G.crewSees = () => G.crewMode && G.crewMode() ? '' : '<p class="small muted crew-sees">👷 Crew see this on their phones. Keep private remarks in the customer’s notes — crew never see those.</p>';
  // A visit for a later day is done on the day it is done (owner, 15 Dec): Clock in and Complete on it offer "Do it today?",
  // which moves it to today first — never a completion or a clock dated before its day. A crew phone cannot move a visit
  // (its changes are the visit's status, notes, checks and photos): it says so instead.
  G.doToday = async v => {
    if (!notYet(v)) return true;
    if (G.role() === 'crew') { G.warn(`This visit is for ${G.fmtDateY(v.date)}. To do it today, ask the office to move it to today.`); return false; }
    if (!(await G.confirm(`This visit is on ${G.fmtDateY(v.date)}. Do it today?`, 'Do it today', false))) return false;
    const r = await G.moveCheck([[v, G.today()]]);   // never two visits of one job on one day (Day 21)
    if (r.stop.length) { G.notMoved(r.stop); return false; } if (r.kept.length) return false;
    v.moved = true; if (!v.slot) v.slot = v.date; v.date = G.today(); G.save();
    return true;
  };
  G.act('futureVisit', async d => { const v = G.get('visits', d.id); if (v && await G.doToday(v)) G.render(); });
  G.completeVisit = function (v) {
    if (notYet(v)) { G.doToday(v).then(ok => { if (ok) G.completeVisit(v); }); return false; }
    const j = G.get('jobs', v.jobId) || { items: [], rule: {} };
    const t = G.timerFor(v), mins = t ? G.stopTimer() : 0;
    v.status = 'done'; v.completedAt = G.today(); v.doneAt = Date.now();
    if (G.role() !== 'crew' && j.rule && j.rule.freq === 'none' && !G.jobVisits(j.id).some(x => x.status === 'scheduled')) j.status = 'completed';   // build 10: crew change no job
    G.save(); G.render();
    const ready = G.jobReadyToInvoice(j);
    const msg = `Done ✓${mins ? ' · ' + G.fmtHours(mins) + ' logged' : ''}${ready ? ' · in To invoice' : ''}`;
    setTimeout(() => G.toast(msg, ready ? '🧾 Invoice' : '', () => G.actions.invoiceCustomer({ cid: j.customerId })), 50);   // (G.toast shows nothing: owner's rule)
  };
  G.act('visitSign', d => {
    const v = G.get('visits', d.id);
    const s = G.openSheet(`<h2>Customer signature</h2><canvas class="sig-pad" id="sigPad"></canvas>
      <button type="button" class="btn alt sm mt" id="sigClear">Clear</button>
      <div class="actions sticky-actions"><button type="button" class="btn alt" data-act="close">Cancel</button><button type="button" class="btn" id="sigSave">Save</button></div>`);
    let pad; setTimeout(() => { pad = G.signaturePad(s.querySelector('#sigPad')); s.querySelector('#sigClear').onclick = () => pad.clear(); }, 30);
    s.querySelector('#sigSave').onclick = async () => {
      if (!pad || pad.isEmpty()) { G.warn('Sign in the box first'); return; }
      const id = G.uid(); await G.photoPut(id, await pad.toBlob()); v.signatureId = id;
      G.save(); G.closeSheet(); G.render(); G.toast('Signature saved ✍');
    };
  });
  G.act('uncompleteVisit', d => {
    const v = G.get('visits', d.id);
    if (v.invoiceId) { G.warn('Already invoiced — open the visit for details'); return; }
    G.undoable('Visit reopened', () => { v.status = 'scheduled'; v.completedAt = ''; const j = G.get('jobs', v.jobId); if (j && j.status === 'completed' && G.role() !== 'crew') j.status = 'active'; });
  });
  // Visit page: clean view, Clock in/out, Reschedule, Complete / Skip at the bottom.
  G.act('openVisit', d => { location.hash = '#/visit/' + d.id; });
  G.act('addVisit', d => {
    const j = G.get('jobs', d.id);
    G.openSheet(`<h2>Add a one-off visit</h2><form><div class="grid2">${G.fld('Date', 'date', G.today(), 'date', 'required')}${G.timeFld('Time (optional)', 'time', (j.rule && j.rule.time) || '')}</div>${G.area('Notes', 'notes', '')}${G.crewSees()}${G.formEnd('Add')}</form>`, fd => {
      // never two visits of one job on one day (owner, 16 Dec, as for a move): a skipped one on that day does not count; the
      // sheet stays open with the reason, what was typed kept
      const there = G.all('visits').find(x => x.jobId === j.id && x.date === fd.get('date') && x.status !== 'skipped');
      if (there) { G.warn(`${G.fmtDate(fd.get('date'))} already has this job's visit — never two visits of one job on one day. Pick another day.`); return false; }
      G.add('visits', { jobId: j.id, date: fd.get('date'), slot: fd.get('date'), moved: true, time: fd.get('time'), status: 'scheduled', notes: fd.get('notes').trim(), invoiceId: '', photos: [], checks: [] });
      if (j.status !== 'active') j.status = 'active';
      G.save(); G.render();
    });
  });
  // ---------- price for one visit (N1) ----------
  // Change price = this visit's own lines (v.items); Extra charge = an added line (v.extras). After either,
  // when the job has visits still to come: "Only this visit" or "This and future visits" (owner's choice,
  // 23 Nov). Future = the job's price from now on; visits already done keep their price.
  const lineAmt = it => G.r2((+it.qty || 1) * (+it.price || 0));
  function visitPriceHtml(v, j, inv) {
    const L = G.visitLines(v), fixed = j.billing === 'fixed', none = j.billing === 'none', locked = !!inv;
    const row = (it, extra, i) => `<div class="row"><div class="main"><b>${h(it.desc)}</b>${extra ? '<small class="gold-t">extra · this visit</small>' : ''}</div>${+it.qty !== 1 ? `<span class="small muted">× ${h(it.qty)}</span>` : ''}<span class="amt">${money(lineAmt(it))}</span>${extra && !locked ? `<button class="rm-stop" data-act="visitExtraDel" data-id="${v.id}" data-i="${i}" aria-label="Remove this extra">✕</button>` : ''}</div>`;
    const lines = fixed ? (j.items || []).map(it => `<div class="row"><div class="main"><b>${h(it.desc)}</b><small>job price · billed once</small></div><span class="amt">${money(lineAmt(it))}</span></div>`).join('')
      : L.base.map(it => row(it, false)).join('');
    const total = G.visitValue(v);
    return `<div class="section-h"><h2>Price for this visit</h2>${!none && !fixed ? `<span class="small muted">${money(total)}${v.items ? ' · changed' : ''}</span>` : ''}</div>
      <div class="list">${lines || '<div class="empty">No services</div>'}${L.extras.map((it, i) => row(it, true, i)).join('')}</div>
      ${none ? '' : locked ? `<p class="small muted pad-l">On invoice ${h(G.docNo(inv))} — change the price there.</p>`
        : `<div class="actions"><button class="btn alt" data-act="visitExtra" data-id="${v.id}">＋ Extra charge</button>${fixed ? '' : `<button class="btn alt" data-act="visitPrice" data-id="${v.id}">Change price</button>`}</div>`}`;
  }
  const hasFuture = (j, v) => j.billing !== 'fixed' && G.jobVisits(j.id).some(x => x.id !== v.id && x.status === 'scheduled' && x.date >= v.date);
  // The one question (owner wants it): only this visit, or this and the visits still to come.
  const askScope = (j, v, onlyThis, andFuture) => {
    if (!hasFuture(j, v)) { onlyThis(); G.save(); G.render(); return; }
    G.openSheet(`<h2>Change the price for…</h2><div class="list">
      <div class="row" id="scOne"><div class="avatar sm">1</div><div class="main"><b>Only this visit</b><small>${h(G.fmtDateY(v.date))} · the job and other visits stay as they are</small></div></div>
      <div class="row" id="scAll"><div class="avatar sm">∞</div><div class="main"><b>This and future visits</b><small>The job's price from now on · visits already done keep their price</small></div></div></div>
      <button class="btn alt block" data-act="close">Cancel</button>`);
    G.$('#scOne').onclick = () => { onlyThis(); G.closeSheet(); G.save(); G.render(); };
    G.$('#scAll').onclick = () => { andFuture(); G.closeSheet(); G.save(); G.render(); };
  };
  // Visits already done and not invoiced keep the price they were done at.
  const freezeDone = (j, v) => G.jobVisits(j.id).forEach(x => { if (x.id !== v.id && x.status === 'done' && !x.invoiceId && !x.items) x.items = j.items.map(it => Object.assign({}, it)); });
  G.act('visitExtra', d => {
    const v = G.get('visits', d.id), j = G.get('jobs', v.jobId); if (!v || !j || v.invoiceId) return;
    G.openSheet(`<h2>Extra charge</h2><form>${G.fld('What for *', 'desc', '', 'text', 'required placeholder="e.g. Long grass, leaf pickup"')}
      ${G.fld('Amount ($) *', 'price', '', 'number', 'required step="0.01" min="0" inputmode="decimal"')}
      <label class="checkline" ${G.taxShown() ? '' : 'hidden'}><input type="checkbox" name="taxable" checked> ${h(G.taxName())}</label>
      ${G.formEnd('Add')}</form>`, fd => {
      const it = { desc: String(fd.get('desc')).trim(), qty: 1, price: G.r2(+fd.get('price') || 0), taxable: !!fd.get('taxable') };
      if (!it.desc || !(it.price > 0)) { G.warn('Enter what it is for and the amount'); return false; }
      setTimeout(() => askScope(j, v, () => { v.extras = (v.extras || []).concat(it); },
        () => { freezeDone(j, v); j.items = j.items.concat(Object.assign({}, it)); G.jobVisits(j.id).forEach(x => { if (x.items && x.status === 'scheduled' && x.date >= v.date) x.items = x.items.concat(Object.assign({}, it)); }); if (v.items) v.items = v.items.concat(Object.assign({}, it)); }), 0);
    });
  });
  G.act('visitExtraDel', d => { const v = G.get('visits', d.id); if (!v || v.invoiceId) return; v.extras = (v.extras || []).filter((_, i) => i !== +d.i); if (!v.extras.length) delete v.extras; G.save(); G.render(); });
  G.act('visitPrice', d => {
    const v = G.get('visits', d.id), j = G.get('jobs', v.jobId); if (!v || !j || v.invoiceId) return;
    const cur = (v.items || j.items || []);
    if (!cur.length) { G.warn('This job has no services yet — edit the job first.'); return; }
    G.openSheet(`<h2>Price for ${h(G.fmtShort(v.date))}</h2><form>${cur.map((it, i) => G.fld(it.desc + (+it.qty !== 1 ? ' × ' + it.qty : '') + ' ($)', 'p' + i, it.price, 'number', 'step="0.01" min="0" inputmode="decimal"')).join('')}
      <p class="small muted">Before tax${+j.discount || +j.discountPct ? ', before the job\'s discount' : ''}.</p>${G.formEnd('Save')}</form>`, fd => {
      const lines = cur.map((it, i) => Object.assign({}, it, { price: G.r2(+fd.get('p' + i) || 0) }));
      if (lines.every((it, i) => it.price === +cur[i].price)) return;
      setTimeout(() => askScope(j, v, () => { v.items = lines; },
        () => { freezeDone(j, v); j.items = lines.map(it => Object.assign({}, it)); delete v.items; }), 0);
    });
  });
  V.visit = {
    tab: 'schedule',
    render(id) {
      const v = G.get('visits', id); if (!v) return G.notFound();
      const j = G.get('jobs', v.jobId) || { items: [], rule: {} }, c = G.customer(j.customerId), prop = G.property(j.propertyId), addr = G.addressOf(j.propertyId, j.customerId);
      const inv = G.get('invoices', v.invoiceId), tmr = G.timerFor(v), phone = c.phone2 || c.phone;
      const logged = G.all('timesheets').filter(t => t.visitId === v.id).reduce((a, t) => a + (+t.minutes || 0), 0);
      const instr = [c.jobInstructions, prop && prop.jobInstructions, j.notes].filter(Boolean);
      v.photos = v.photos || []; v.checks = v.checks || [];
      G.setTitle('Visit');
      const photoBlock = tag => `<div><small>${tag === 'before' ? 'Before' : 'After'}</small><div class="photos">${v.photos.filter(p => p.tag === tag || (tag === 'after' && p.tag === 'general')).map(p => `<img data-photo="${p.id}" data-act="viewPhoto" data-id="${p.id}" alt="">`).join('')}<button type="button" class="addphoto" data-act="visitPhoto" data-id="${id}" data-tag="${tag}">＋📷</button></div></div>`;
      return `${G.arrivalBar(id)}${G.visitBand(v)}<div class="card visit-head">
          <div class="head-row"><div class="grow"><a class="visit-cust" href="#/customer/${c.id}">${j.priority === 'high' ? '<span class="red-t">⚑</span> ' : ''}${h(c.name)}</a>
            <div class="visit-addr wrap">${h(addr || 'No address')}</div></div>
          ${G.canReschedule(v) ? `<button class="btn alt sm" data-act="reschedule" data-id="${id}">Reschedule</button>` : ''}</div>
          <div class="small muted mt">🕒 ${h([fmtDate(v.date), fmtTime(v.time)].filter(Boolean).join(' · '))} · ${h(j.title)}</div>
          ${v.moved && v.slot && v.slot !== v.date || inv ? `<div class="mt">${v.moved && v.slot && v.slot !== v.date ? `<span class="small muted">moved from ${h(G.fmtShort(v.slot))}</span> ` : ''}${inv ? `<a class="small" href="#/invoice/${inv.id}">invoice ${G.docNo(inv)} ${h(G.invLabel(inv))}</a>` : ''}</div>` : ''}
          <div class="visit-acts">${addr ? `<a class="btn alt sm" href="${G.mapUrl(addr, prop)}" target="_blank" rel="noopener">🧭 Navigate</a>` : ''}${phone ? `<a class="btn alt sm" href="${G.tel(phone)}">📞 Call</a><a class="btn alt sm" href="${G.sms(phone, G.onMyWayText(c, addr))}">🚗 On my way</a>` : ''}</div>
          ${prop && !prop.lat ? `<a href="#" class="small" data-act="gpsHere" data-id="${prop.id}">📍 Save GPS here</a>` : ''}</div>

        ${v.status === 'scheduled' ? `<div class="card clock-card">
          <div class="small muted">Time clock${logged ? ' · ' + G.fmtHours(logged) + ' logged' : ''}</div>
          ${tmr ? `<div class="clock-row"><div class="clock-live" data-timer-start="${tmr.start}">${G.clockText(tmr.start)}</div><button class="btn red" data-act="clockOut" data-id="${id}">Clock out</button></div>`
            : `<button class="btn clock-in" data-act="clockIn" data-id="${id}">Clock in</button>`}</div>` : logged ? `<div class="card"><div class="small muted">Time logged</div><b>${G.fmtHours(logged)}</b></div>` : ''}

        ${visitPriceHtml(v, j, inv)}
        ${G.crewSection ? G.crewSection('visits', v) : ''}

        ${instr.length ? `<div class="section-h"><h2>Instructions</h2></div><div class="note">${instr.map(h).join('\n\n')}</div>` : ''}
        ${(j.checklist || []).length ? `<div class="section-h"><h2>Checklist</h2></div><div class="card">${j.checklist.map((x, i) => `<label class="checkline"><input type="checkbox" data-act-change="visitCheck" data-id="${id}" data-i="${i}" ${v.checks.includes(i) ? 'checked' : ''}> ${h(x)}</label>`).join('')}</div>` : ''}

        <div class="section-h"><h2>Notes</h2>${v.notes ? '' : `<a href="#" data-act="visitNote" data-id="${id}">+ Add</a>`}</div>
        ${v.notes ? `<a class="note block-link" href="#" data-act="visitNote" data-id="${id}">${h(v.notes)}</a>` : ''}

        <div class="section-h"><h2>Photos before / after</h2></div>
        <div class="card"><div class="photo-pair">${photoBlock('before')}${photoBlock('after')}</div></div>
        <div class="section-h"><h2>Customer signature</h2><a href="#" data-act="visitSign" data-id="${id}">${v.signatureId ? 'Sign again' : '+ Add'}</a></div>
        ${v.signatureId ? `<div class="card"><img class="sig-img" data-photo="${v.signatureId}" alt="Signature"></div>` : ''}

        <p class="center"><a href="#" class="small red-t" data-act="deleteVisit" data-id="${id}">Delete this visit</a></p>
        <!-- Reschedule is in the visit's header only (owner, 16 Dec: the bottom bar's second one removed) -->
        <div class="bottom-bar">${v.status === 'scheduled'
          ? `<button class="btn alt" data-act="skipVisit" data-id="${id}">Skip</button><button class="btn" data-act="completeVisit" data-id="${id}">Complete</button>`
          : v.invoiceId ? `<a class="btn alt" href="#/invoice/${v.invoiceId}">Open invoice</a>`
          : `<button class="btn quiet" data-act="uncompleteVisit" data-id="${id}">Reopen</button>${v.status === 'done' && G.jobReadyToInvoice(j) ? (n => `<button class="btn gold" data-act="invoiceCustomer" data-cid="${c.id}">Create invoice${n > 1 ? ` · ${G.nOf(n, 'visit', 'visits')}` : ''}</button>`)(G.readyVisitCount(c.id)) : ''}`}</div>`;
    }
  };
  G.act('clockIn', async d => { const v = G.get('visits', d.id); if (!v || !(await G.doToday(v))) return; G.startTimer(v); G.arrivalSeen(); G.render(); G.toast('Clocked in ⏱'); G.learnGps(v); });
  G.act('clockOut', () => { const m = G.stopTimer(); G.arrivalSeen(); G.render(); G.toast(`Clocked out · ${G.fmtHours(m)} logged`); });
  G.act('skipVisit', d => { const v = G.get('visits', d.id); G.undoable('Visit skipped', () => { v.status = 'skipped'; v.skippedAt = Date.now(); if (G.timerFor(v)) G.db().settings.timer = null; }); });
  G.act('deleteVisit', d => {
    const v = G.get('visits', d.id);
    if (v.invoiceId) { G.warn('This visit is on an invoice. Void the invoice first.'); return; }
    G.undoable('Visit deleted', () => { G.remove('visits', x => x.id === v.id); history.length > 1 ? history.back() : (location.hash = '#/schedule'); }, { ask: 'Delete this visit?', yes: 'Delete', trash: { kind: 'Visit', label: `${G.customer((G.get('jobs', v.jobId) || {}).customerId).name} · ${G.fmtDateY(v.date)}` } });
  });
  G.act('gpsHere', d => G.saveGPS(G.property(d.id)));
  G.actChange.visitCheck = el => { const v = G.get('visits', el.dataset.id), i = +el.dataset.i; v.checks = el.checked ? [...new Set((v.checks || []).concat(i))] : (v.checks || []).filter(x => x !== i); G.save(); };
  G.act('visitPhoto', async d => { const v = G.get('visits', d.id), pid = await G.takePhoto(); if (pid) { v.photos = (v.photos || []).concat({ id: pid, tag: d.tag }); G.save(); G.render(); } });
  G.act('visitNote', d => {
    const v = G.get('visits', d.id);
    G.openSheet(`<h2>Visit note</h2><form>${G.area('Note', 'notes', v.notes, 'placeholder="e.g. back gate locked, skipped backyard"')}${G.crewSees()}${G.formEnd('Save')}</form>`, fd => { v.notes = fd.get('notes').trim(); G.save(); G.render(); });
  });
  // Reschedule: move by any number of days with the ◀ ▶ stepper (or pick a date), and for recurring
  // jobs choose "only this visit" or "this and all following visits".
  // Pre-replay build: the same sheet for several ticked visits — one shift for all of them; "Also move all following visits"
  // counts and moves, per series, everything scheduled after its earliest ticked visit.
  // The question in the job form when a new job's (first) visit lands on a day its customer already has one (Day 22). Shown in
  // place of the form's buttons, like "Discard your changes?"; the form stays as typed until a choice is made.
  G.sameDayAsk = (form, v0, day, canAdd) => {
    const bar = form.querySelector('.sticky-actions:not(.same-day)'), j0 = G.get('jobs', v0.jobId) || {}, name = G.customer(j0.customerId).name;
    const old = form.querySelector('.same-day'); if (old) old.remove();
    const ask = document.createElement('div'); ask.className = 'actions sticky-actions same-day';
    ask.innerHTML = `<p class="small grow" id="sameDayQ"><b>${h(name)} already has a visit on ${h(G.fmtDate(day))}</b> (${h(j0.title || 'a job')}).${canAdd ? '' : ' Create this job anyway?'}</p>
      ${canAdd ? '<button type="button" class="btn alt" data-same="add">Add to that visit</button><button type="button" class="btn alt" data-same="new">Create separate visit</button>'
        : '<button type="button" class="btn alt" data-same="new">Create</button>'}<button type="button" class="btn alt" data-same="cancel">Cancel</button>`;
    if (bar) { bar.hidden = true; bar.before(ask); } else form.append(ask);
    const done = () => { ask.remove(); if (bar) bar.hidden = false; };
    ask.querySelector('[data-same=cancel]').onclick = done;
    ask.querySelector('[data-same=new]').onclick = () => { done(); form._sameDay = 'ok'; form.requestSubmit(); };
    const add = ask.querySelector('[data-same=add]');
    if (add) add.onclick = () => {
      const lines = G.readItems(form).map(i => ({ desc: i.desc, qty: +i.qty || 1, price: G.r2(+i.price || 0), taxable: !!i.taxable }));   // as the form reads now
      G.undoable(`Added to ${name}'s visit on ${G.fmtDate(day)}`, () => { v0.extras = (v0.extras || []).concat(lines); });
      G.closeSheet(); G.go('#/visit/' + v0.id);
    };
  };
  // ---------- moving visits: never two visits of one job on one day (replay Day 21, owner 16 Dec) ----------
  // moves: [[visit, new date], …]. A visit that would land on a day its job already has a visit (scheduled or done; a skipped
  // one, or a cancelled job's, does not count) is stopped: it stays where it was and is named (G.notMoved). A visit landing on
  // a day its customer has a visit of another job is asked once (it can be on purpose: a clean-up and the grass cut); Cancel
  // keeps those where they are. Every way of moving a visit goes through here: Reschedule (one, several, or with the following
  // visits), a drop in the month view, and "Do it today". Answers { go, stop, kept }.
  G.moveCheck = async moves => {
    const jobOf = x => G.get('jobs', x.jobId) || {};
    const live = G.all('visits').filter(y => y.status !== 'skipped' && jobOf(y).status !== 'cancelled');
    let go = moves.filter(([x, d]) => d && d !== x.date);
    const stop = [];
    const dateIn = list => { const at = new Map(list.map(([x, d]) => [x.id, d])); return y => at.has(y.id) ? at.get(y.id) : y.date; };
    for (let again = true; again;) {   // a visit stopped stays on its day, which can stop another
      again = false; const dateOf = dateIn(go);
      const m = go.find(([x, d]) => live.some(y => y.id !== x.id && y.jobId === x.jobId && dateOf(y) === d));
      if (m) { stop.push(m); go = go.filter(n => n !== m); again = true; }
    }
    const dateOf = dateIn(go);
    const ask = go.filter(([x, d]) => { const c = jobOf(x).customerId;
      return live.some(y => y.id !== x.id && y.jobId !== x.jobId && (G.get('jobs', y.jobId) || {}).customerId === c && dateOf(y) === d); });
    let kept = [];
    if (ask.length) {
      const who = [...new Set(ask.map(([x, d]) => `${G.customer(jobOf(x).customerId).name} (${G.fmtDate(d)})`))].join(', ');
      const ok = await G.confirm(`${who} already ${ask.length === 1 ? 'has' : 'have'} a visit of another job that day. Move ${ask.length === 1 ? 'this visit' : 'these visits'} there too?`, 'Move', false);
      if (!ok) { kept = ask; go = go.filter(m => !ask.includes(m)); }
    }
    return { go, stop, kept };
  };
  // The visits a move left where they were, each named with its own reason (Day 22): stopped — the job already has a visit on
  // that day; kept — the person chose Cancel when asked about another job's visit that day. Tap one to open it (to skip it if
  // the other visit covers it).
  G.notMoved = (stop, kept = []) => {
    const all = stop.map(m => [m, 'stop']).concat(kept.map(m => [m, 'kept']));
    if (!all.length) return;
    const jobOf = x => G.get('jobs', x.jobId) || {};
    const other = (x, d) => { const c = jobOf(x).customerId, y = G.all('visits').find(z => z.id !== x.id && z.date === d && z.status !== 'skipped' && z.jobId !== x.jobId && jobOf(z).customerId === c);
      return y ? jobOf(y).title || 'another job' : 'another job'; };
    G.openSheet(`<h2>${all.length === 1 ? 'Not moved' : `${all.length} visits not moved`}</h2>
      <p class="small">${all.length === 1 ? 'It stays where it was' : 'Each one stays where it was'}:</p>
      <div class="list" id="notMoved">${all.map(([[x, d], why]) => { const j = jobOf(x);
        const reason = why === 'stop' ? `${h(G.fmtDate(d))} already has this job's visit — never two visits of one job on one day`
          : `you kept it (${h(G.fmtDate(d))} has the ${h(other(x, d))} visit)`;
        return `<a class="row" href="#/visit/${x.id}" data-why="${why}"><div class="main"><b>${h(G.customer(j.customerId).name)}</b><small>${h(j.title ? j.title + ' · ' : '')}stays on ${h(G.fmtDate(x.date))} · ${reason}</small></div></a>`; }).join('')}</div>
      ${stop.length ? '<p class="small muted">Open one to skip it if the other visit covers it.</p>' : ''}
      <button type="button" class="btn block" data-act="close">OK</button>`);
  };
  // the moves for a series pushed by N days from a date (what G.pushOut moves)
  const seriesMoves = (j, from, days) => G.all('visits').filter(x => x.jobId === j.id && x.status === 'scheduled' && x.date >= from).map(x => [x, G.addDays(x.date, days)]);
  G.act('reschedule', d => {
    const vs = (d.ids || [d.id]).map(id => G.get('visits', id)).filter(v => v && G.canReschedule(v)).sort((a, b) => a.date.localeCompare(b.date));
    if (!vs.length) return;
    const v = vs[0], many = vs.length > 1, ticked = new Set(vs.map(x => x.id));
    const jobOf = x => G.get('jobs', x.jobId) || { rule: {} }, recOf = x => { const jj = jobOf(x); return !!(jj.rule && jj.rule.freq !== 'none'); };
    const firstOf = {}; vs.forEach(x => { if (recOf(x) && !firstOf[x.jobId]) firstOf[x.jobId] = x; });   // per series, its earliest ticked visit
    const recurring = Object.keys(firstOf).length > 0;
    const later = Object.values(firstOf).reduce((n, f) => n + G.all('visits').filter(x => x.jobId === f.jobId && x.status === 'scheduled' && x.date > f.date && !ticked.has(x.id)).length, 0);
    const s = G.openSheet(`<h2>Reschedule${many ? ` ${vs.length} visits` : ''}</h2><form>
      <div class="fld"><span>Move by</span><div class="stepper">
        <button type="button" class="btn alt" id="stMinus" aria-label="One day earlier">◀</button>
        <div class="stepper-val"><b id="stDays">0</b><small>days</small></div>
        <button type="button" class="btn alt" id="stPlus" aria-label="One day later">▶</button></div></div>
      <div class="grid2">${G.fld(many ? 'Date (the earliest)' : 'Date', 'date', v.date, 'date', 'required')}${G.timeFld('Time (optional)', 'time', v.time)}</div>
      ${recurring ? `<label class="checkline"><input type="checkbox" name="all"> Also move all following visits${later ? ` (${later} more)` : ''}</label>
        <p class="small muted" id="rsHint"></p>` : `<p class="small muted">${many ? 'Moves these visits.' : 'Moves this visit.'}</p>`}
      ${G.formEnd('Save')}</form>`, async fd => {
      const newDate = fd.get('date'), days = G.daysBetween(v.date, newDate), time = fd.get('time'), moveTime = time !== (v.time || '');
      const moveOne = x => { const nd = G.addDays(x.date, days); if (nd !== x.date) { x.moved = true; if (!x.slot) x.slot = x.date; } x.date = nd; if (moveTime) x.time = time; };
      if (recurring && fd.get('all')) {
        // never two visits of one job on one day (Day 21): a series that would make one is not pushed, and is named
        const r = await G.moveCheck(Object.values(firstOf).flatMap(f => seriesMoves(jobOf(f), f.date, days)).concat(vs.filter(x => !recOf(x)).map(x => [x, G.addDays(x.date, days)])));
        const held = new Set(r.stop.concat(r.kept).map(([x]) => x.jobId)), goes = new Set(r.go.map(([x]) => x.id));
        const firsts = Object.values(firstOf).filter(f => !held.has(f.jobId)), ones = vs.filter(x => !recOf(x) && (!days || goes.has(x.id)));
        if (firsts.length || ones.length) await G.undoable(days ? `${many ? `These ${vs.length}` : 'This'} and ${later} following visit${later === 1 ? '' : 's'} moved ${days > 0 ? '+' : ''}${days} day${Math.abs(days) === 1 ? '' : 's'}` : 'Time updated for the series', () => {
          firsts.forEach(f => { const jj = jobOf(f), series = G.all('visits').filter(x => x.jobId === jj.id && x.status === 'scheduled' && x.date >= f.date);
            if (days) G.pushOut(jj, f.date, days);
            if (moveTime) { series.forEach(x => { x.time = time; }); jj.rule.time = time; } });
          ones.forEach(moveOne);   // a one-off among them moves on its own
          G.ticked.clear();
        });
        G.notMoved(r.stop, r.kept);
        return;
      }
      if (!many) {
        const r = await G.moveCheck([[v, newDate]]);
        if (r.stop.length) { G.notMoved(r.stop); return; }
        if (r.kept.length) return;
        if (newDate !== v.date) { v.moved = true; if (!v.slot) v.slot = v.date; } v.date = newDate; v.time = time; G.save(); G.render(); G.toast('Rescheduled to ' + G.fmtDate(v.date)); return; }
      const r = await G.moveCheck(vs.map(x => [x, G.addDays(x.date, days)])), held = new Set(r.stop.concat(r.kept).map(([x]) => x.id)), goes = vs.filter(x => !held.has(x.id));
      if (goes.length) await G.undoable(`${goes.length} visit${goes.length === 1 ? '' : 's'} moved ${days > 0 ? '+' : ''}${days} day${Math.abs(days) === 1 ? '' : 's'}`, () => { goes.forEach(moveOne); G.ticked.clear(); });
      G.notMoved(r.stop, r.kept);
    });
    const dateIn = s.querySelector('[name=date]'), out = s.querySelector('#stDays'), all = s.querySelector('[name=all]'), hint = s.querySelector('#rsHint');
    const sync = () => {
      const okDay = dateIn.value && dateIn.value >= '2000-01-01' && dateIn.value <= '2099-12-31';   // item 19: no count for a year typed out of range
      const n = okDay ? G.daysBetween(v.date, dateIn.value) : 0, by = `${n > 0 ? '+' : ''}${n} day${Math.abs(n) === 1 ? '' : 's'}`;
      out.textContent = (n > 0 ? '+' : '') + n;
      out.nextElementSibling.textContent = Math.abs(n) === 1 ? 'day' : 'days';
      if (hint) hint.textContent = all.checked
        ? (many ? `These ${vs.length} visits and the ${later} scheduled after them move ${by}; the repeat pattern continues from the new dates.` : `This visit and the ${later} scheduled after it move ${by}; the repeat pattern continues from the new dates.`)
        : (many ? 'Only these visits move; the rest of each series stays the same.' : 'Only this visit moves; the rest of the series stays the same.');
    };
    const step = k => { dateIn.value = G.addDays(dateIn.value || v.date, k); sync(); };
    s.querySelector('#stMinus').onclick = () => step(-1);
    s.querySelector('#stPlus').onclick = () => step(1);
    dateIn.addEventListener('change', sync); dateIn.addEventListener('input', sync);
    if (all) all.addEventListener('change', sync);
    sync();
  });

  // ---------- timer & timesheets ----------
  G.timerFor = v => { const t = G.db().settings.timer; return t && t.visitId === v.id ? t : null; };
  G.timerMinutes = () => { const t = G.db().settings.timer; return t ? Math.max(1, Math.round((Date.now() - t.start) / 60000)) : 0; };
  G.startTimer = v => {
    if (G.db().settings.timer) G.stopTimer();
    G.db().settings.timer = { visitId: v.id, jobId: v.jobId, start: Date.now() }; G.save();
  };
  G.stopTimer = () => {
    const t = G.db().settings.timer; if (!t) return 0;
    const m = G.timerMinutes();
    G.add('timesheets', { jobId: t.jobId, visitId: t.visitId, date: G.today(), minutes: m, start: t.start, end: Date.now(), note: '' });
    G.db().settings.timer = null; G.save();
    return m;
  };
  G.act('stopTimer', () => { const m = G.stopTimer(); G.render(); G.toast(`Logged ${G.fmtHours(m)} ⏱`); });
  G.timerBar = () => {
    const t = G.db().settings.timer; if (!t) return '';
    const j = G.get('jobs', t.jobId) || {}, c = G.customer(j.customerId);
    return `<div class="timer-bar"><span>⏱</span><div class="grow"><b>${h(c.name)}</b><br><span class="small">Timer · ${G.fmtHours(G.timerMinutes())}</span></div>
      <button class="btn sm" data-act="completeVisit" data-id="${t.visitId}">Complete</button><button class="btn alt sm" data-act="stopTimer">Stop</button></div>`;
  };
  // Clock in / out times of a time entry. Times typed or changed by hand are marked "edited"
  // (yellow) and the original clock times are kept, so the record shows what really happened.
  const hhmm = ms => { if (!ms) return ''; const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  const atTime = (date, hm) => { if (!date || !hm) return 0; const [H, M] = hm.split(':').map(Number); const d = G.parse(date); d.setHours(H, M, 0, 0); return d.getTime(); };
  G.timeEnd = t => t.end || (t.start ? t.start + (+t.minutes || 0) * 60000 : 0);
  G.timeSpan = t => t.start ? `${G.fmtTime(hhmm(t.start))}–${G.fmtTime(hhmm(G.timeEnd(t)))}` : '';
  G.timeEditedNote = t => t.edited ? `✎ edited${t.orig && t.orig.start ? ' · clocked ' + G.fmtTime(hhmm(t.orig.start)) + '–' + G.fmtTime(hhmm(t.orig.end || (t.orig.start + t.orig.minutes * 60000))) : ''}` : '';
  const timeForm = (t, jobId, visitId) => {
    const isNew = !t; t = t || Object.assign({ jobId, date: G.today(), minutes: '' }, visitId ? { visitId } : {});   // build 10: crew add time for their visit
    G.openSheet(`<h2>${isNew ? 'Add time' : 'Edit time'}</h2><form>
      ${G.fld('Date', 'date', t.date, 'date', 'required')}
      <div class="grid2">${G.fld('Clock in', 'tin', hhmm(t.start), 'time')}${G.fld('Clock out', 'tout', hhmm(G.timeEnd(t)), 'time')}</div>
      ${G.fld('Minutes *', 'minutes', t.minutes, 'number', 'min="1" required inputmode="numeric"')}
      <p class="small muted">Change clock in or out and the minutes are worked out for you. Anything changed by hand is marked <span class="edited-chip">✎ edited</span>.</p>
      ${t.edited ? `<p class="small edited-chip">${h(G.timeEditedNote(t))}</p>` : ''}
      ${G.fld('Note', 'note', t.note)}
      ${G.formEnd('Save', isNew ? '' : '<button type="button" class="btn red" id="delT">Delete</button>')}</form>`, fd => {
      const date = fd.get('date'), tin = fd.get('tin'), tout = fd.get('tout'), typed = Math.round(+fd.get('minutes') || 0), form = G.$('#sheet form');
      let start = atTime(date, tin), end = atTime(date, tout), minutes = typed;
      // Replay Day 20 (15 Dec): the same clock in and out is no span (it was read as past midnight: 24 h), and minutes typed
      // are kept (they were overwritten by the clock times). Clock out before clock in is past midnight.
      if (start && end && end !== start) {
        if (end < start) end += 86400000;
        const span = Math.round((end - start) / 60000);
        if (typed > 0 && typed !== span && !(form && form._timesByHand)) end = start + typed * 60000;   // minutes typed: clock out moves
        else minutes = span;
      } else if (start) end = start + minutes * 60000;
      if (minutes > 720 && form && form._longOk !== minutes) { form._longOk = minutes;   // over 12 hours on one entry: asked once
        G.warn(`${G.fmtHours(minutes)} on one time entry. Is that right? Save again to keep it.`); return false; }
      const note = String(fd.get('note') || '').trim();
      const changed = !isNew && (date !== t.date || tin !== hhmm(t.start) || tout !== hhmm(G.timeEnd(t)) || minutes !== +t.minutes);
      if (!isNew && !changed && note === String(t.note || '').trim()) return;   // nothing changed: the entry stays as it was
      if (changed && !t.edited) { t.edited = true; t.orig = { date: t.date, start: t.start || 0, end: t.end || 0, minutes: +t.minutes || 0 }; }
      if (isNew) t.edited = true;   // typed in by hand, not clocked
      Object.assign(t, { date, minutes, start, end, note });
      if (!t.start) delete t.start; if (!t.end) delete t.end;
      if (changed || isNew) t.editedAt = Date.now();
      if (isNew) G.add('timesheets', t);
      G.save(); G.render();
    });
    const f = G.$('#sheet form'), upd = () => {   // clock in or out changed by hand: the minutes follow (the same time twice: no span)
      f._timesByHand = true;
      const s = atTime(f.date.value, f.tin.value); let e = atTime(f.date.value, f.tout.value);
      if (s && e && e !== s) { if (e < s) e += 86400000; f.minutes.value = Math.round((e - s) / 60000); }
    };
    f.tin.addEventListener('change', upd); f.tout.addEventListener('change', upd);
    // minutes typed: the clock out moves to clock in + the minutes (replay Day 20)
    f.minutes.addEventListener('input', () => { const s = atTime(f.date.value, f.tin.value), m = Math.round(+f.minutes.value || 0);
      if (s && m > 0) { f.tout.value = hhmm(s + m * 60000); f._timesByHand = false; } });
    const del = G.$('#delT'); if (del) del.onclick = () => { G.closeSheet(); G.undoable('Time deleted', () => G.remove('timesheets', x => x.id === t.id), { ask: 'Delete this time entry?', yes: 'Delete', trash: G.role() === 'crew' ? null : { kind: 'Time entry', label: `${G.fmtDateY(t.date)} · ${t.minutes} min` } }); };   // crew keep no Deleted items
  };
  G.act('addTime', d => timeForm(null, d.job, d.visit));
  G.act('editTime', d => timeForm(G.get('timesheets', d.id)));

  // ---------- GPS & route ----------
  G.here = () => new Promise((res, rej) => {
    if (!navigator.geolocation) return rej(new Error('GPS not available'));
    navigator.geolocation.getCurrentPosition(p => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: +p.coords.accuracy || 0 }), e => rej(e), { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  });
  G.saveGPS = async prop => {
    G.toast('Getting GPS location…');
    try { const p = await G.here(); prop.lat = +p.lat.toFixed(6); prop.lng = +p.lng.toFixed(6); G.save(); if (G.sheetOpen()) G.closeSheet(); G.render(); G.toast('Property location saved ✓'); }
    catch (e) { G.warn('Could not get GPS: ' + (e.message || 'permission denied')); }
  };
  const dist = (a, b) => { const R = 6371, dLat = (b.lat - a.lat) * Math.PI / 180, dLng = (b.lng - a.lng) * Math.PI / 180; const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
  const visitPoint = v => { const j = G.get('jobs', v.jobId), p = j && G.property(j.propertyId); return p && p.lat ? { lat: p.lat, lng: p.lng } : null; };
  // ---------- arrival nudge ----------
  // While the app is open, watch the phone's position and offer a one-tap Clock in when you reach a
  // job whose property has a saved location — and a Clock out once you have driven away from the one
  // you are timing. Nothing runs in the background and nothing is sent anywhere.
  const NEAR = 80, AWAY = 150, SNOOZE = 10 * 60000;   // metres, metres, 10 minutes
  const metres = (a, b) => Math.round(dist(a, b) * 1000);
  let watchId = null, nudge = null, nudgeKey = '', snoozed = {};
  // GPS is only used once Android has already granted it — the app never pops a permission dialog by itself.
  async function geoGranted() {
    if (G.db().settings.arrivalOk) return true;
    try { return (await navigator.permissions.query({ name: 'geolocation' })).state === 'granted'; } catch (e) { return false; }
  }
  const arrivalOn = () => G.db().settings.arrivalNudge !== false;
  const candidates = () => G.visitsOn(G.today()).filter(v => v.status === 'scheduled' && visitPoint(v));
  function computeNudge(pos) {
    const cur = { lat: pos.coords.latitude, lng: pos.coords.longitude }, acc = +pos.coords.accuracy || 0;
    if (acc > 120) return null;                       // too vague to trust
    const t = G.db().settings.timer;
    if (t) {                                          // already clocked in: only offer to clock out
      const v = G.get('visits', t.visitId), p = v && visitPoint(v);
      return p && metres(cur, p) > AWAY ? { kind: 'out', id: v.id } : null;
    }
    const near = candidates().map(v => ({ v, d: metres(cur, visitPoint(v)) })).filter(x => x.d <= NEAR).sort((a, b) => a.d - b.d);
    const pick = near.find(x => !(snoozed[x.v.id] > Date.now()));
    return pick ? { kind: 'in', id: pick.v.id, more: near.length - 1 } : null;
  }
  function onPos(pos) {
    const S = G.db().settings;
    if (!S.arrivalOk) { S.arrivalOk = true; G.save(); }
    const n = computeNudge(pos), key = n ? n.kind + n.id : '';
    if (key === nudgeKey) return;
    nudgeKey = key; nudge = n;
    if (!G.sheetOpen()) G.render();
  }
  G.arrivalSeen = () => { nudge = null; nudgeKey = ''; };
  G.stopArrivalWatch = () => { if (watchId != null) navigator.geolocation.clearWatch(watchId); watchId = null; G.arrivalSeen(); };
  // Start only when it can be useful: the setting is on, location is already allowed, and today has a
  // job with a saved location (or a timer running).
  G.syncArrivalWatch = async function () {
    const useful = arrivalOn() && !document.hidden && (candidates().length || G.db().settings.timer);
    if (!useful || !navigator.geolocation) { if (watchId != null) G.stopArrivalWatch(); return; }
    if (watchId != null || !(await geoGranted())) return;
    watchId = navigator.geolocation.watchPosition(onPos, () => {}, { enableHighAccuracy: true, maximumAge: 15000, timeout: 30000 });
  };
  // Properties get their location for free: the first time you clock in at one, it is saved.
  G.learnGps = async function (v) {
    if (G.role() === 'crew') return;   // build 10: crew change no property (the server takes only their visits and time)
    const j = G.get('jobs', v.jobId), p = j && G.property(j.propertyId);
    if (!p || (p.lat && !p.latApprox) || !(await geoGranted())) return;
    try {
      const q = await G.here();
      if (q.acc > 60) return;                       // too vague to pin a property to
      // Never save someone else's driveway: if this is a known property's spot, you are not there.
      const cur = { lat: q.lat, lng: q.lng };
      if (G.all('properties').some(x => x.id !== p.id && x.lat && !x.latApprox && metres(cur, { lat: x.lat, lng: x.lng }) < NEAR)) return;
      p.lat = +q.lat.toFixed(6); p.lng = +q.lng.toFixed(6); delete p.latApprox; G.save();
      G.toast('📍 Location saved for ' + G.customer(j.customerId).name);
    } catch (e) { /* no fix, try next time */ }
  };
  // The banner. Hidden on the visit page of the very job it is about (that page already has the button).
  G.arrivalBar = function (openVisitId) {
    if (!nudge || nudge.id === openVisitId) return '';
    const v = G.get('visits', nudge.id); if (!v) return '';
    const j = G.get('jobs', v.jobId) || {}, c = G.customer(j.customerId);
    const act = nudge.kind === 'out'
      ? `<button class="btn sm" data-act="clockOut">Clock out</button>`
      : `<button class="btn sm" data-act="clockIn" data-id="${v.id}">Clock in</button>`;
    return `<div class="card arrive-bar"><a class="grow" href="#/visit/${v.id}">
        <small>📍 ${nudge.kind === 'out' ? 'You have left' : 'You are at'} ${h(c.name)}</small>
        <b>${h(nudge.kind === 'out' ? 'Clocked in ' + G.fmtHours(G.timerMinutes()) : (j.title || 'Visit'))}</b>
        ${nudge.more ? `<span class="small muted">${nudge.more} other job${nudge.more > 1 ? 's' : ''} nearby — tap to pick</span>` : ''}</a>
      <div class="arrive-acts">${act}<button class="btn alt sm" data-act="arriveNo" data-id="${v.id}">${nudge.kind === 'out' ? 'Not yet' : 'Not now'}</button></div></div>`;
  };
  G.act('arriveNo', d => { snoozed[d.id] = Date.now() + SNOOZE; G.arrivalSeen(); G.render(); });

  // ⚡ Optimize route (only when tapped; set times are ignored). Pre-replay build (owner, 1 Dec 2026): by drive TIME on the
  // roads — Google's table of drive times and road distances for the day's stops (kept on the phone) — and the result line
  // shows road kilometres and minutes. No key, no signal or Google out of reach: straight-line distances, and the line says so.
  // The order logic is unchanged: nearest next stop, then 2-opt swaps while they shorten the day, counting the way to the End.
  // Finished stops keep their place at the top; stops without a saved location go last.
  const pathCost = (start, pts, end, cost) => { let c = 0, cur = start; pts.forEach(p => { if (cur) c += cost(cur, p); cur = p; }); if (end && cur) c += cost(cur, end); return c; };
  // The order (replay Day 3, owner 10 Dec): several starting orders — the nearest next stop from the start, the same from
  // each stop taken first, and the order on screen — each improved by 2-opt (reverse a stretch) and by moving one stop to
  // another place, while either shortens the day. The quickest wins; the order on screen wins a tie, so an order is never
  // replaced by one that is not quicker. Drive times are often lopsided (avoiding tolls, one-way streets): the move-one-stop
  // step and the extra starts are what keep such a day from zig-zagging.
  function bestOrder(start, pts, end, cost = dist, keep = false) {
    const n = pts.length; if (n < 2) return pts.map((_, i) => i);
    const total = o => pathCost(start, o.map(i => pts[i]), end, cost);
    const nn = first => { const left = pts.map((_, i) => i), o = []; let cur = first == null ? start : pts[first];
      if (first != null) { o.push(first); left.splice(left.indexOf(first), 1); }
      while (left.length) { left.sort((a, b) => cost(cur, pts[a]) - cost(cur, pts[b])); const k = left.shift(); o.push(k); cur = pts[k]; }
      return o; };
    const improve = o => { let best = total(o), improved = true, guard = 0;
      while (improved && guard++ < 100) { improved = false;
        for (let a = 0; a < n - 1; a++) for (let b = a + 1; b < n; b++) {   // 2-opt: reverse o[a..b]
          const t = o.slice(0, a).concat(o.slice(a, b + 1).reverse(), o.slice(b + 1)), c = total(t);
          if (c < best - 1e-9) { o = t; best = c; improved = true; } }
        for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {   // move one stop: o[a] taken out, put back at place b
          if (a === b) continue;
          const t = o.slice(); const [x] = t.splice(a, 1); t.splice(b, 0, x); const c = total(t);
          if (c < best - 1e-9) { o = t; best = c; improved = true; } } }
      return o; };
    const here = pts.map((_, i) => i);
    const seeds = (keep ? [here] : []).concat(start ? [nn(null)] : [], pts.map((_, i) => nn(i)));
    let best = null, bestCost = Infinity;
    seeds.forEach(sd => { const o = improve(sd), c = total(o); if (c < bestCost - 1e-9) { best = o; bestCost = c; } });
    return best;
  }
  G.routeBestOrder = bestOrder;   // for tests
  const km = x => (x < 10 ? x.toFixed(1) : String(Math.round(x)));
  const mins = sec => { const m = Math.round(sec / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`; };
  // What the day was last optimized for (replay Day 3, owner 10 Dec): the day, the toll box, where it starts and ends — kept on
  // each stop Optimize put in order (v.optWith), so it travels with the visits. A stop added to the route since, a toll box
  // ticked or a start or end place changed leaves a to-do stop without it: the Optimize button lights up. Removing a stop,
  // moving one by hand, completing or skipping one change nothing here.
  // A start or end is compared by the place itself, not by how it was chosen (replay Day 13): Home, the yard, "same as start"
  // or a typed address at the same spot are one place. The older form (with the kind) is still accepted, so routes optimized
  // before 15 Dec do not all light up at once.
  const endKey = e => !e ? '-' : e.here ? 'here' : `${(+e.lat || 0).toFixed(4)},${(+e.lng || 0).toFixed(4)}`;
  const endKeyWas = e => !e ? '-' : e.here ? 'here' : `${e.kind}:${(+e.lat || 0).toFixed(4)},${(+e.lng || 0).toFixed(4)}`;
  const keyOf = (day, k) => { const E = G.routeEnds(); return G.optMark(`${day}|${G.db().settings.avoidTolls ? 'tolls-off' : ''}|${k(E.start)}|${k(E.end)}`); };
  // kept on the visits as a short fingerprint only — never the places' coordinates (replay Day 4: the owner's home among them)
  G.optKey = day => keyOf(day, endKey);
  // Not judged until this person's own settings (start, end, tolls) have been read after a reload or sign-in.
  G.routeNeedsOpt = day => { if (G.personSettled && !G.personSettled()) return false;
    const k = G.optKey(day), was = keyOf(day, endKeyWas); return routeParts(G.visitsOn(day)).route.filter(v => v.status === 'scheduled').some(v => v.optWith !== k && v.optWith !== was); };
  // the route as it stands (its stops in order, and what it is optimized for): the Optimize message shows only while unchanged
  const routeSig = day => routeParts(G.visitsOn(day)).route.map(v => v.id + (v.status === 'scheduled' ? '' : '✓')).join(',') + '|' + G.optKey(day);
  G.act('optimizeRoute', async () => {
    const day = G.state.day || G.today(), { route } = routeParts(G.visitsOn(day));
    // finished stops first, in the order they were done (the path driven; replay Day 4), then the skipped ones as they were
    const fin = route.filter(v => v.status === 'done').sort((a, b) => (+a.doneAt || 0) - (+b.doneAt || 0)), skp = route.filter(v => v.status !== 'scheduled' && v.status !== 'done');
    const done = fin.concat(skp), todo = route.filter(v => v.status === 'scheduled');
    const withPt = todo.filter(visitPoint), without = todo.filter(v => !visitPoint(v));
    if (!withPt.length) { G.fb('optimizeRoute:', 'fail', 'Cannot optimize', { why: 'These stops have no saved location yet. On each property, pick the address from the suggestions (or tap "Save GPS" there), then try again.' }); return; }
    if (G.fbBusyNow('optimizeRoute:')) return;
    const endBusy = G.fbBusy('optimizeRoute:', 'Optimizing…');   // a real wait (drive times): it takes no second tap
    const E = G.routeEnds();
    let here = null; if ((E.start && E.start.here) || (E.end && E.end.here)) { try { here = await G.here(); } catch (e) { here = null; } }
    let start = E.start && E.start.here ? here : endPoint(E.start);
    const lastDone = fin.filter(visitPoint).pop();   // the stop done last: where the crew is
    if (lastDone && !(E.start && E.start.here && here)) start = visitPoint(lastDone);   // part of the day done: carry on from the last stop
    const end = E.end ? (E.end.here ? here : endPoint(E.end)) : null;
    const pts = withPt.map(visitPoint);
    // every point the day's drive can touch, numbered for the table: start, the stops, end
    const all = [start, ...pts, end].filter(Boolean).map((p, i) => ({ lat: p.lat, lng: p.lng, _i: i }));
    const S0 = start ? all[0] : null, P = all.slice(start ? 1 : 0, (start ? 1 : 0) + pts.length), E0 = end ? all[all.length - 1] : null;
    let tbl = null, why = null;
    if (pts.length > 1 || S0 || E0) { G.toast('Getting drive times…'); try { tbl = await G.roadTable(day, all); } catch (e) { why = e; } }
    const cost = tbl ? (a, b) => tbl.sec[a._i][b._i] : dist;
    const o = bestOrder(S0, P, E0, cost, true), now = pathCost(S0, o.map(i => P[i]), E0, cost), was = pathCost(S0, P, E0, cost);
    const better = now < was - (tbl ? 1 : 0.001);   // at least a second (by road) or a metre (straight line) quicker
    const keyNow = G.optKey(day);
    const newOrder = done.concat((better ? o : P.map((_, i) => i)).map(i => withPt[i]), without);
    newOrder.forEach((v, i) => { G.setOrder(v, i); v.optWith = keyNow; }); numberDay(newOrder);   // Optimize numbers the day again (each stop its place)
    const n = `${withPt.length} stop${withPt.length > 1 ? 's' : ''}`, extra = `${!start ? ' · start not known, so the best first stop was chosen' : ''}${without.length ? ` · ${without.length} without a location at the end` : ''}`;
    const tolls = G.db().settings.avoidTolls ? ' · avoiding toll roads' : '';
    // The message reports only the change; the day's figure is the Road line (one figure, replay Day 3).
    let text;
    if (tbl) text = better ? `Reordered ${n} by drive time: saves ${was - now < 60 ? 'under a minute' : 'about ' + mins(was - now)}${tolls}${extra}`
      : `No quicker order found by drive time for these ${n}: the order stays${tolls}${extra}`;
    else text = better ? `Reordered ${n}: about ${km(was - now)} km shorter in a straight line · not by road: ${G.mapsWhy(why) || 'no road table'}${extra}`
      : `No shorter order found in a straight line for these ${n}: the order stays · not by road: ${G.mapsWhy(why) || 'no road table'}${extra}`;
    G.state.optMsg = { day, text, road: !!tbl, sig: routeSig(day) };
    G.save(); G.render(); endBusy('ok');
  });
  G.act('autoRoute', () => G.actions.optimizeRoute({}));   // older button name
  // ---------- where the day starts and ends ----------
  // settings.routeStart / routeEnd: { kind, address, lat, lng }; the home address (the person's own, settings.places.home) and
  // the yard (the business's, settings.yard: the account rule, 14 Dec; a device's own yard from before is the fallback).
  // Start: here (current location, the default) · home · yard · other. End: none (last stop, the
  // default) · start (back to where you started) · home · yard · other.
  const PLACE = { here: '📍 Current location', home: '🏠 Home', yard: '🏗 Yard', other: '📌 Other address', none: '— Last stop', start: '↩ Back to start' };
  const placesOf = S => ({ home: (S.places || {}).home, yard: S.yard || (S.places || {}).yard });
  // A device whose own yard differs from the business's is told once, in the Start/End sheet (audit, 15 Dec): never in silence.
  const sameAddr = (a, b) => String((a || {}).address || '').trim().toLowerCase() === String((b || {}).address || '').trim().toLowerCase();
  const yardNote = S => { const own = (S.places || {}).yard; if (!own || !S.yard || sameAddr(own, S.yard) || (S.places || {}).yardTold) return '';
    S.places = Object.assign({}, S.places, { yardTold: true }); G.save();
    return `<p class="small gold-t">This phone had its own yard, ${h(own.address || '')}. The business's yard, ${h(S.yard.address || '')}, is used.</p>`; };
  G.sameAddr = sameAddr;
  G.routeEnds = () => {
    const S = G.db().settings, pl = placesOf(S);
    const res = (e, which) => {
      e = e || { kind: which === 'start' ? 'here' : 'none' };
      if (e.kind === 'none') return null;
      if (e.kind === 'here') return { kind: 'here', label: PLACE.here, here: true };
      if (e.kind === 'start') { const s = res(S.routeStart, 'start'); return s ? Object.assign({}, s, { kind: 'start', label: PLACE.start + (s.address ? ' · ' + s.address : '') }) : null; }
      const src = e.kind === 'other' ? e : (pl[e.kind] || {});
      return { kind: e.kind, label: PLACE[e.kind] + (src.address ? ' · ' + src.address : ' (add an address)'), address: src.address || '', lat: src.lat, lng: src.lng };
    };
    return { start: res(S.routeStart, 'start'), end: res(S.routeEnd, 'end') };
  };
  const endPoint = e => e && !e.here && e.lat ? { lat: e.lat, lng: e.lng } : null;
  const endWhere = e => e && !e.here ? (e.lat ? `${e.lat},${e.lng}` : e.address || '') : '';
  function routeUrl(vs) {
    // Written addresses (Google finds the exact house); a map spot only when there is no address (N13).
    const stops = vs.filter(v => v.status === 'scheduled').map(v => { const j = G.get('jobs', v.jobId), p = j && G.property(j.propertyId), a = j ? G.addressOf(j.propertyId, j.customerId) : ''; return String(a || '').trim() || (p && p.lat ? `${p.lat},${p.lng}` : ''); }).filter(Boolean);
    if (!stops.length) return '';
    const E = G.routeEnds(), from = endWhere(E.start), to = endWhere(E.end);
    // With an end set, every stop is a waypoint; without one the last stop is where you finish.
    const dest = to || stops[stops.length - 1], way = to ? stops : stops.slice(0, -1);
    return 'https://www.google.com/maps/dir/?api=1&travelmode=driving' + (from ? '&origin=' + encodeURIComponent(from) : '') + '&destination=' + encodeURIComponent(dest) + (way.length ? '&waypoints=' + encodeURIComponent(way.join('|')) : '');
  }

  // ---------- schedule ----------
  // Pre-replay build (owner, 1 Dec 2026): Day / Week / Month sit in the green header bar; one row below it — ‹ the shown day ›
  // in every view (the arrows step a day, a week or a month, following the view; the label opens the calendar for big jumps,
  // with Today inside it). No week strip, no repeated date line; the Route bar runs the full width with the stops count.
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // "Today · Fri, Nov 27" on today, "Sun, Nov 29" on any other day (fixed English names: the same on every phone).
  G.dayLabel = d => { const x = G.parse(d); return (d === G.today() ? 'Today · ' : '') + `${WD[x.getDay()]}, ${MO[x.getMonth()]} ${x.getDate()}`; };
  const visitsCount = () => G.dayVisitCount();
  V.schedule = {
    title: 'Schedule', tab: 'schedule',
    head() {
      const mode = G.state.tab.sched || 'day';
      return `<div class="head-seg" role="group" aria-label="View">${[['day', 'Day'], ['week', 'Week'], ['month', 'Month']].map(([k, t]) => `<button class="${mode === k ? 'on' : ''}" data-act="tab" data-key="sched" data-val="${k}" aria-pressed="${mode === k}">${t}</button>`).join('')}</div>`;
    },
    render() {
      const day = G.state.day || (G.state.day = G.today());
      const mode = G.state.tab.sched || 'day';
      // One source for both Month styles: the visits that count on a day (not skipped, job not cancelled).
      const onDay = G.dayVisits(), counts = G.dayVisitCount(onDay);
      const missed = G.all('visits').filter(v => v.status === 'scheduled' && v.date < G.today() && (G.get('jobs', v.jobId) || {}).status === 'active').sort((a, b) => a.date.localeCompare(b.date));
      const step = mode === 'month' ? 'a month' : mode === 'week' ? 'a week' : 'a day';
      const nav = `<div class="sched-nav"><button class="nav-arrow" data-act="schedStep" data-val="-1" aria-label="Back ${step}">‹</button>
        <button class="sched-date" data-act="schedCal" aria-label="Pick a date">${h(G.dayLabel(day))}</button>
        <button class="nav-arrow" data-act="schedStep" data-val="1" aria-label="Forward ${step}">›</button></div>`;
      const missedOpen = G.state.filter.missed === 'open'; G.state.filter.missed = '';
      const missedHtml = missed.length ? `<details class="card warn-card" data-key="missed" ${missedOpen ? 'open' : ''}><summary><b>⚠ ${missed.length} past visit${missed.length > 1 ? 's' : ''} not completed</b></summary>${G.visitRows(missed, { date: true })}</details>` : '';
      if (mode === 'month') {
        const m = day.slice(0, 7), first = m + '-01', startGrid = G.addDays(first, -((G.dow(first) + 6) % 7));
        const cells = Array.from({ length: 42 }, (_, i) => G.addDays(startGrid, i));
        if (G.db().settings.monthViewStyle === 'dense') return nav + missedHtml + monthDense({ m, first, cells, day, onDay });
        return `${nav}<div class="month-grid">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => `<div class="mh">${d}</div>`).join('')}
          ${cells.map(d => `<button class="mc ${d.slice(0, 7) !== m ? 'other' : ''} ${d === G.today() ? 'today' : ''} ${d === day ? 'on' : ''}" data-act="schedPickDay" data-val="${d}"><span>${G.parse(d).getDate()}</span>${counts[d] ? `<i>${counts[d]}</i>` : ''}</button>`).join('')}</div>
          ${missedHtml}${G.visitRows(G.doneLast(G.visitsOn(day)), { empty: 'No visits.', money: 'unpaid' })}`;
      }
      let body;
      if (mode === 'day') body = scheduleDay(day);
      else {
        const start = G.addDays(day, -((G.dow(day) + 6) % 7));
        // the week's days, each under its own heading (the one place a day needs its name)
        body = Array.from({ length: 7 }, (_, i) => G.addDays(start, i)).map(d => { const vs = G.visitsOn(d); return `<div class="section-h"><h2>${h(fmtDate(d))}</h2><span class="small muted">${G.dayHead(vs)}</span></div>${vs.length ? G.visitRows(G.doneLast(vs), { money: 'unpaid' }) : ''}`; }).join('');
      }
      return `${G.arrivalBar()}${nav}${missedHtml}${body}`;
    },
    after(root) {
      // Dense month keeps the sideways position you left it at.
      const sc = root.querySelector('#mdScroll');
      if (sc) { sc.scrollLeft = G.state.mdX || 0; sc.addEventListener('scroll', () => { G.state.mdX = sc.scrollLeft; }, { passive: true }); if (G.wireMonthDrag) G.wireMonthDrag(sc); }
    }
  };
  // The arrows follow the view: a day, a week (7 days) or a month.
  G.act('schedStep', d => { const mode = G.state.tab.sched || 'day', k = +d.val, day = G.state.day || G.today();
    G.state.day = mode === 'month' ? G.addMonths(day, k) : G.addDays(day, mode === 'week' ? 7 * k : k);   // a month on: the same date, or the month's last
    G.render(); });
  // The calendar: a month at a time, each day's load as a count, a Today button inside; picking a day keeps the view.
  G.act('schedCal', () => { let m = (G.state.day || G.today()).slice(0, 7); const n = visitsCount();
    const draw = () => { const first = m + '-01', startGrid = G.addDays(first, -((G.dow(first) + 6) % 7)), day = G.state.day || G.today();
      const cells = Array.from({ length: 42 }, (_, i) => G.addDays(startGrid, i));
      return `<div class="cal-head"><button type="button" class="nav-arrow" data-cal="-1" aria-label="Month before">‹</button><b>${MO[+m.slice(5) - 1]} ${m.slice(0, 4)}</b><button type="button" class="nav-arrow" data-cal="1" aria-label="Next month">›</button></div>
        <div class="cal-grid">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => `<div class="mh">${d}</div>`).join('')}
        ${cells.map(d => `<button type="button" class="cal-d ${d.slice(0, 7) !== m ? 'other' : ''} ${d === G.today() ? 'today' : ''} ${d === day ? 'on' : ''}" data-day="${d}" aria-label="${h(G.dayLabel(d))}${n[d] ? ', ' + n[d] + ' visit' + (n[d] > 1 ? 's' : '') : ''}"><span>${G.parse(d).getDate()}</span>${n[d] ? `<i>${n[d]}</i>` : ''}</button>`).join('')}</div>`; };
    const s = G.openSheet(`<h2>Go to a date</h2><div id="calBox">${draw()}</div><div class="actions"><button type="button" class="btn" data-day="${G.today()}" id="calToday">Today</button><button type="button" class="btn alt" data-act="close">Close</button></div>`);
    s.addEventListener('click', e => { const b = e.target.closest('[data-cal],[data-day]'); if (!b) return;
      if (b.dataset.cal) { m = G.addMonths(m + '-01', +b.dataset.cal).slice(0, 7); s.querySelector('#calBox').innerHTML = draw(); return; }
      G.state.day = b.dataset.day; G.closeSheet(); G.render(); });
  });
  // Dense month: every day lists its jobs (customer name), seven columns that scroll sideways together.
  function monthDense({ m, first, cells, day, onDay }) {
    const W = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const lastRow = cells.slice(35).every(d => d.slice(0, 7) !== m) ? 35 : 42;   // drop an empty 6th week
    const entry = v => { const j = G.get('jobs', v.jobId) || {}, c = G.customer(j.customerId), done = v.status === 'done';
      return `<a class="md-e ${done ? 'done' : ''} st-${G.visitState(v)}" href="#/visit/${v.id}" draggable="false" data-id="${v.id}" data-status="${v.status}" title="${h(c.name + (j.title ? ' · ' + j.title : ''))}"><span class="md-i" aria-hidden="true">${done ? '✓' : '🔧'}</span><span class="md-n">${h(c.name)}</span></a>`; };
    const sortT = vs => vs.slice().sort((a, b) => (G.ord(a) == null ? 1e9 : G.ord(a)) - (G.ord(b) == null ? 1e9 : G.ord(b)) || (a.time || '99').localeCompare(b.time || '99'));
    return `<div class="md-scroll" id="mdScroll"><div class="md-grid">
        ${W.map(w => `<div class="md-h">${w}</div>`).join('')}
        ${cells.slice(0, lastRow).map(d => { const vs = sortT(onDay[d] || []);
          return `<div class="md-c ${d.slice(0, 7) !== m ? 'other' : ''} ${d === G.today() ? 'today' : ''} ${d === day ? 'on' : ''}" data-date="${d}">
            <button class="md-d" data-act="schedSelDay" data-val="${d}" aria-label="${h(fmtDate(d))}${vs.length ? ', ' + vs.length + ' job' + (vs.length > 1 ? 's' : '') : ''}">${G.parse(d).getDate()}</button>
            ${vs.map(entry).join('')}</div>`; }).join('')}
      </div></div>
      <p class="small muted center">Slide sideways to see every day · tap a name to open the job</p>`;
  }
  // ---------- Month: press and hold a visit, slide it to another day (pre-replay build, owner 1 Dec 2026) ----------
  // Held after a still press (HOLD ms); the day under the finger is the drop day (highlighted); near an edge the month view
  // slides (sideways, or the page up and down) and the visit stays held; the view's own sideways slide is locked meanwhile.
  // A plain tap still opens the visit; a release off the grid, or on the visit's own day, changes nothing. One visit at a time.
  const HOLD = 450, EDGE = 44, STEP = 14;
  G.wireMonthDrag = sc => {
    if (sc._drag) return; sc._drag = true;
    let held = null, last = null, raf = 0, eat = false;
    const cellAt = (x, y) => { const el = document.elementFromPoint(x, y), c = el && el.closest('.md-c'); return c && sc.contains(c) ? c : null; };
    const mark = c => { sc.querySelectorAll('.md-drop').forEach(x => { if (x !== c) x.classList.remove('md-drop'); }); if (c) c.classList.add('md-drop'); held.cell = c; };
    const tick = () => { if (!held || !last) return;
      const r = sc.getBoundingClientRect();
      if (last.x < r.left + EDGE) sc.scrollLeft -= STEP; else if (last.x > r.right - EDGE) sc.scrollLeft += STEP;
      if (last.y < EDGE + 56) window.scrollBy(0, -STEP); else if (last.y > window.innerHeight - EDGE - 64) window.scrollBy(0, STEP);
      held.ghost.style.transform = `translate(${last.x - 40}px, ${last.y - 16}px)`;
      mark(cellAt(last.x, last.y)); raf = requestAnimationFrame(tick); };
    const pick = (a, x, y) => {
      held = { id: a.dataset.id, a, cell: null, ghost: a.cloneNode(true) };
      held.ghost.className += ' md-ghost'; held.ghost.removeAttribute('href'); document.body.appendChild(held.ghost);
      a.classList.add('md-held'); sc.classList.add('md-locked'); document.body.classList.add('md-dragging');
      if (navigator.vibrate) try { navigator.vibrate(15); } catch (e) { /* none */ }
      last = { x, y }; raf = requestAnimationFrame(tick);
    };
    const drop = () => { if (!held) return; cancelAnimationFrame(raf);
      const { id, a, cell, ghost } = held; held = null; ghost.remove(); a.classList.remove('md-held'); sc.classList.remove('md-locked'); document.body.classList.remove('md-dragging');
      sc.querySelectorAll('.md-drop').forEach(x => x.classList.remove('md-drop'));
      eat = true; setTimeout(() => { eat = false; }, 400);   // the click that follows a hold never opens the visit
      if (cell && cell.dataset.date) G.monthDrop(id, cell.dataset.date); };
    sc.addEventListener('pointerdown', e => {
      const a = e.target.closest('.md-e'); if (!a || a.dataset.status !== 'scheduled' || e.button > 0) return;
      const sx = e.clientX, sy = e.clientY;
      const timer = setTimeout(() => pick(a, last ? last.x : sx, last ? last.y : sy), HOLD);
      last = { x: sx, y: sy };
      const move = ev => { last = { x: ev.clientX, y: ev.clientY }; if (!held && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 8) { clearTimeout(timer); off(); } };
      const up = () => { clearTimeout(timer); off(); drop(); };
      const off = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    });
    // while a visit is held: no scrolling by the finger (the edges slide the view instead), no long-press menu, no open on release
    sc.addEventListener('touchmove', e => { if (held) e.preventDefault(); }, { passive: false });
    sc.addEventListener('contextmenu', e => { if (e.target.closest('.md-e')) e.preventDefault(); });
    sc.addEventListener('click', e => { if (eat && e.target.closest('.md-e')) { e.preventDefault(); e.stopPropagation(); } }, true);
  };
  // A drop on another day: a one-off job's visit moves; a repeating job's asks — only this visit, or all following too.
  G.monthDrop = (id, date) => {
    const v = G.get('visits', id); if (!v || v.status !== 'scheduled' || date === v.date) return;
    const j = G.get('jobs', v.jobId) || { rule: {} }, days = G.daysBetween(v.date, date), name = G.customer(j.customerId).name;
    const only = async () => { const r = await G.moveCheck([[v, date]]);   // never two visits of one job on one day (Day 21)
      if (r.stop.length) { G.notMoved(r.stop); return; } if (r.kept.length) return;
      G.undoable(`${name} moved to ${G.dayLabel(date)}`, () => { v.moved = true; if (!v.slot) v.slot = v.date; v.date = date; }); };
    if (!(j.rule && j.rule.freq !== 'none')) { only(); return; }
    const later = G.all('visits').filter(x => x.jobId === j.id && x.status === 'scheduled' && x.date > v.date && x.id !== v.id).length;
    G.openSheet(`<h2>Move to ${h(G.dayLabel(date))}</h2><p class="small muted">${h(name)}${j.title ? ' · ' + h(j.title) : ''} · from ${h(G.dayLabel(v.date))}</p>
      <div class="actions col"><button class="btn" id="mdOnly">Only this visit</button>
      <button class="btn alt" id="mdAll">Also move all following visits${later ? ` (${later} more)` : ''}</button>
      <button class="btn alt" data-act="close">Cancel</button></div>`);
    document.getElementById('mdOnly').onclick = () => { G.closeSheet(); only(); };
    document.getElementById('mdAll').onclick = async () => { G.closeSheet();
      const r = await G.moveCheck(seriesMoves(j, v.date, days)); if (r.stop.length) { G.notMoved(r.stop); return; } if (r.kept.length) return;
      G.undoable(`This and ${later} following visit${later === 1 ? '' : 's'} moved ${days > 0 ? '+' : ''}${days} day${Math.abs(days) === 1 ? '' : 's'}`, () => G.pushOut(j, v.date, days)); };
  };
  // Pick a date without leaving Month (dense style).
  G.act('schedSelDay', d => { G.state.day = d.val; G.render(); });
  G.act('schedDay', d => { G.state.day = d.val; G.render(); });
  G.act('schedPickDay', d => { G.state.day = d.val; G.state.tab.sched = 'day'; G.render(); });
  G.act('schedShift', d => { G.state.day = G.addDays(G.state.day || G.today(), +d.val); G.render(); });
  G.act('schedMonth', d => { G.state.day = G.addMonths((G.state.day || G.today()).slice(0, 7) + '-01', +d.val); G.render(); });
  // ---------- route (driving) ----------
  // Schedule › Day is the day's plan (a plain list). The Route screen is for driving: Optimize, the drive
  // order, start / end, the map and the Google Maps button. Opened from Schedule › Day and from Today.
  function scheduleDay(day) {
    // The Route bar (owner, 16 Dec, after the pictures): "N left of M" counts the route's own stops (skipped ones out); then
    // those not in the route still to do (new ones, ones taken off it), then the day's skipped visits — so the parts add up to
    // the whole day and a stop taken off and then skipped is named once, as skipped: "Route · 5 left of 5 · 2 not in route ·
    // 1 skipped" (the day's count, 7, is on Today and the week). "all done" only once those not in the route are done too
    // (replay Day 13: "all 37 done" with 6 waiting); every visit skipped: "all 4 skipped" ("1 skipped" for one visit). Each
    // part kept whole: a long bar wraps only after a dot. No price in the route line.
    const vs = G.visitsOn(day), { inRoute, waiting } = dayCount(vs), n = inRoute.length, left = inRoute.filter(v => v.status === 'scheduled').length;
    // the day it counts, named when it is not today (replay Day 4: "25 left" read as today's while today was all done)
    const routeTxt = G.dotLine(['Route', day === G.today() ? '' : G.fmtShort(day),
      G.allSkipped(vs) ? G.allSkippedText(G.skippedIn(vs)) : n ? (left || waiting ? `${left} left of ${n}` : `all ${n} done`) : waiting ? '' : 'all done',
      waiting ? `${waiting} not in route` : '', G.skippedIn(vs) && !G.allSkipped(vs) ? `${G.skippedIn(vs)} skipped` : '']);
    // "Select all N to do" (replay Day 3, owner 10 Dec): ticks the day's visits still to do, for the existing Reschedule
    const todo = vs.filter(v => v.status === 'scheduled'), allOn = todo.length && todo.every(v => G.ticked.has(v.id));
    const selAll = todo.length > 1 && !(G.crewMode && G.crewMode()) ? `<p class="sel-all"><a href="#" data-act="selDay" data-val="${day}">${allOn ? 'Clear selection' : `Select all ${todo.length} to do`}</a></p>` : '';
    return `${vs.length ? `<button class="route-bar-slim" data-act="openRoute" data-val="${day}">${routeTxt}</button>` : ''}
      ${selAll}${G.visitRows(G.doneLast(vs), { empty: 'Nothing scheduled this day.', money: 'unpaid' })}`;
  }
  G.act('openRoute', d => { G.state.day = d.val || G.today(); G.go('#/route'); });
  V.route = {
    title: 'Route', tab: 'schedule',
    render() {
      const day = G.state.day || (G.state.day = G.today()), t = G.today();
      return `${G.arrivalBar()}<div class="week-nav"><button class="btn alt" data-act="schedShift" data-val="-1" aria-label="Day before">‹</button><button class="btn alt grow" data-act="schedDay" data-val="${t}">${day === t ? 'Today' : h(fmtDate(day))}</button><button class="btn alt" data-act="schedShift" data-val="1" aria-label="Next day">›</button></div>${routeDay(day)}`;
    },
    after(root) { routeAfter(root); }
  };
  // A stop taken off the route remembers the day it was taken off for (a visit moved to another day is
  // back in that day's route). Once a day has been put in order, anything added later waits too.
  const offRoute = v => v.offRoute && v.offRoute === v.date;
  // What a day's counts cover: every visit but skipped ones (G.countsInDay; owner, 16 Dec: a stop taken off the route counts
  // in the day — Dec 14 left it out); inRoute = the route's own stops that count (the Route bar's "of N", owner's decision
  // of 16 Dec after the pictures); waiting = those under Not in the route, not yet done.
  function dayCount(vs) {
    const counted = vs.filter(G.countsInDay), { route, loose } = routeParts(vs);
    return { counted, inRoute: route.filter(G.countsInDay), waiting: loose.filter(v => v.status === 'scheduled').length };
  }
  G.dayCount = dayCount;
  function routeParts(vs) {
    const ordered = vs.some(v => G.ord(v) != null && !offRoute(v));
    return { route: vs.filter(v => !offRoute(v) && (!ordered || G.ord(v) != null)), loose: vs.filter(v => offRoute(v) || (ordered && G.ord(v) == null)) };
  }
  function routeDay(day) {
    {
      const vs = G.visitsOn(day), { route, loose } = routeParts(vs), todo = route.filter(v => v.status === 'scheduled'), waiting = dayCount(vs).waiting;
      // Beside "N stops left": the value of the stops still to do; once all are done, the day's total (replay Day 1, owner 10 Dec).
      const val = route.reduce((s, v) => s + (v.status === 'skipped' ? 0 : G.visitValue(v)), 0), valLeft = todo.reduce((s, v) => s + G.visitValue(v), 0);
      const url = routeUrl(route);
      const located = route.filter(visitPoint).length;
      // the Optimize message only while the route is as Optimize left it (replay Day 3): a change clears it
      const opt = G.state.optMsg && G.state.optMsg.day === day && G.state.optMsg.sig === routeSig(day) ? G.state.optMsg.text : '';
      const lit = todo.length > 1 && G.routeNeedsOpt(day);
      // the day's one road figure (replay Day 3): shown with the map open or hidden, when Google can be asked
      const roadLine = located > 1 && !G.db().settings.googleOff && G.gkey && G.gkey() ? '<p class="small muted road-line" id="roadLine"></p>' : '';
      // the day line: as the Route bar — the stops left (or All done), those not in the route to do, the day's skipped; every
      // visit skipped: "All 4 skipped" (owner, 16 Dec); a long line wraps only after a dot, the date kept whole
      return `<div id="routeDay"><div class="section-h"><h2>${h(fmtDate(day))}</h2><span class="small muted" id="routeLeft">${G.dotLine(G.allSkipped(vs) ? [G.allSkippedText(G.skippedIn(vs), true)] : [].concat(todo.length ? [`${todo.length} stop${todo.length === 1 ? '' : 's'} left`, valLeft ? G.moneyShort(valLeft) : ''] : route.length && !waiting ? ['All done', val ? G.moneyShort(val) : ''] : ['0 stops left'],
        [waiting ? `${waiting} not in route` : '', G.skippedIn(vs) ? `${G.skippedIn(vs)} skipped` : '']))}</span></div>
        ${url ? `<a class="btn block big-btn" href="${url}" target="_blank" rel="noopener">🗺 Start route in Google Maps</a>` : ''}
        ${!G.show('routeMap') || !located ? '' : !G.db().settings.routeMapOpen
          ? `<button class="map-bar" data-act="mapToggle" aria-label="Show map">${ICON.eye}<span>Map</span></button>`
          : `<div class="map-wrap">
          <div id="routeMap" class="map-box map-preview" data-act="mapFull" role="button" aria-label="Open the map full screen"></div>
          <div class="map-ctl tr"><button class="btn alt sm map-ic" data-act="mapFull" aria-label="Full screen" title="Full screen">${ICON.full}</button></div>
          <div class="map-ctl tl"><button class="btn alt sm map-ic" data-act="mapToggle" aria-label="Hide map" title="Hide map">${ICON.eyeOff}</button></div>
          ${located < route.length ? `<p class="small muted pad-l">${route.length - located} stop${route.length - located > 1 ? 's have' : ' has'} no saved location yet — pick the address from the suggestions on the property, or it is saved the first time you clock in there.</p>` : ''}</div>`}
        ${roadLine}
        ${todo.length > 1 ? `<div class="actions route-bar"><button class="btn ${lit ? 'opt-lit' : 'alt opt-quiet'}" data-act="optimizeRoute" ${lit ? 'title="The route changed since it was last optimized"' : ''}>⚡ Optimize route</button><button class="btn alt" data-act="routeReverse">⇅ Reverse</button></div>
          <label class="checkline toll-line"><input type="checkbox" data-act-change="avoidTolls" ${G.db().settings.avoidTolls ? 'checked' : ''}> Avoid toll roads</label>` : ''}
        ${opt ? `<p class="opt-msg small">${h(opt)}</p>` : ''}
        ${endsRow()}
        ${G.visitRows(route, { empty: vs.length ? 'Every stop is off the route — add them back below.' : 'Nothing scheduled this day.', drag: route.length > 1, handle: false, numbers: true, nums: G.stopNos(route), swipe: true })}
        ${route.length ? `<p class="small muted center">Swipe right to navigate · swipe left to remove${route.length > 1 ? ' · hold to move' : ''}.</p>` : ''}
        ${loose.length ? `<div class="section-h"><h2>Not in the route · ${loose.length}</h2><a href="#" data-act="routeAddAll">Add all</a></div>
          <p class="small muted pad-l">Still in your schedule — ＋ Add puts a stop back at the end of the route.</p>
          ${G.visitRows(loose, { add: true, swipe: 'right' })}` : ''}</div>`;
    }
  }
  function routeAfter(root) {
    root.querySelectorAll('#routeDay .list').forEach(l => G.enableSwipe(l, {
      right: row => G.openOut(row.dataset.nav),
      left: l.querySelector('.swipe-right-only') ? null : row => G.actions.routeRemove({ id: row.dataset.id })
    }));
    const day = G.state.day || G.today(), stops = mapStops(day), line = root.querySelector('#roadLine');
    if (line) roadFigure(day, stops, line);   // with the map open or hidden (replay Day 3)
    const el = root.querySelector('#routeMap'); if (!el) return;
    if (routeMap) { routeMap.remove(); routeMap = null; }
    // the preview: no gestures (the page scrolls over it); one tap opens it full screen
    G.mapView(el, stops, { path: cachedPath(day, stops) }).then(m => { routeMap = m; if (m) roadPathFor(day, stops, m); })
      .catch(e => { el.classList.add('map-off'); el.innerHTML = `<div class="map-why">Map not available: ${h(G.mapsWhy(e))}. Your stops are listed below.</div>`; });
  }
  // The day's stops for the map, in drive order, with S and E when they have a place.
  G._mapStopsFor = day => mapStops(day);   // for the tests
  function mapStops(day) {
    const inRoute = routeParts(G.visitsOn(day)).route, nums = G.stopNos(inRoute);
    const stops = inRoute.map((v, n) => {
      const p = visitPoint(v); if (!p) return null;
      const j = G.get('jobs', v.jobId) || {}, addr = G.addressOf(j.propertyId, j.customerId);
      return { id: v.id, n: nums.get(v.id) || null, lat: p.lat, lng: p.lng, name: G.customer(j.customerId).name, done: v.status !== 'scheduled', driven: v.status === 'done',
        card: { title: G.customer(j.customerId).name, sub: [addr, j.title].filter(Boolean).join(' · '), open: '#/visit/' + v.id, nav: G.mapUrl(addr, G.property(j.propertyId)) } };
    }).filter(Boolean);
    const E = G.routeEnds(), sp = endPoint(E.start), ep = endPoint(E.end);
    if (sp) stops.unshift({ id: '', n: 'S', lat: sp.lat, lng: sp.lng, name: 'Start · ' + E.start.label, end: true });
    if (ep) stops.push({ id: '', n: 'E', lat: ep.lat, lng: ep.lng, name: 'End · ' + E.end.label, end: true });
    return stops;
  }
  // The road path: from the phone if this order was drawn before, else asked once (then kept for the day).
  const cachedPath = (day, stops) => { const P = G.phone().road, D = P && P[day]; if (!D) return null;
    const key = stops.map(s => (+s.lat).toFixed(5) + ',' + (+s.lng).toFixed(5)).join(';') + (G.db().settings.avoidTolls ? '|t' : ''); return D.paths[key] ? D.paths[key].path : null; };
  // The map's drawn road (the same call as the Road line: one per order, kept for the day).
  function roadPathFor(day, stops, m) {
    if (stops.length < 2) return;
    G.roadPath(day, stops).then(r => m.setPath(r.path)).catch(() => {});
  }
  // The Road line (replay Day 3): the day's one figure. The whole day (start, every stop, end) until a stop is done; then
  // "still to drive": from the last done stop on. Its legs come with the same road call as the map's line.
  G.roadLineText = (stops, r, tolls, fromHere) => {
    const legs = r.legs || [], lastDone = stops.map(x => !!x.driven).lastIndexOf(true), allDone = stops.filter(x => !x.end).every(x => x.done);
    const part = lastDone >= 0 && !allDone && legs.length === stops.length - 1;
    const m = part ? legs.slice(lastDone).reduce((a, l) => a + l.m, 0) : r.m, sec = part ? legs.slice(lastDone).reduce((a, l) => a + l.s, 0) : r.s;
    return `Road${part ? ', still to drive' : allDone && lastDone >= 0 ? ', the whole day' : ''}: ${km(m / 1000)} km · about ${mins(sec)} driving, in this order${tolls ? ', avoiding toll roads' : ''}${fromHere && !part ? ' (from the first stop: the start is where you are)' : ''}.`;
  };
  function roadFigure(day, stops, line) {
    if (stops.length < 2) { line.textContent = ''; return; }
    const fromHere = !!(G.routeEnds().start || {}).here;
    G.roadPath(day, stops).then(r => { if (line.isConnected) line.textContent = G.roadLineText(stops, r, G.db().settings.avoidTolls, fromHere); })
      .catch(e => { if (line.isConnected) line.textContent = `No road figure: ${G.mapsWhy(e)}.`; });
  }
  // Full screen: the same stops, interactive, the controls on the map — ✕ where the full-screen button was, Fit, + and −.
  let fullMap = null;
  G.act('mapFull', () => {
    if (document.getElementById('mapFull')) return;
    const day = G.state.day || G.today(), stops = mapStops(day); if (!stops.length) return;
    const box = document.createElement('div'); box.id = 'mapFull'; box.className = 'map-full'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Map');
    box.innerHTML = `<div id="mapFullBox" class="map-full-box"></div>
      <div class="map-ctl tr"><button class="btn alt sm map-ic" data-act="mapExit" aria-label="Exit full screen" title="Exit full screen">${ICON.close}</button></div>
      <div class="map-ctl tl"><button class="btn alt sm map-ic" data-act="mapFit" aria-label="Fit all stops" title="Fit all stops">${ICON.fit}</button></div>
      <div class="map-ctl br col"><button class="btn alt sm map-ic" data-act="mapZoom" data-val="1" aria-label="Zoom in">+</button><button class="btn alt sm map-ic" data-act="mapZoom" data-val="-1" aria-label="Zoom out">−</button></div>`;
    document.body.appendChild(box); document.body.classList.add('noscroll');
    G.mapView(box.querySelector('#mapFullBox'), stops, { full: true, path: cachedPath(day, stops) }).then(m => { fullMap = m; if (m) roadPathFor(day, stops, m); })
      .catch(e => { box.querySelector('#mapFullBox').innerHTML = `<div class="map-why">Map not available: ${h(G.mapsWhy(e))}.</div>`; });
  });
  G.mapExit = () => { const b = document.getElementById('mapFull'); if (!b) return false; if (fullMap) fullMap.remove(); fullMap = null; b.remove(); document.body.classList.remove('noscroll'); return true; };
  G.act('mapExit', () => G.mapExit());
  G.act('mapZoom', d => { if (fullMap) fullMap.zoom(+d.val); });
  G.actChange.avoidTolls = el => { G.db().settings.avoidTolls = el.checked; G.save(); G.toast(el.checked ? 'Avoiding toll roads — tap Optimize to reorder' : 'Toll roads allowed — tap Optimize to reorder'); G.render(); };
  // Line symbols (the app's map controls): full screen — four arrows out to the corners; exit — ✕ in the same corner; Fit —
  // four corner brackets; Hide map — an eye with a line through it; Show map — a plain eye.
  const svg = d => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICON = {
    full: svg('<path d="M4 9V4h5M4 4l6 6M20 9V4h-5M20 4l-6 6M4 15v5h5M4 20l6-6M20 15v5h-5M20 20l-6-6"/>'),
    close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
    fit: svg('<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>'),
    eye: svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
    eyeOff: svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M4 4l16 16"/>')
  };
  G.MAP_ICON = ICON;
  let routeMap = null;
  // Start and End in one compact row (Sunday pack, 14 Dec): "Start 🏠 Home → End 🏗 Yard", tap either to change it.
  const endsRow = () => { const E = G.routeEnds(), part = (which, e) => { const t = e ? e.label : PLACE.none;
      return `<button type="button" class="route-end" data-act="routeEnds" data-which="${which}" title="${h(t)}"><b>${which === 'start' ? 'Start' : 'End'}</b> ${h(t)}</button>`; };
    return `<div class="route-ends">${part('start', E.start)}<span class="muted" aria-hidden="true">→</span>${part('end', E.end)}</div>`; };
  G.act('routeEnds', d => {
    const S = G.db().settings, pl = placesOf(S), which = d.which, yardOk = G.can('settings'), cur = (which === 'start' ? S.routeStart : S.routeEnd) || { kind: which === 'start' ? 'here' : 'none' };
    const kinds = which === 'start' ? ['here', 'home', 'yard', 'other'] : ['none', 'start', 'home', 'yard', 'other'];
    G.openSheet(`<h2>${which === 'start' ? 'Where the day starts' : 'Where the day ends'}</h2><form>
      ${kinds.map(k => `<label class="checkline"><input type="radio" name="kind" value="${k}" ${cur.kind === k ? 'checked' : ''}> ${PLACE[k]}</label>`).join('')}
      ${G.fld('Home address', 'home', (pl.home || {}).address || '', 'text', 'data-addr placeholder="Your home address"')}
      ${yardOk ? G.fld('Yard address', 'yard', (pl.yard || {}).address || '', 'text', 'data-addr placeholder="Where the equipment is kept"')
        : `<p class="small"><b>Yard:</b> ${h((pl.yard || {}).address || 'not set yet')} <span class="muted">(${S.yard ? "the business's, set by the owner" : "this phone's own, until the owner sets the business's"})</span></p>`}
      ${yardNote(S)}
      ${G.fld('Other address', 'other', cur.kind === 'other' ? cur.address || '' : '', 'text', 'data-addr placeholder="Dump, supplier, …"')}
      <p class="small muted">Used for the Google Maps route, the order by GPS, and S / E on the map. Home and Yard are remembered for both start and end.</p>
      ${G.formEnd('Save')}</form>`, fd => {
      const f = document.querySelector('#sheet form'), loc = (name, old) => { const el = f[name], a = el.value.trim(); if (!a) return null;
        if (el.dataset.lat) return { address: a, lat: +(+el.dataset.lat).toFixed(6), lng: +(+el.dataset.lng).toFixed(6) };
        return old && old.address === a ? old : { address: a }; };
      S.places = Object.assign({}, S.places, { home: loc('home', pl.home) });   // the home address is the person's own (this device's own yard, if any, kept)
      if (yardOk) { const y = loc('yard', pl.yard); if (y) S.yard = y; else delete S.yard; }
      const k = fd.get('kind') || cur.kind, e = { kind: k };
      if (k === 'other') Object.assign(e, loc('other', cur.kind === 'other' ? cur : null) || {});
      if (which === 'start') S.routeStart = e; else S.routeEnd = e;
      [S.places.home, yardOk ? S.yard : null, k === 'other' ? e : null].forEach(o => { if (o && o.address && !o.lat) G.placeLater(o); });   // typed: looked up in the background
      G.save(); G.render();
    });
    document.querySelectorAll('#sheet [data-addr]').forEach(el => G.wireAddress(el));
  });
  const lastOrder = day => Math.max(-1, ...routeParts(G.visitsOn(day)).route.map(v => (G.ord(v) == null ? -1 : G.ord(v))));
  G.act('routeAdd', d => {
    const v = G.get('visits', d.id); if (!v) return;
    const n = lastOrder(v.date) + 1; delete v.offRoute; delete v.optWith; G.setOrder(v, n); G.save(); G.render();   // added: Optimize lights up (replay Day 3)
  });
  G.act('routeAddAll', () => {
    const day = G.state.day || G.today();
    const loose = routeParts(G.visitsOn(day)).loose;
    if (!loose.length) return;
    let n = lastOrder(day);
    loose.forEach(v => { delete v.offRoute; delete v.optWith; G.setOrder(v, ++n); }); G.save(); G.render();
  });
  // Remove: the stop leaves the drive (not sent to Google Maps, no number) but stays in the schedule.
  G.act('routeRemove', d => {
    const v = G.get('visits', d.id); if (!v) return;
    const { route } = routeParts(G.visitsOn(v.date));
    route.forEach((x, i) => { G.setOrder(x, i); });   // keep the order of the stops that stay
    v.offRoute = v.date; v.order = null; delete v.orderDay; delete v.stopNo; delete v.stopDay; G.save(); G.render();   // taken off: its number goes with it
  });
  // The map is shown only when asked for (most days are familiar streets); the choice is remembered.
  G.act('mapToggle', () => { const S = G.db().settings; S.routeMapOpen = !S.routeMapOpen; G.save(); G.render(); });
  G.act('mapFit', () => { const m = fullMap || routeMap; if (m) m.fit(); });
  // Reverse the drive order — the end of the day becomes the start.
  G.act('routeReverse', () => {
    const vs = routeParts(G.visitsOn(G.state.day || G.today())).route;
    if (vs.length < 2) return;
    G.undoable('Route reversed', () => { const ids = vs.map(v => v.id).reverse(); ids.forEach((id, i) => { const v = G.get('visits', id); if (v) G.setOrder(v, i); }); numberDay(ids.map(id => G.get('visits', id)).filter(Boolean)); });
  });
})(window.G);

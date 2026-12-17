/* Garuda CRM — Today, invoices, to-invoice, payments, expenses, reports. */
(function (G) {
  'use strict';
  const { h, money, fmtDate, badge, r2 } = G;
  const V = G.views = G.views || {};

  // ---------- shared rows ----------
  // In the invoice list the number comes first, without "#" (owner, 13 Dec): "82 · Customer"; "Draft · Customer".
  G.listNo = d => d && d.num ? String(d.num) : G.docNo(d);
  G.invoiceRows = (list, opt = {}) => `<div class="list">${list.map(i => {
    const s = G.invStatus(i), bal = G.balanceOf(i), tot = G.calcDoc(i).total, open = G.isOpenInv(i);
    // On the customer's own page (owner, 7 Dec): the date, the number, what it was for and when, the amount, the status.
    if (opt.cust) { const sv = G.invServices(i);
      return `<a class="row" href="#/invoice/${i.id}"><div class="main"><b>${h(G.fmtDateY(i.issued))} · ${G.docNo(i)}</b>${sv ? `<small>${h(sv)}</small>` : ''}</div>
      <div class="right"><div class="amt t-${G.invTone(i)}">${money(open ? bal : tot)}</div>${G.invBadge(i)}</div></a>`; }
    return `<a class="row" href="#/invoice/${i.id}"><div class="main"><b>${h(G.listNo(i))} · ${h(G.customer(i.customerId).name)}</b>
      <small>${h(fmtDate(i.issued))}${s === 'overdue' ? ` · <span class="red-t">${G.nDays(G.daysOverdue(i))} overdue</span>` : ''}${open && G.customerCredit(i.customerId) > 0 ? ` · <span class="credit-chip">💳 ${money(G.customerCredit(i.customerId))} credit</span>` : ''}${i.sentAt && open ? ' · sent ' + h(G.fmtShort(i.sentAt)) : ''}</small></div>
      <div class="right"><div class="amt t-${G.invTone(i)}">${money(open ? bal : tot)}</div>${G.invBadge(i)}</div></a>`;
  }).join('')}</div>`;
  G.paymentRows = list => `<div class="list">${list.map(p => { const inv = G.get('invoices', p.invoiceId);
    return `<a class="row" ${p.refund ? (inv ? `href="#/invoice/${inv.id}"` : `href="#/customer/${p.customerId}"`) : `href="#" data-act="payOpen" data-id="${p.id}"`}><div class="avatar sm">${p.refund ? '↩' : inv ? '💵' : '💳'}</div><div class="main"><b>${h(G.customer(p.customerId).name)}</b><small>${h(fmtDate(p.date))} · ${h(p.method)}${inv ? ' · inv ' + G.docNo(inv) : ' · credit'}${p.ref ? ' · ' + h(p.ref) : ''}</small></div><span class="amt">${money(p.amount)}</span></a>`; }).join('')}</div>`;
  G.expenseRows = list => `<div class="list">${list.map(e => { const j = G.get('jobs', e.jobId);
    return `<div class="row" data-act="editExpense" data-id="${e.id}"><div class="avatar sm">${e.photoId ? '🧾' : '💸'}</div><div class="main"><b>${h(e.vendor || e.category)}</b><small>${h(fmtDate(e.date))} · ${h(e.category)}${e.method ? ' · ' + h(e.method) : ''}${j ? ' · job #' + j.num + ' ' + h(G.customer(j.customerId).name) : ''}${e.photoId ? ' · 🧾 receipt' : ''}</small>${e.note ? `<small class="muted">${h(e.note)}</small>` : ''}</div><span class="amt">${money(e.amount)}</span></div>`; }).join('')}</div>`;
  // Work that was on an invoice since voided is billable again: said on its row, left out of "Invoice all" until ticked.
  const voidNo = r => r.voided.map(n => n === 'draft' ? 'draft' : '#' + n).join(', ');
  const voidNote = r => r.voided && r.voided.length ? ` · <span class="red-t">${r.voidedCount} ${r.voidedCount === 1 ? 'visit was' : 'visits were'} on voided ${voidNo(r)}</span>` : '';
  G.unbilledRows = rows => `<div class="list">${rows.map(r => {
    const nv = r.data.visitIds.length, days = G.daysBetween(r.since, G.today());
    return `<div class="row"><a class="main" href="${r.total ? '#/customer/' + r.cid : '#/job/' + r.jobs[0].id}"><b>${h(G.customer(r.cid).name)}</b>
      <small>${r.jobs.map(j => h(j.title)).join(', ')}${nv ? ` · ${nv} visit${nv > 1 ? 's' : ''}` : ''}${days > 0 ? ` · since ${h(G.fmtShort(r.since))}` : ''}${voidNote(r)}</small></a>
      <div class="right"><div class="amt">${r.data.items.some(i => i.price === '') ? '<a class="gold-t" href="#/job/' + r.jobs[0].id + '">No price set</a>' : money(r.total)}</div><button class="btn gold sm" data-act="invoiceCustomer" data-cid="${r.cid}">Invoice</button></div></div>`;
  }).join('')}</div>`;
  // Who owes me money: open invoices by customer, oldest due first, with a one-tap reminder text.
  G.owingRows = function (limit) {
    const by = {};
    G.all('invoices').filter(G.isOpenInv).forEach(i => { (by[i.customerId] = by[i.customerId] || []).push(i); });
    const rows = Object.entries(by).map(([cid, invs]) => ({ cid, invs, bal: r2(invs.reduce((s, i) => s + G.balanceOf(i), 0)), late: Math.max(...invs.map(G.daysOverdue)) }))
      .sort((a, b) => b.late - a.late || b.bal - a.bal);
    return { rows, html: rows.length ? `<div class="list">${rows.slice(0, limit || 999).map(r => { const c = G.customer(r.cid), oldest = r.invs.sort((a, b) => (a.due || '').localeCompare(b.due || ''))[0];
      return `<div class="row"><a class="main" href="#/customer/${r.cid}"><b>${h(c.name)}</b><small>${r.invs.length} invoice${r.invs.length > 1 ? 's' : ''}${r.late ? ` · <span class="red-t">${G.nDays(r.late)} overdue</span>` : oldest.due ? ' · due ' + h(G.fmtShort(oldest.due)) : ''}</small></a>
        <div class="right"><div class="amt ${r.late ? 'owe' : ''}">${money(r.bal)}</div>${c.phone || c.phone2 ? `<a class="btn alt sm" data-remind="${oldest.id}" href="${G.sms(c.phone2 || c.phone, G.reminderText(oldest))}">💬 Remind</a>` : ''}</div></div>`; }).join('')}</div>` : '' };
  };
  G.reminderText = inv => { const c = G.customer(inv.customerId), S = G.db().settings; return G.fill(S.reminderText, { first_name: G.firstName(c), business: S.bizName, invoice_number: inv.num, balance: money(G.customerBalance(inv.customerId) || G.balanceOf(inv)), email: S.email, due_date: G.fmtShort(inv.due) }); };

  // ---------- Today (home) ----------
  V.home = {
    title: 'Today', tab: 'home',
    render() {
      const t = G.today(), month = t.slice(0, 7), S = G.db().settings;
      if (!G.all('customers').length) return `<div class="card hero"><h2>Welcome to Garuda CRM 👋</h2>
        <p>Your private business app. It works with no internet${G.syncOn && G.syncOn() ? '; your data syncs with your business\'s server' : '; everything stays on this phone'}.</p>
        <ol class="steps"><li>Check your details in <a href="#/settings">Settings</a>: tax, and the payment methods you take</li><li>Add customers — or <a href="#/import">import them from a CSV file</a></li><li>Schedule jobs (one-time or recurring)</li><li>Complete visits → invoice → get paid</li></ol>
        <button class="btn block" data-act="newCustomer">+ Add first customer</button></div>`;
      const todays = G.visitsOn(t), done = todays.filter(v => v.status === 'done').length;
      const skipped = todays.filter(v => v.status === 'skipped').length, nDay = todays.filter(G.countsInDay).length, left = nDay - done;
      const worth = G.r2(todays.reduce((s, v) => s + (v.status === 'skipped' ? 0 : G.visitValue(v)), 0));
      // This month runs to today (E1, 15 Dec: a figure dated later this month counted already); what is dated later is said apart
      const soFar = d => String(d || '').startsWith(month) && String(d) <= t, later = d => String(d || '').startsWith(month) && String(d) > t;
      const spent = G.r2(G.all('expenses').filter(e => soFar(e.date)).reduce((s, e) => s + (+e.amount || 0), 0));
      const open = G.all('invoices').filter(G.isOpenInv), overdue = open.filter(i => G.invStatus(i) === 'overdue');
      const pays = G.moneyIn().filter(p => soFar(p.date));
      const collected = pays.reduce((s, p) => s + (+p.amount || 0), 0);
      const revenue = G.all('invoices').filter(i => G.isSale(i) && soFar(i.issued)).reduce((s, i) => s + G.calcDoc(i).total, 0);
      const laterSum = G.r2(G.all('invoices').filter(i => G.isSale(i) && later(i.issued)).reduce((s, i) => s + G.calcDoc(i).total, 0));
      const unb = G.unbilled(), owing = G.owingRows(3), unbSum = unb.reduce((s, r) => s + r.total, 0);
      const next = todays.find(v => v.status === 'scheduled');
      // Week strip: Mon–Sun with the number of visits each day; tap a day to open it in the schedule.
      const ws = G.addDays(t, -((G.dow(t) + 6) % 7)), counts = G.dayVisitCount();
      const strip = `<div class="day-strip">${Array.from({ length: 7 }, (_, i) => G.addDays(ws, i)).map(d => `<button class="day ${d === t ? 'today' : ''}" data-act="goDay" data-val="${d}"><small>${G.parse(d).toLocaleDateString('en-CA', { weekday: 'short' })}</small><b>${G.parse(d).getDate()}</b><i>${counts[d] || ''}</i></button>`).join('')}</div>`;
      const nextCard = next ? (() => {
        const nj = G.get('jobs', next.jobId) || {}, nc = G.customer(nj.customerId), na = G.addressOf(nj.propertyId, nj.customerId), ph = nc.phone2 || nc.phone;
        return `<div class="card next-up"><a class="grow" href="#/visit/${next.id}"><small>Next up${next.time ? ' · ' + h(G.fmtTime(next.time)) : ''}</small><b>${h(nc.name)}</b><span class="small muted">${h([nj.title, na].filter(Boolean).join(' · '))}</span></a>
          <div class="next-acts">${ph ? `<a class="btn alt sm" href="${G.sms(ph, G.onMyWayText(nc, na))}">🚗 On my way</a>` : ''}<button class="btn sm" data-act="completeVisit" data-id="${next.id}">✓ Done</button></div></div>`;
      })() : done ? '<div class="card next-up all-done" id="allDone"><div class="grow"><small>Next up</small><b>All done today ✓</b></div></div>' : '';   // ticked, today's visits all done: said, not gone (Day 21)
      // The day at a glance: how many visits, what they are worth, how many are done.
      // every visit skipped: "All 4 skipped" and an empty bar (owner, 16 Dec), not "All done" with a full one
      const allSk = G.allSkipped(todays), pct = nDay ? Math.round(done / nDay * 100) : allSk ? 0 : 100;
      const dayCard = `<a class="card day-card" href="#/schedule"><div class="head-row"><h3 class="grow">Today · ${h(G.parse(t).toLocaleDateString('en-CA', { weekday: 'long', month: 'short', day: 'numeric' }))}</h3><span class="muted">›</span></div>
        ${todays.length ? `<div class="day-nums"><div><b>${nDay}</b><span>visit${nDay === 1 ? '' : 's'}</span></div>
            <div><b>${G.moneyShort(worth)}</b><span>worth</span></div>
            <div><b>${done}/${nDay}</b><span>done</span></div></div>
          <div class="bar"><i style="width:${pct}%"></i></div>
          <div class="small muted">${allSk ? G.allSkippedText(skipped, true) : done === nDay ? 'All done for today 🎉' : left + ' to go'}${skipped && !allSk ? ' · ' + skipped + ' skipped' : ''} · ${money(worth)} before tax</div>`
          : '<p class="small muted" style="margin:var(--s2) 0 0">Nothing scheduled today. Tap Create in the bottom bar to add a job.</p>'}</a>`;
      return `<div class="greet">${greeting()}${S.owner ? ', ' + h(S.owner.split(' ')[0]) : ''} · <span class="muted">${h(G.fmtDateY(t))}</span></div>
        ${G.arrivalBar()}
        ${G.leadsTodayCard && G.show('todayLeads') ? G.leadsTodayCard() : ''}
        ${G.show('todayStrip') ? strip : ''}
        ${G.show('todayNums') ? dayCard : ''}
        ${G.timerBar()}
        ${G.show('todayNext') ? nextCard : ''}
        ${G.show('todayTodo') ? attention() : ''}
        ${G.show('todayJobs') && todays.length ? `<div class="section-h"><h2>Today's jobs · drive order</h2><a href="#/route" data-act="openRoute" data-val="${t}">Map &amp; order</a></div>${G.visitRows(G.doneLast(todays))}` : ''}
        ${G.show('todayBilling') && unb.length ? `<div class="section-h"><h2>🧾 To invoice${unbSum ? ' · ' + money(unbSum) : ''}</h2><a href="#/invoices" data-set-filter="inv:toinvoice">All ${unb.length}</a></div>${G.unbilledRows(unb.slice(0, 3))}` : ''}
        ${G.show('todayOwing') && owing.rows.length ? `<div class="section-h"><h2>💰 Who owes me · ${money(owing.rows.reduce((s, r) => s + r.bal, 0))}</h2><a href="#/owing">All ${owing.rows.length}</a></div>${owing.html}` : ''}
        ${(() => { const tm = G.show('todayTomorrow') ? G.visitsOn(G.addDays(t, 1)) : []; return tm.length ? `<div class="section-h"><h2>Tomorrow · ${G.dayHead(tm)}</h2></div>${G.visitRows(tm)}` : ''; })()}
        ${!G.show('todayMonth') ? '' : `<div class="section-h"><h2>This month</h2><a href="#/reports">Reports</a></div>
        <div class="stats">
          <a class="stat" href="#/reports/invoices" data-set-filter="rep:this_month"><b>${money(revenue)}</b><span>Invoiced</span></a>
          <a class="stat" href="#/payments" data-set-filter="payMonth:${month}"><b>${money(collected)}</b><span>Cash received (credit included)</span></a>
          <a class="stat" href="#/expenses" data-set-filter="expMonth:${month}"><b>${money(spent)}</b><span>Expenses</span></a>
          <a class="stat ${overdue.length ? 'warn' : ''}" href="#/owing"><b>${money(overdue.reduce((s, i) => s + G.balanceOf(i), 0))}</b><span>Overdue · ${overdue.length} invoice${overdue.length === 1 ? '' : 's'}</span></a></div>${laterSum ? `<p class="small muted pad-l" id="monthLater">+${money(laterSum)} invoiced with a later date this month (not counted yet)</p>` : ''}`}`;
    }
  };
  function greeting() { const H = new Date().getHours(); return H < 12 ? 'Good morning' : H < 17 ? 'Good afternoon' : 'Good evening'; }
  // To-do list: everything waiting on you, each row opens the right screen with the right filter.
  function attention() {
    const t = G.today(), n = (k, s, p) => `${k} ${k === 1 ? s : p || s + 's'}`;
    const missed = G.all('visits').filter(v => v.status === 'scheduled' && v.date < t && (G.get('jobs', v.jobId) || {}).status === 'active');
    const unb = G.unbilled(), open = G.all('invoices').filter(G.isOpenInv);
    const overdue = open.filter(i => G.invStatus(i) === 'overdue');
    const drafts = G.all('invoices').filter(i => i.status === 'draft');
    const approved = G.all('quotes').filter(q => q.status === 'approved');
    const followUp = G.all('quotes').filter(q => G.quoteStatus(q) === 'sent' && q.sentAt && G.daysBetween(q.sentAt, t) >= 7);
    const rows = [];
    if (missed.length) rows.push(['#/schedule', 'missed:open', '⚠', n(missed.length, 'past visit') + ' not completed', 'Complete, skip or reschedule them', 'red-t']);
    const noPrice = unb.filter(r => r.data.items.some(i => i.price === '')).length;   // item 53: a price left blank, not a deliberate $0
    if (unb.length) rows.push(['#/invoices', 'inv:toinvoice', '🧾', n(unb.length, 'customer') + ' to invoice',   /* owner, 7 Dec (point 12): counts only; the money is in the sections below */ 'Completed work not billed yet' + (noPrice ? ` · ${noPrice} with no price set` : ''), 'gold-t']);
    if (overdue.length) rows.push(['#/owing', '', '💰', n(overdue.length, 'overdue invoice'), 'Tap Remind to text the customer', 'red-t']);
    if (approved.length) rows.push(['#/quotes', 'quote:approved', '✅', n(approved.length, 'approved quote') + ' to schedule', 'Create the job from the quote', 'gold-t']);
    if (followUp.length) rows.push(['#/quotes', 'quote:open', '📄', n(followUp.length, 'quote') + ' to follow up', 'Sent 7+ days ago with no answer', '']);
    if (drafts.length) rows.push(['#/invoices', 'inv:draft', '📝', n(drafts.length, 'draft invoice'), 'Finalize and send', '']);
    const ready = ['invoices', 'quotes'].reduce((t, c) => t + G.all(c).filter(x => x.numberPending && !x.num).length, 0);
    if (ready) rows.push(['#/account', '', '📶', n(ready, 'document') + ' ready to issue', 'They get their numbers from the server when there is signal', '']);
    const sy = G.phone().sync; if (sy && sy.on && sy.lastOk && Date.now() - sy.lastOk > 86400000) rows.push(['#/account', '', '🔄', 'Not synced for over a day', G.syncLine ? G.syncLine() : '', 'red-t']);
    const hc = G.heldCount ? G.heldCount() : 0;   // build 10: crew changes waiting for the owner or admin
    if (hc) rows.push(['#/held', '', '📥', n(hc, 'change') + ' from the crew to check', 'For visits that were no longer theirs: accept or discard', 'gold-t']);
    const er = G.erasableRemoved().length;
    if (er) rows.push(['#/deleted', '', '🧹', 'Records of ' + n(er, 'removed customer') + ' can be erased', 'Past the 6 years tax rules require — More → Deleted items', '']);
    return `<div class="section-h"><h2>Needs attention${rows.length ? ' · ' + rows.length : ''}</h2></div>` + (rows.length
      ? `<div class="list todo">${rows.map(([href, f, icon, title, sub, cls]) => `<a class="row" href="${href}" ${f ? `data-set-filter="${f}"` : ''}><div class="avatar sm">${icon}</div><div class="main"><b class="${cls}">${h(title)}</b><small>${h(sub)}</small></div><span class="muted">›</span></a>`).join('')}</div>`
      : G.empty('All caught up ✓'));
  }
  document.addEventListener('click', e => { const a = e.target.closest('[data-set-filter]'); if (a) { const [k, v] = a.dataset.setFilter.split(':'); G.state.filter[k] = k === 'rep' ? { p: v } : v; } }, true);
  G.act('goDay', d => { G.state.day = d.val; G.state.tab.sched = 'day'; G.go('#/schedule'); });

  V.owing = {
    title: 'Who owes me', tab: 'invoices',
    render() {
      const o = G.owingRows();
      return o.rows.length ? `<div class="card"><span class="muted small">Total owing</span><div class="big">${money(o.rows.reduce((s, r) => s + r.bal, 0))}</div><p class="small muted">"Remind" opens a text to the customer with your reminder message (edit it in Settings). Nothing is sent until you press send.</p></div>${o.html}` : G.empty('Nobody owes you money 🎉');
    }
  };

  // ---------- invoices ----------
  V.invoices = {
    title: 'Invoices', tab: 'invoices',
    render() {
      const unb = G.unbilled();
      if (!G.state.filter.inv) G.state.filter.inv = unb.length ? 'toinvoice' : 'unpaid';
      if (G.state.filter.inv === 'awaiting') G.state.filter.inv = 'unpaid';   // (the waiting state is gone, owner 7 Dec)
      const f = G.state.filter.inv, q = (G.state.q.inv || '').toLowerCase();
      const all = G.all('invoices');
      let list = all.filter(i => { const s = G.invStatus(i); return f === 'all' || (f === 'unpaid' ? G.isOpenInv(i) : s === f); });
      // Item 55 (7 Dec): a search looks through every invoice, whatever filter is on.
      if (q) list = all.filter(i => (G.docNo(i) + ' ' + G.customer(i.customerId).name).toLowerCase().includes(q));
      list.sort(G.byNumDesc);
      const open = all.filter(G.isOpenInv), cnt = (t, k) => k ? `${t} (${k})` : t;
      let body;
      if (q) body = `<p class="small muted pad-l">Searching all invoices for “${h(G.state.q.inv)}”.</p>` + (list.length ? G.invoiceRows(list) : G.empty('No invoice matches.'));
      else if (f === 'toinvoice') {
        const uq = unb.filter(r => !q || G.customer(r.cid).name.toLowerCase().includes(q));
        const go = uq.filter(r => r.newTotal || (r.newData && r.newData.items.length)), out = uq.filter(r => r.voided.length).length;
        body = uq.length ? `<p class="small muted pad-l">Completed work not billed yet. Tap <b>Invoice</b> for one customer, or bill everyone at once.</p>${G.unbilledRows(uq)}
          ${go.length ? `<button class="btn gold block" data-act="runBatch">Invoice all ${go.length} customer${go.length > 1 ? 's' : ''} · ${money(go.reduce((s, r) => s + r.newTotal, 0))}</button>` : ''}
          <a class="btn alt block" href="#/batch">${out ? `Work on a voided invoice before left out (${out} customer${out > 1 ? 's' : ''}) · ` : ''}Choose who, or which dates…</a>`
          : G.empty('Nothing waiting to be invoiced ✓<br><span class="small">When you complete a visit or a job, it shows up here.</span>');
      } else body = list.length ? G.invoiceRows(list) : G.empty(f === 'unpaid' ? 'Nothing unpaid 🎉' : 'No invoices here.');
      // The summary at the top is gone (owner, 12 Dec): the aging detail is in the invoice report (More), who owes is on
      // Today; the search comes first and the invoices start near the top.
      return `<input class="search" data-search="inv" placeholder="Search # or customer…" value="${h(G.state.q.inv || '')}">
        ${G.chips('inv', [['all', cnt('All', all.length)], ['toinvoice', `To invoice${unb.length ? ' (' + unb.length + ')' : ''}`], ['unpaid', cnt('Unpaid', open.length)], ['overdue', cnt('Overdue', open.filter(i => G.invStatus(i) === 'overdue').length)], ['paid', 'Paid'], ['draft', cnt('Draft', all.filter(i => i.status === 'draft').length)], ['void', 'Void']], f)}
        ${body}`;
    }
  };

  V.invoice = {
    tab: 'invoices',
    render(id) {
      const inv = G.get('invoices', id); if (!inv) return G.notFound();
      G.setTitle('Invoice ' + G.docNo(inv));
      const c = G.customer(inv.customerId), s = G.invStatus(inv), bal = G.balanceOf(inv), paid = G.paidOn(inv), credit = G.customerCredit(inv.customerId);
      const jobs = (inv.jobIds || []).map(x => G.get('jobs', x)).filter(Boolean);
      const visits = G.all('visits').filter(v => v.invoiceId === id);
      const pays = G.paymentsFor(id);
      const phone = c.phone2 || c.phone;
      const where = [...new Set(jobs.map(j => G.addressOf(j.propertyId, j.customerId)).concat(inv.items.map(i => i.where)).filter(Boolean))];
      return `<div class="card">
        <div class="head-row"><div class="grow"><a href="#/customer/${c.id}"><b>${h(c.name)}</b></a>${where.length ? `<div class="small muted wrap">📍 ${h(where.join(' · '))}</div>` : ''}<div class="small muted">Issued ${h(G.fmtDateY(inv.issued))}${inv.due ? ' · due ' + h(G.fmtDateY(inv.due)) : ''} · ${h(G.termLabel(inv.payTerm || G.custTerm(inv.customerId)))}</div>
          ${inv.numberPending && !inv.num ? `<div class="small mt" id="numLine"><b>Invoice number: given at the next sync</b></div>` : ''}
          ${inv.status === 'open' ? `<div class="small muted" id="sentLine">${inv.revisedAt ? `<b>Revised ${h(G.fmtDateY(inv.revisedAt))}</b> · ` : ''}${inv.sentAt ? '✓ Sent ' + h(G.fmtDateY(inv.sentAt)) : 'Not sent yet'}</div>` : ''}</div>${G.invBadge(inv)}</div>
        ${credit > 0 && G.isOpenInv(inv) ? (() => { const use = G.r2(Math.min(credit, bal)), left = G.r2(bal - use), rest = G.r2(credit - use);
          return `<div class="credit-box"><div class="grow"><b>💳 ${money(credit)} credit available</b><div class="small">${left > 0 ? `Apply ${money(use)} → ${money(left)} left to pay` : `Apply ${money(use)} → invoice paid${rest > 0 ? ` · ${money(rest)} credit stays` : ''}`}</div></div>
            <button class="btn gold sm" data-act="useCredit" data-id="${id}">Apply ${money(use)}</button></div>`; })() : ''}
        <div class="big ${s === 'overdue' ? 'red-t' : ''}">${s === 'paid' ? '✓ Paid ' + money(paid) : s === 'void' ? 'Void' : s === 'baddebt' ? 'Written off ' + money(bal) : 'Balance ' + money(bal)}</div>
        ${s === 'overdue' ? `<div class="small red-t">${G.nDays(G.daysOverdue(inv))} overdue</div>` : ''}
        ${G.isOpenInv(inv) ? `<div class="fld"><span>Reminders sent</span><div class="small">${(inv.reminders || []).length ? (inv.reminders.length + ' · last ' + h(G.fmtShort(inv.reminders[inv.reminders.length - 1]))) : 'None yet'}</div></div>` : ''}
        <div class="actions">
          ${inv.status === 'draft' ? `<button class="btn" data-act="invFinal" data-id="${id}">Finalize</button>` : ''}
          ${['unpaid', 'partial', 'overdue', 'draft'].includes(s) ? `<button class="btn gold" data-act="invPay" data-id="${id}">💵 Record payment</button>` : ''}
        </div>
        <div class="actions"><button class="btn alt" data-act="invPdf" data-id="${id}">📄 ${s === 'paid' ? 'Receipt' : 'PDF'} / share</button>
          ${G.isOpenInv(inv) && phone ? `<a class="btn alt" data-remind="${id}" href="${G.sms(phone, G.reminderText(inv))}">💬 Reminder text</a>` : ''}
          <button class="btn alt" data-act="invMenu" data-id="${id}">More…</button></div>
        ${G.isOpenInv(inv) && !phone ? `<p class="small muted">No phone number for ${h(c.name)} — <a href="#" data-act="editCustomer" data-id="${c.id}">add one</a> to text reminders.</p>` : ''}</div>
      ${G.docItems(inv, paid ? (() => { const cr = G.creditOn(inv), pd = G.r2(paid - cr);
        return `${cr ? `<div><span>Credit applied</span><span>−${money(cr)}</span></div>` : ''}${pd ? `<div><span>Paid</span><span>−${money(pd)}</span></div>` : ''}<div class="grand"><span>Balance</span><span>${money(bal)}</span></div>`; })() : '')}
      ${inv.notes ? `<div class="note">${h(inv.notes)}</div>` : ''}
      <div class="section-h"><h2>Payments</h2></div>
      ${pays.length ? (() => {
        // Payment trail: which payments, and how much customer credit, covered this invoice.
        const fromCredit = G.isCreditPay;
        const cr = G.r2(pays.filter(fromCredit).reduce((s, p) => s + p.amount, 0)), pd = G.r2(paid + G.refundsOn(id) - cr);
        const rf = G.refundsOn(id);
        return `<div class="small muted pad-l">Covered by: ${[pd ? 'payments ' + money(pd) + (rf ? ' − refund ' + money(rf) : '') : '', cr ? 'credit ' + money(cr) : ''].filter(Boolean).join(' + ')}${bal > 0 ? ' · still owing ' + money(bal) : ''}</div>
        ${G.all('refunds').filter(x => x.invoiceId === id).map(x => `<div class="small pad-l">↩ ${money(x.amount)} refunded ${h(G.fmtDateY(x.date))} · ${h(x.method)}${x.note ? ' · ' + h(x.note) : ''}</div>`).join('')}
        <div class="list">${pays.slice().sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt || 0) - (b.createdAt || 0)).map(p => `<div class="row pay-row" data-act="payOpen" data-id="${h(p.paymentId)}" role="button" tabindex="0"><div class="avatar sm">${fromCredit(p) ? '💳' : '💵'}</div><div class="main"><b>${money(p.amount)} · ${fromCredit(p) ? 'from credit' : 'payment'}</b><small>${fromCredit(p) ? 'credit received ' : ''}${h(G.fmtDateY(p.date))}${fromCredit(p) && (p.appliedAt || (p.note === 'From credit' && p.createdAt)) ? ' · applied ' + h(G.fmtDateY(new Date(p.appliedAt || p.createdAt).toISOString().slice(0, 10))) : ''} · ${h(p.method)}${p.ref ? ' · ' + h(p.ref) : ''}${p.note && !fromCredit(p) ? ' · ' + h(p.note) : ''}</small></div><button class="btn red sm" data-act="delPay" data-id="${p.id}">✕</button></div>`).join('')}</div>`; })() : G.empty('No payments yet.')}
      ${(inv.revisions || []).length ? `<div class="section-h"><h2>Earlier versions (${inv.revisions.length})</h2></div><div class="list" id="invHistory">${inv.revisions.slice().reverse().map(r => G.revisionRow(r)).join('')}</div>` : ''}
      ${jobs.length ? `<div class="section-h"><h2>Linked jobs</h2></div>${G.jobRows(jobs)}` : ''}
      ${visits.length ? `<div class="section-h"><h2>Visits billed (${visits.length})</h2></div>${G.visitRows(visits.sort((a, b) => a.date.localeCompare(b.date)), { date: true })}` : ''}`;
    }
  };

  // One earlier version of a revised invoice (its history): the copy as it was sent — figures, dates, terms, customer,
  // message, disclaimer — and when it was revised. (An entry from before 8 Dec's fix has no terms, customer, message or
  // disclaimer kept: those lines are left out.)
  G.revisionRow = r => {
    const t = G.calc(r.items, r.discount, r.discountPct, r.discMode, r.taxRate), lines = (r.items || []).filter(i => !(i.optional && !i.accepted));
    const tax = r.noTax ? 'no ' + G.taxName() : t.tax ? `${G.taxName()} ${+r.taxRate}% ${money(t.tax)}` : '', disc = t.disc ? 'discount ' + money(t.disc) : '';
    const who = r.customerId ? (G.get('customers', r.customerId) || {}).name || '' : '';
    return `<div class="row rev-row"><div class="main"><b>${money(r.total != null ? r.total : t.total)} · as sent ${h(G.fmtDateY(r.sentAt))}</b><small>Revised ${h(G.fmtDateY(r.at))}${r.issued ? ' · issued ' + h(G.fmtDateY(r.issued)) : ''}${r.due ? ' · due ' + h(G.fmtDateY(r.due)) : ''}${r.payTerm ? ' · ' + h(G.termLabel(r.payTerm)) : ''}${who ? ' · to ' + h(who) : ''}</small>
      <small>${lines.map(i => h(`${i.desc} ${+i.qty || 0} × ${money(+i.price || 0)}`)).join(' · ')}${disc ? ' · ' + disc : ''}${tax ? ' · ' + h(tax) : ''}</small>
      ${r.notes ? `<small class="wrap">Message: ${h(r.notes)}</small>` : ''}${r.disclaimer ? `<small class="wrap">Disclaimer: ${h(r.disclaimer)}</small>` : ''}</div></div>`;
  };

  G.invoiceForm = function (inv, preset) {
    const isNew = !inv, S = G.db().settings;
    inv = inv || Object.assign({ items: [], discount: 0, issued: G.today(), jobIds: [] }, preset);
    if (isNew && inv.customerId && inv.discountPct == null) inv.discountPct = +(G.customer(inv.customerId).discountPct) || 0;
    const term = inv.payTerm || (inv.customerId ? G.custTerm(inv.customerId) : S.payTerm);
    // A sent invoice (the owner's decision of 8 Dec): saving a change makes a visible revision, said before anything is typed.
    const sentNote = !isNew && inv.sentAt ? `<div class="note" id="sentNote">Sent ${h(G.fmtDateY(inv.sentAt))}. Saving a change makes a revised invoice: the same number, marked Revised with today's date; the figures as sent are kept in its history, and it shows Not sent yet until you send it again.</div>` : '';
    // "No tax" unticked on an invoice that was sent: the rate it was stamped with, not today's.
    const backRate = () => { const r = inv.id ? G.stampedRate(inv) : null; return r == null ? G.taxNow() : r; };
    const s = G.openSheet(`<h2>${isNew ? 'New invoice' : 'Edit invoice ' + G.docNo(inv)}</h2>${sentNote}<form>
      ${G.customerField(inv.customerId, (isNew && inv.jobIds.length) || (!isNew && (G.paymentsFor(inv.id).length || G.refundsOn(inv.id) > 0)))}
      ${!isNew && (G.paymentsFor(inv.id).length || G.refundsOn(inv.id) > 0) ? '<p class="small muted">The customer can\'t be changed once money is recorded on this invoice.</p>' : ''}
      ${(G._editDiscMode = inv.id ? (inv.discMode || '') : 'ntFirst', G._editTaxRate = inv.id && inv.taxRate != null && !inv.noTax ? inv.taxRate : inv.noTax ? backRate() : undefined, '')}${G.itemsEditor(inv.items, inv.discount, inv.discountPct)}
      ${G.taxInUse() || +inv.taxRate > 0 || inv.noTax ? `<label class="checkline"><input type="checkbox" name="noTax" ${inv.noTax ? 'checked' : ''}> No ${h(G.taxName())} on this invoice</label>` : ''}
      <div class="grid2">${G.fld('Invoice date', 'issued', inv.issued, 'date')}${G.sel('Payment terms', 'payTerm', term, G.TERMS.map(t => [t[0], t[1]]))}</div>
      ${G.area('Message to the customer (optional)', 'notes', inv.notes)}
      ${G.area('Contract / disclaimer', 'disclaimer', inv.disclaimer || (inv.docSnap && inv.docSnap.terms) || S.terms)}
      ${G.can('settings') ? '<label class="checkline"><input type="checkbox" name="discAll"> Use this disclaimer on all future documents</label>' : ''}
      ${isNew ? `<label class="checkline"><input type="checkbox" name="draft"> Save as draft</label>` : ''}
      ${G.formEnd(isNew ? 'Create invoice' : 'Save')}</form>`, (fd, form) => {
      const cid = fd.get('customerId') || inv.customerId;
      if (!cid) { G.warn('Choose a customer'); return false; }
      const before = isNew ? null : JSON.parse(JSON.stringify(inv));   // to tell a revision of a sent invoice (G.reviseIfSent)
      const items = G.readItems(form); if (!items.length) { G.warn('Add at least one item'); return false; }
      if (!G.priceCheck(form, items)) return false;
      if (G.itemsProblem(items)) { G.warn(G.itemsProblem(items)); return false; }
      const issued = fd.get('issued') || G.today(), pt = fd.get('payTerm');
      // The due date is worked out again only when the issue date or the terms were changed here (the owner's decision of
      // 8 Dec): an invoice whose due date was set otherwise (one imported from the old app) keeps it on a plain Save.
      const keepDue = !isNew && inv.due && issued === inv.issued && pt === term;
      const data = { customerId: cid, items, discount: +fd.get('discount') || 0, discountPct: +fd.get('discountPct') || 0, issued, payTerm: pt, due: keepDue ? inv.due : G.addDays(issued, G.termDays(pt)), notes: fd.get('notes').trim() };
      // Tax model (7 Dec): one invoice can carry no tax; ticking it back gives the switch's rate — or, on an invoice that was
      // sent, the rate it was stamped with (8 Dec). Otherwise an issued invoice keeps the rate it was made with (a draft
      // takes the rate when it is issued).
      if (fd.get('noTax')) { data.noTax = true; data.taxRate = 0; } else if (inv.noTax) { data.taxRate = backRate(); delete inv.noTax; }
      if (isNew) {
        inv = G.createInvoice(Object.assign({}, inv, data, { status: fd.get('draft') ? 'draft' : 'open' }));
        const q = G.get('quotes', inv.quoteId); if (q) { q.status = 'converted'; q.invoiceId = inv.id; }
      } else { const keepCust = G.paymentsFor(inv.id).length || G.refundsOn(inv.id) > 0 ? inv.customerId : null; Object.assign(inv, data); if (keepCust) inv.customerId = keepCust; G.relinkVisits(inv); G.settleOverpaid(inv); }
      const disc = (fd.get('disclaimer') || '').trim();
      if (fd.get('discAll') && G.can('settings')) { S.terms = disc; inv.disclaimer = ''; } else inv.disclaimer = disc && disc !== ((inv.docSnap && inv.docSnap.terms) || S.terms) ? disc : '';
      const revised = G.reviseIfSent(inv, before);
      G.save(); G.toast(isNew ? `Invoice ${G.docNo(inv)} created` : revised ? `Invoice ${G.docNo(inv)} revised — not sent yet. Send it again.` : 'Invoice saved'); G.go('#/invoice/' + inv.id);
    });
    G.wireItems(s); G.wireCustomerField(s);
    const cs = s.querySelector('[name=customerId]');
    cs.addEventListener('change', () => { const c = G.get('customers', cs.value); if (!c) return; s.querySelector('[name=payTerm]').value = G.custTerm(c.id); s.querySelector('#liPct').value = c.discountPct || ''; s.querySelector('#liPct').dispatchEvent(new Event('input', { bubbles: true })); });
  };
  G.act('newInvoice', d => G.needCustomer() && G.invoiceForm(null, { customerId: d.cid || '' }));
  G.act('invoiceCustomer', d => {
    const jobs = G.all('jobs').filter(j => j.customerId === d.cid && G.jobReadyToInvoice(j));
    const data = G.buildInvoiceFromJobs(d.cid, jobs);
    if (!data.items.length) { G.warn('Nothing to invoice for this customer'); return; }
    G.invoiceForm(null, data);
  });
  G.act('invFinal', d => { const inv = G.get('invoices', d.id); inv.status = 'open'; G.issueTax(inv); G.issueNumber(inv, 'invoices'); G.linkDepositsFor(inv); if (G.db().settings.autoApplyCredit) G.applyCredit(inv); G.save(); G.render(); });
  // Viewing an invoice PDF changes nothing; tapping Share in the viewer marks it sent (first time).
  G.act('invPdf', async d => {
    const inv = G.get('invoices', d.id);
    if (inv.numberPending && !inv.num && G.syncOn && G.syncOn()) await G.syncNow().catch(() => {});   // with sync, the number comes from the server
    if (inv.numberPending && !inv.num) { G.warn('No signal: this invoice gets its number from the server on the next sync. Share it then.'); G.render(); return; }
    G.onPdfShare(kind => {
      if (kind === 'share' && inv.status === 'open' && !inv.sentAt) { inv.sentAt = G.today(); G.freezeDoc(inv); G.stampSent(inv); G.save(); G.render(); }   // the figures stamped (8 Dec)
    });
    G.pdfInvoice(inv);
  });
  // Mark as sent stamps the figures; Mark as not sent releases them (the owner's decision of 8 Dec) — no revision either way.
  G.act('invSent', d => { const inv = G.get('invoices', d.id); inv.sentAt = inv.sentAt ? '' : G.today(); if (inv.sentAt) { G.freezeDoc(inv); G.stampSent(inv); } else G.unstampSent(inv); G.save(); G.closeSheet(); G.render(); G.toast(inv.sentAt ? 'Marked as sent' : 'Marked as not sent'); });
  // Applying credit is always the owner's tap, with Undo.
  G.act('useCredit', d => { const inv = G.get('invoices', d.id), use = G.r2(Math.min(G.customerCredit(inv.customerId), G.balanceOf(inv)));
    G.undoable(`${money(use)} credit applied to ${G.docNo(inv)}`, () => G.applyCredit(inv)); });
  G.actChange = G.actChange || {};
  document.addEventListener('click', e => { const a = e.target.closest('[data-remind]'); if (a) { const inv = G.get('invoices', a.dataset.remind); if (inv) G.logReminder(inv); } }, true);
  G.act('invPay', d => {
    const inv = G.get('invoices', d.id), bal = G.balanceOf(inv);
    G.openSheet(`<h2>Record payment — ${G.docNo(inv)}</h2><form>
      ${G.fld('Amount *', 'amount', d.amount || bal.toFixed(2), 'number', 'step="0.01" min="0.01" required inputmode="decimal"')}
      ${G.methodChips(d.method)}
      ${G.fld('Date', 'date', d.date || G.today(), 'date')}
      ${G.fld('Reference (e-Transfer ref, cheque #)', 'ref', d.ref || '')}
      <p class="small muted">Paying more than the balance keeps the extra as credit for the next invoice.</p>
      ${G.formEnd('Save payment')}</form>`, (fd, form) => {
      if (!G.futurePayOk(form, fd.get('date'))) return false;
      const extra = G.payInvoice(inv, +fd.get('amount'), fd.get('date') || G.today(), fd.get('method'), fd.get('ref').trim());
      G.save(); G.render();
      const rv = G.invStatus(inv) === 'paid' && G.reviewSms(inv.customerId);
      G.toast(G.invStatus(inv) === 'paid' ? `Paid in full ✓${extra ? ' · ' + money(extra) + ' credit' : ''}` : 'Payment recorded', rv ? '⭐ Ask for review' : '', () => { location.href = rv; });
    });
  });
  // ✕ on a payment line (one allocation; build 2). Credit or a deposit on the invoice goes back where it
  // came from (credit, or the deposit held for its quote): a reversing allocation, never lost. A payment
  // made on the invoice: when that payment did nothing else, it is voided (kept, marked void, in Deleted
  // items); when it also paid something else or left credit, the owner picks: put this part back as credit,
  // or void the whole payment.
  G.act('delPay', async d => {
    const a = G.get('allocations', d.id); if (!a) return;
    const p = G.get('payments', a.paymentId), inv = G.get('invoices', a.invoiceId), x = G.allocNet(a), on = inv ? 'invoice ' + G.docNo(inv) : 'this invoice';
    if (!p || x <= 0) return;
    const putBack = () => G.reverseAlloc(a, x, 'put back');
    if (a.kind !== 'paid') return G.undoable('', putBack, { ask: `Take ${money(x)} off ${on} and put it back as ${a.kind === 'deposit' ? 'the deposit for its quote' : 'customer credit'}?`, yes: 'Put back', danger: false });
    const other = G.r2(G.allocsOf(p.id).filter(y => !y.reverses && y.id !== a.id).reduce((s, y) => s + Math.max(0, G.allocNet(y)), 0) + G.unallocated(p));
    if (other <= 0.004) return G.undoable('', () => G.voidPayment(p, 'removed from ' + on), { ask: `Remove this ${money(x)} payment? It is kept in Deleted items and can be put back.`, yes: 'Remove' });
    G.openSheet(`<h2>${money(x)} of a ${money(p.amount)} payment</h2><p class="small">This ${h(p.method)} payment of ${G.fmtDateY(p.date)} also paid ${money(other)} elsewhere or as credit.</p>
      <div class="list"><div class="row" id="dpBack"><div class="avatar sm">💳</div><div class="main"><b>Take ${money(x)} off ${h(on)}</b><small>It stays the customer's credit</small></div></div>
      <div class="row" id="dpVoid"><div class="avatar sm">⛔</div><div class="main"><b class="red-t">Void the whole ${money(p.amount)} payment</b><small>It was entered by mistake. Kept in Deleted items</small></div></div></div>
      <button class="btn alt block" data-act="close">Cancel</button>`);
    G.$('#dpBack').onclick = () => { G.closeSheet(); G.undoable('', putBack); };
    G.$('#dpVoid').onclick = () => { G.closeSheet(); G.undoable('', () => G.voidPayment(p, 'removed from ' + on), { ask: `Void the whole ${money(p.amount)} payment?`, yes: 'Void' }); };
  });
  // A payment opened from its row (customer's Payments tab, the Payments list; replay Day 1, owner's go of 10 Dec): what it
  // paid and what is left as credit, and "Void this payment (entered by mistake)" — the same void as the invoice line's ✕
  // (kept, marked void, in Deleted items; it can be put back). A credit-only payment had no way to be voided before. If any of
  // it was already used on invoices, the sheet lists those invoices first: they owe again.
  G.act('payOpen', d => {
    const p = G.get('payments', d.id); if (!p) return;
    const used = G.allocsOf(p.id).filter(a => !a.reverses && G.allocNet(a) > 0.004).map(a => ({ inv: G.get('invoices', a.invoiceId), x: G.allocNet(a), kind: a.kind }));
    const left = G.unallocated(p), q = p.quoteId && G.get('quotes', p.quoteId);
    const line = u => `<a class="row" href="#/invoice/${u.inv ? u.inv.id : ''}" data-act="payGo" data-href="#/invoice/${u.inv ? u.inv.id : ''}"><div class="avatar sm">${u.kind === 'paid' ? '💵' : '↪'}</div><div class="main"><b>${u.inv ? 'Invoice ' + h(G.docNo(u.inv)) : 'An invoice'}</b><small>${u.kind === 'paid' ? 'paid' : u.kind === 'deposit' ? 'deposit used' : 'credit used'} ${money(u.x)}</small></div></a>`;
    G.openSheet(`<h2>Payment ${money(p.amount)}</h2>
      <p class="small">${h(G.customer(p.customerId).name)} · ${h(fmtDate(p.date))} · ${h(p.method || '')}${p.ref ? ' · ' + h(p.ref) : ''}</p>
      ${p.voided ? `<p class="note">Void${p.voided.why ? ': ' + h(p.voided.why) : ''}. It is in Deleted items.</p>` : `
      ${used.length ? `<div class="section-h"><h2>Used on</h2></div><div class="list">${used.map(line).join('')}</div>` : ''}
      ${left > 0.004 ? `<p class="small" id="payLeft"><b>${money(left)}</b> ${q ? `held as the deposit for quote ${h(G.docNo(q))}` : 'is customer credit'}</p>` : ''}
      <div class="actions mt"><button type="button" class="btn alt" data-act="payEdit" data-id="${p.id}">✏️ Edit method, reference or note</button>
        <button type="button" class="btn alt" data-act="payAmount" data-id="${p.id}">Change amount or date</button></div>
      <button type="button" class="btn red block mt" id="payVoid">Void this payment (entered by mistake)</button>
      <p class="small muted">It is kept in Deleted items and can be put back. Changing the amount or the date voids it and records it again.</p>`}
      <button type="button" class="btn alt block" data-act="close">Close</button>`);
    const b = document.getElementById('payVoid'); if (!b) return;
    b.onclick = () => { G.closeSheet();
      const owe = used.filter(u => u.inv);
      G.undoable('', () => G.voidPayment(p, 'entered by mistake'), { yes: 'Void', ask: owe.length
        ? `Void this ${money(p.amount)} payment? These invoices will owe again: ${owe.map(u => `${G.docNo(u.inv)} (${money(u.x)})`).join(', ')}.${left > 0.004 ? ` The ${money(left)} ${q ? 'deposit' : 'credit'} goes too.` : ''}`
        : `Void this ${money(p.amount)} payment? The ${money(left)} ${q ? 'deposit' : 'credit'} goes with it.` }); };
  });
  G.act('payGo', d => { G.closeSheet(); G.go(d.href); });
  // Edit a payment (replay Day 18, owner 15 Dec): its method and reference/note change in place — they move no money. Its
  // amount and its date are fixed on the server (since 003: a date edited here came back as it was, replay Day 20), so they
  // change with "Change amount or date": the payment is voided (the trace stays) and recorded again.
  G.act('payEdit', d => {
    const p = G.get('payments', d.id); if (!p || p.voided) return;
    G.openSheet(`<h2>Edit payment ${money(p.amount)}</h2><p class="small muted">${h(fmtDate(p.date))}. The amount or the date is changed with “Change amount or date” (it voids this payment and records it again).</p><form>
      ${G.methodChips(p.method)}
      ${G.fld('Reference (e-Transfer ref, cheque #)', 'ref', p.ref || '')}
      ${G.fld('Note', 'note', p.note || '')}
      ${G.formEnd('Save')}</form>`, (fd, form) => {
      const was = { method: p.method, ref: p.ref || '', note: p.note || '' };
      const now = { method: fd.get('method') || p.method, ref: String(fd.get('ref') || '').trim(), note: String(fd.get('note') || '').trim() };
      if (JSON.stringify(was) === JSON.stringify(now)) return;
      Object.assign(p, now); G.save(); G.render(); G.toast('Payment updated');
    });
  });
  // Change a payment's amount or date: one step — the payment is voided (kept in Deleted items, as the ✕ does), and the
  // payment form opens filled in with its amount, date, method and reference, on the invoice it paid (or for the customer),
  // to correct. Allocations and credit are never edited in place (replay Day 18: 70 → 75; Day 20: the date).
  G.act('payAmount', async d => {
    const p = G.get('payments', d.id); if (!p || p.voided) return;
    const used = G.allocsOf(p.id).filter(a => !a.reverses && G.allocNet(a) > 0.004), invs = used.map(a => G.get('invoices', a.invoiceId)).filter(Boolean);
    G.closeSheet();
    const ok = await G.undoable('', () => G.voidPayment(p, 'amount or date changed'), { yes: 'Void and record again', danger: false,
      ask: `Change the ${money(p.amount)} payment of ${fmtDate(p.date)}? It is voided (kept in Deleted items)${invs.length ? `; ${invs.map(i => G.docNo(i)).join(', ')} will owe again until it is recorded again` : ''}. Then type the right amount or date.` });
    if (!ok) return;
    const fill = { amount: p.amount.toFixed(2), method: p.method, date: p.date, ref: p.ref || '' };
    if (invs.length === 1 && G.isOpenInv(invs[0])) G.actions.invPay(Object.assign({ id: invs[0].id }, fill));
    else G.actions.custPayment(Object.assign({ id: p.customerId }, fill));
  });
  G.act('invMenu', d => {
    const inv = G.get('invoices', d.id);
    const row = (id, icon, t, s, cls = '') => `<div class="row" id="${id}"><div class="avatar sm">${icon}</div><div class="main"><b class="${cls}">${t}</b>${s ? `<small>${s}</small>` : ''}</div></div>`;
    G.openSheet(`<h2>Invoice ${G.docNo(inv)}</h2><div class="list">
      ${row('imEdit', '✏️', 'Edit invoice', '')}
      ${row('imDup', '📋', 'Create similar', 'New invoice with the same items')}
      ${row('imView', '👁', 'Client view (this invoice)', 'Hide quantities, prices or line totals; late stamp; account balance')}
      ${inv.status === 'open' ? `<div class="row" data-act="invSent" data-id="${inv.id}"><div class="avatar sm">${inv.sentAt ? '↩️' : '📤'}</div><div class="main"><b>${inv.sentAt ? 'Mark as not sent' : 'Mark as sent'}</b><small>${inv.sentAt ? 'Sent ' + h(G.fmtDateY(inv.sentAt)) : 'Handed over on paper, texted, or emailed'}</small></div></div>` : ''}
      ${inv.status === 'open' ? row('imVoid', '⛔', 'Void', 'Cannot be undone. Keeps the number; its visits go back to To invoice; payments become credit') : ''}
      ${inv.status === 'open' && !inv.badDebt && G.balanceOf(inv) > 0 ? row('imBad', '🚫', 'Mark as bad debt', 'Stops reminders and owing totals; still counts as revenue; can be undone') : ''}
      ${inv.badDebt ? row('imUnbad', '↩️', 'Unmark as bad debt', '') : ''}
      ${inv.status === 'draft' ? row('imDel', '🗑', 'Delete draft', '', 'red-t') : ''}</div>
      <p class="small muted">A deleted draft's number is used again by the next invoice. A voided invoice keeps its number for good.</p>
      <button class="btn alt block" data-act="close">Close</button>`);
    G.$('#imEdit').onclick = () => G.invoiceForm(inv);
    G.$('#imView').onclick = () => {
      const D = G.docSettings(inv), L = { showQty: 'Show quantities', showUnitPrice: 'Show unit prices', showLineTotal: 'Show line totals', lateStamp: 'Late stamp when overdue', accountBalance: 'Show account balance' };
      G.openSheet(`<h2>Client view · ${G.docNo(inv)}</h2><form><p class="small muted">Only for this invoice. The defaults are in More → Invoice look.</p>
        ${G.CLIENT_VIEW_KEYS.map(k => `<label class="checkline"><input type="checkbox" name="${k}" ${D[k] ? 'checked' : ''}> ${L[k]}</label>`).join('')}${G.formEnd('Save')}</form>`, fd => {
        inv.clientView = Object.fromEntries(G.CLIENT_VIEW_KEYS.map(k => [k, !!fd.get(k)])); G.save(); G.render();
      });
    };
    G.$('#imDup').onclick = () => G.invoiceForm(null, { customerId: inv.customerId, items: inv.items.map(i => Object.assign({}, i)), discount: inv.discount, discountPct: inv.discountPct, notes: inv.notes });
    if (G.$('#imVoid')) G.$('#imVoid').onclick = () => {
      G.openSheet(`<h2>Void invoice ${G.docNo(inv)}?</h2><form><p class="small">This cannot be undone. Revenue is reversed; any money paid on it becomes customer credit.</p>
        <div class="fld"><span>Reason (only you see this)</span>${G.VOID_REASONS.map((r, k) => `<label class="checkline"><input type="radio" name="why" value="${h(r)}" ${k ? '' : 'checked'}> ${h(r)}</label>`).join('')}</div>
        ${G.fld('Note', 'note', '', 'text', 'placeholder="Optional"')}${G.formEnd('Void invoice')}</form>`, fd => {
        inv.voidReason = fd.get('why'); inv.voidNote = fd.get('note').trim(); inv.voidedAt = G.today();
        G.voidInvoice(inv); G.save(); G.render();
      });
    };
    if (G.$('#imBad')) G.$('#imBad').onclick = () => { G.closeSheet(); G.undoable('', () => { inv.badDebt = true; inv.badDebtAt = G.today(); }, { ask: `Mark invoice ${G.docNo(inv)} as bad debt? It stops counting as owing; revenue stays.`, yes: 'Mark bad debt' }); };
    if (G.$('#imUnbad')) G.$('#imUnbad').onclick = () => { inv.badDebt = false; delete inv.badDebtAt; G.save(); G.closeSheet(); G.render(); };
    if (G.$('#imDel')) G.$('#imDel').onclick = () => { G.closeSheet(); G.undoable('Draft deleted', () => { G.deleteInvoice(inv); location.hash = '#/invoices'; }, { ask: 'Delete this draft?', yes: 'Delete', trash: { kind: 'Draft invoice', label: `${inv.num ? 'Draft #' + inv.num : 'Draft'} · ${G.customer(inv.customerId).name}`, amount: G.calcDoc(inv).total } }); };
  });
  V.billing = { title: 'Invoices', tab: 'invoices', render() { G.state.filter.inv = 'toinvoice'; return V.invoices.render(); } };
  // Invoice everyone (Sunday pack, 14 Dec): one tap bills every customer ticked by default — everyone except work that was on a
  // voided invoice before (Day 12: that work would have been billed again). The bulk page (#/batch) ticks and unticks each
  // customer, and under "More" takes only work done from … to ….
  const batch = () => G.state.batch || (G.state.batch = { off: new Set(), on: new Set(), from: '', to: '' });
  const batchRange = () => { const b = batch(); return b.from || b.to ? { from: b.from, to: b.to } : null; };
  // Each customer's new work ticked by default; the work that was on a voided invoice unticked, each ticked apart (audit, 15 Dec).
  const hasNew = r => !!(r.newData && r.newData.items.length), hasVoid = r => !!(r.voidData && r.voidData.items.length);
  const batchNew = r => hasNew(r) && !batch().off.has(r.cid), batchVoid = r => hasVoid(r) && batch().on.has(r.cid);
  const batchData = r => r.part(batchNew(r), batchVoid(r));
  const createBatch = async datas => {
    datas = datas.filter(d => d && d.items.length); if (!datas.length) return;
    if (!(await G.confirm(`Create ${datas.length} invoice${datas.length > 1 ? 's' : ''} (one per customer) for ${money(datas.reduce((s, d) => s + G.calcDoc(d).total, 0))}?`, 'Create invoices', false))) return;
    G.undoable(`${datas.length} invoice${datas.length === 1 ? '' : 's'} created`, () => { datas.forEach(d => G.createInvoice(d)); G.state.filter.inv = 'unpaid'; G.state.batch = null; location.hash = '#/invoices'; });
  };
  G.act('runBatch', () => createBatch(G.unbilled().map(r => r.newData)));
  G.act('batchGo', () => createBatch(G.unbilled(batchRange()).map(batchData)));
  G.actChange.batchTick = el => { const b = batch(), id = el.dataset.id;
    if (el.dataset.voided === '1') { if (el.checked) b.on.add(id); else b.on.delete(id); } else if (el.checked) b.off.delete(id); else b.off.add(id); G.render(); };
  G.actChange.batchRange = el => { batch()[el.dataset.key] = el.value || ''; G.render(); };
  G.act('batchAll', d => { const b = batch(), rows = G.unbilled(batchRange());
    if (d.val === 'none') { rows.forEach(r => { b.off.add(r.cid); b.on.delete(r.cid); }); } else { b.off.clear(); rows.forEach(r => { if (hasVoid(r)) b.on.add(r.cid); }); } G.render(); });
  V.batch = {
    title: 'Invoice everyone', tab: 'invoices',
    render() {
      const b = batch(), rows = G.unbilled(batchRange()), chosen = rows.map(batchData).filter(d => d && d.items.length), tot = chosen.reduce((s, d) => s + G.calcDoc(d).total, 0);
      const list = rows.length ? `<div class="list">${rows.map(r => { const nv = r.newData ? r.newData.visitIds.length : 0;
        const main = hasNew(r) ? `<label class="row"><input type="checkbox" data-act-change="batchTick" data-id="${r.cid}" ${batchNew(r) ? 'checked' : ''}>
          <div class="main"><b>${h(G.customer(r.cid).name)}</b><small>${r.jobs.map(j => h(j.title)).join(', ')}${nv ? ` · ${nv} visit${nv > 1 ? 's' : ''}` : ''}</small></div>
          <div class="right"><div class="amt">${money(r.newTotal)}</div></div></label>` : `<div class="row"><div class="main"><b>${h(G.customer(r.cid).name)}</b><small>No other work waiting</small></div></div>`;
        const vline = hasVoid(r) ? `<label class="row sub-row"><input type="checkbox" data-act-change="batchTick" data-id="${r.cid}" data-voided="1" ${batchVoid(r) ? 'checked' : ''}>
          <div class="main"><small class="red-t">${r.voidedCount} ${r.voidedCount === 1 ? 'visit was' : 'visits were'} on voided ${voidNo(r)}: left out unless ticked</small></div>
          <div class="right"><div class="amt">${money(r.voidTotal)}</div></div></label>` : '';
        return main + vline; }).join('')}</div>`
        : G.empty(b.from || b.to ? 'No work waiting in these dates.' : 'Nothing waiting to be invoiced ✓');
      return `<p class="small muted pad-l">Everyone's work is ticked, except visits that were on a voided invoice before. Untick anyone to leave them for later.</p>
        <div class="head-row"><a href="#" data-act="batchAll" data-val="all">Tick all</a><a href="#" data-act="batchAll" data-val="none">Untick all</a></div>
        ${list}
        <details class="card" data-key="batchMore" ${b.from || b.to ? 'open' : ''}><summary>More: only work done between two dates</summary>
          <div class="grid2">${G.fld('From', 'from', b.from, 'date', 'data-act-change="batchRange" data-key="from"')}${G.fld('To', 'to', b.to, 'date', 'data-act-change="batchRange" data-key="to"')}</div>
          <p class="small muted">A visit counts by its date; a fixed-price job by its last finished visit.</p></details>
        <button class="btn gold block" data-act="batchGo" ${chosen.length ? '' : 'disabled'}>Create ${chosen.length} invoice${chosen.length === 1 ? '' : 's'} · ${money(tot)}</button>`;
    }
  };

  // ---------- payments log ----------
  V.payments = {
    title: 'Payments', tab: 'more',
    render() {
      const m = G.state.filter.payMonth || G.today().slice(0, 7), meth = G.state.filter.payMethod || 'all';
      const list = G.moneyIn().filter(p => (p.date || '').startsWith(m) && (meth === 'all' || p.method === meth)).sort((a, b) => b.date.localeCompare(a.date));
      const byMethod = {}; list.forEach(p => { byMethod[p.method] = (byMethod[p.method] || 0) + p.amount; });
      return `${monthPicker('payMonth', m)}
        ${G.chips('payMethod', [['all', 'All']].concat(G.PAY_METHODS.map(x => [x, x])), meth)}
        <div class="card"><span class="muted small">Cash received (credit included)</span><div class="big">${money(list.reduce((s, p) => s + p.amount, 0))}</div>
        <div class="small muted">${Object.entries(byMethod).map(([k, v]) => `${h(k)} ${money(v)}`).join(' · ') || 'No payments'}</div></div>
        ${list.length ? G.paymentRows(list) : G.empty('No payments.')}
        <button class="btn alt block lockdep" data-act="exportPayments">${G.lockMark()}Export payments (Excel)</button>`;
    }
  };
  function monthPicker(key, m) {
    const d = G.parse(m + '-01');
    return `<div class="week-nav"><button class="btn alt" data-act="month" data-key="${key}" data-val="-1">‹</button><div class="grow center"><b>${d.toLocaleDateString('en-CA', { month: 'long', year: 'numeric' })}</b></div><button class="btn alt" data-act="month" data-key="${key}" data-val="1">›</button></div>`;
  }
  G.act('month', d => { const cur = G.state.filter[d.key] || G.today().slice(0, 7); G.state.filter[d.key] = G.addMonths(cur + '-01', +d.val).slice(0, 7); G.render(); });

  // ---------- expenses ----------
  V.expenses = {
    title: 'Expenses', tab: 'more',
    render() {
      const m = G.state.filter.expMonth || G.today().slice(0, 7);
      const list = G.all('expenses').filter(e => (e.date || '').startsWith(m)).sort((a, b) => b.date.localeCompare(a.date));
      const byCat = {}; list.forEach(e => { byCat[e.category] = (byCat[e.category] || 0) + (+e.amount || 0); });
      return `${monthPicker('expMonth', m)}
        <div class="card"><span class="muted small">Spent</span><div class="big">${money(list.reduce((s, e) => s + (+e.amount || 0), 0))}</div>
        <div class="small muted">${Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${h(k)} ${money(v)}`).join(' · ') || 'No expenses'}</div></div>
        ${list.length ? G.expenseRows(list) : G.empty('No expenses this month.')}
        <button class="btn block" data-act="newExpense">+ Add expense</button>`;
    }
  };
  G.expenseForm = function (e, preset) {
    const isNew = !e; e = e || Object.assign({ date: G.today(), category: 'Fuel', amount: '', tax: '', method: 'Debit' }, preset);
    // Tax switched off (replay Day 3, owner 10 Dec): not registered, so the tax paid is part of the cost — no tax box and no
    // split. An expense already holding a tax figure (entered while tax was on) keeps it.
    const taxed = G.taxNow() > 0;
    const jobs = [['', '— Not linked to a job —']].concat(G.all('jobs').filter(j => j.status !== 'cancelled' || j.id === e.jobId).sort((a, b) => b.num - a.num).map(j => [j.id, `${G.jobNo(j)} ${G.customer(j.customerId).name} — ${j.title}`]));
    const s = G.openSheet(`<h2>${isNew ? 'New expense' : 'Edit expense'}</h2><form>
      <div class="grid2">${G.fld('Date', 'date', e.date, 'date', 'required')}${G.sel('Category', 'category', e.category, G.EXPENSE_CATS)}</div>
      ${G.fld('Vendor / store', 'vendor', e.vendor, 'text', 'placeholder="Hardware store, gas station…"')}
      ${taxed ? `<div class="grid2">${G.fld('Total paid (incl. tax) *', 'amount', e.amount, 'number', 'step="0.01" min="0" required inputmode="decimal"')}${G.fld(G.taxName() + ' included', 'tax', e.tax, 'number', 'step="0.01" min="0" inputmode="decimal" placeholder="auto"')}</div>`
        : G.fld('Total paid *', 'amount', e.amount, 'number', 'step="0.01" min="0" required inputmode="decimal"')}
      <div class="grid2">${G.sel('Paid with', 'method', e.method || '', ['', 'Debit', 'Credit card', 'Cash', 'e-Transfer', 'Cheque', 'Other'])}${G.fld('Cheque #', 'chequeNo', e.chequeNo)}</div>
      ${G.sel('Link to job (for job profit)', 'jobId', e.jobId || '', jobs)}
      ${G.area('Note', 'note', e.note)}
      <div class="fld"><span>Receipt photo</span><div class="photos">${e.photoId ? `<img data-photo="${e.photoId}" data-act="viewPhoto" data-id="${e.photoId}" alt="">` : ''}<button type="button" class="addphoto" id="rcpt">${e.photoId ? 'Replace' : '＋📷'}</button></div></div>
      ${G.formEnd('Save', isNew ? '' : '<button type="button" class="btn red" id="delExp">Delete</button>')}</form>`, fd => {
      const amt = r2(fd.get('amount')), rate = +G.db().settings.taxRate || 0;
      const taxIn = !taxed ? (isNew ? 0 : +e.tax || 0) : fd.get('tax') === '' ? r2(amt - amt / (1 + rate / 100)) : r2(fd.get('tax'));
      const j = G.get('jobs', fd.get('jobId'));
      Object.assign(e, { date: fd.get('date'), category: fd.get('category'), vendor: fd.get('vendor').trim(), amount: amt, tax: taxIn, method: fd.get('method'), chequeNo: fd.get('chequeNo').trim(), jobId: fd.get('jobId'), customerId: j ? j.customerId : '', note: fd.get('note').trim() });
      if (isNew) G.add('expenses', e);
      G.save(); G.toast('Expense saved'); G.render();
    });
    G.$('#rcpt').onclick = async () => { const id = await G.takePhoto(); if (id) { e.photoId = id; if (!isNew) G.save(); G.toast('Receipt added'); const img = s.querySelector('.photos img') || document.createElement('img'); img.dataset.photo = id; s.querySelector('.photos').prepend(img); G.fillPhotos(s); } };
    const del = G.$('#delExp');
    if (del) del.onclick = () => { G.closeSheet(); G.undoable('Expense deleted', () => G.remove('expenses', x => x.id === e.id), { ask: 'Delete this expense?', yes: 'Delete', trash: { kind: 'Expense', label: `${e.vendor || e.category || 'Expense'} ${money(e.amount)}`, amount: e.amount } }); };
    G.fillPhotos(s);
  };
  G.act('newExpense', d => G.expenseForm(null, { jobId: d.job || '' }));
  G.act('editExpense', d => G.expenseForm(G.get('expenses', d.id)));

  // Invoices: one Excel file — an Invoices sheet (total, paid, balance worked out) and a Line items
  // sheet where every line carries its invoice #, date and customer so it stands on its own.
  G.act('exportInvoices', () => {
    const list = G.all('invoices').filter(i => i.status !== 'void').slice().sort((a, b) => G.byNumDesc(b, a));
    const inv = [['Invoice #', 'Date', 'Due', 'Customer', 'Subtotal', 'Discount', 'Tax', 'Refund', 'Total', 'Paid', 'Balance', 'Status']]
      .concat(list.map(i => { const t = G.calcDoc(i); return [i.num, i.issued, i.due || '', G.customer(i.customerId).name, t.sub, t.refund ? t.origDisc : t.disc, t.refund ? t.origTax : t.tax, t.refund ? -t.refund : 0, t.total, G.paidOn(i), G.balanceOf(i), G.invStatus(i)]; }));
    const lines = [['Invoice #', 'Date', 'Customer', 'Description', 'Qty', 'Unit price', 'Amount', 'Taxable']]
      .concat(list.flatMap(i => (i.items || []).filter(x => !(x.optional && !x.accepted)).map(x => [i.num, i.issued, G.customer(i.customerId).name, x.desc || x.name || '', +x.qty || 0, +x.price || 0, G.r2((+x.qty || 0) * (+x.price || 0)), x.taxable === false ? 'No' : 'Yes'])));
    const ds = list.map(i => i.issued).filter(Boolean).sort();
    G.xlsxExport({ title: 'Invoices', base: 'InvoiceReport', from: ds[0], to: ds[ds.length - 1], sheets: [{ name: 'Invoices', rows: inv }, { name: 'Line items', rows: lines }] });
  });
  G.act('exportPayments', () => G.xlsxExport({ title: 'Payments', base: 'Payments', sheets: [{ name: 'Payments', rows: [['Date', 'Customer', 'Amount', 'Method', 'Invoice', 'Reference', 'Note']].concat(G.moneyIn().slice().sort((a, b) => a.date.localeCompare(b.date)).map(p => [p.date, G.customer(p.customerId).name, p.amount, p.method, (G.get('invoices', p.invoiceId) || {}).num || 'credit', p.ref, p.note])) }] }));
  G.act('exportJobs', () => G.xlsxExport({ title: 'Jobs', base: 'Jobs', sheets: [{ name: 'Jobs', rows: [['Job #', 'Customer', 'Property', 'Title', 'Schedule', 'Status', 'Billing', 'Price per visit/job', 'Visits done', 'Invoiced', 'Expenses']].concat(G.all('jobs').map(j => [j.num, G.customer(j.customerId).name, G.addressOf(j.propertyId, j.customerId), j.title, G.ruleText(j.rule), j.status, j.billing, G.calcDoc(j).total, G.jobVisits(j.id).filter(v => v.status === 'done').length, G.jobInvoiced(j.id), G.jobExpenses(j.id)])) }] }));
})(window.G);

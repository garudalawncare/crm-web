/* Garuda CRM — More menu, price list, settings, reminders, backup, PIN lock. (Import: importer.js) */
(function (G) {
  'use strict';
  const { h, money } = G;
  const V = G.views = G.views || {};

  V.more = {
    title: 'More', tab: 'more',
    render() {
      const S = G.db().settings;
      // Build 8: what this person's role does not use is not listed (the server refuses it anyway); a hidden screen opened
      // by its address says so (app.js, G.LOCK).
      const sec = (title, items) => { items = items.filter(x => x && (!G.LOCK[x[0].slice(2)] || G.can(G.LOCK[x[0].slice(2)]))); return !items.length ? '' : `<div class="section-h"><h2>${title}</h2></div><div class="list">${items.map(([href, i, t, s]) => `<a class="row" href="${href}"><div class="avatar sm">${i}</div><div class="main"><b>${t}</b>${s ? `<small>${h(s)}</small>` : ''}</div><span class="muted">›</span></a>`).join('')}</div>`; };
      return `<button class="btn block big-btn" data-act="quickCreate">＋ Create new</button>`
        + sec('People', [
          ['#/customers', '👥', 'Customers', (() => { const n = G.all('customers').filter(c => !G.isInactive(c) && !c.prospect).length, pr = G.all('customers').filter(c => c.prospect && !G.isInactive(c)).length; return `${n} customer${n === 1 ? '' : 's'}${pr ? ` · ${pr} prospect${pr === 1 ? '' : 's'}` : ''}`; })()]
          , G.leadsOpen ? ['#/leads', '📥', 'Leads', (() => { const o = G.leadsOpen(), r = o.filter(G.leadNeedsReply).length, a = o.filter(l => !['won', 'lost'].includes(l.status)).length; return `${r} waiting for a reply · ${a} open`; })()] : null
        ]) + sec('Reports', [
        ['#/reports', '📊', 'Reports', 'Invoices paid / unpaid, payments, expenses, profit & ' + G.taxName() + ' — view, PDF or CSV']
      ]) + sec('Work', [
        ['#/jobs', '🔧', 'Jobs', `${G.all('jobs').filter(j => j.status === 'active').length} active · ${G.all('jobs').filter(j => j.status === 'active' && j.rule && j.rule.freq !== 'none').length} recurring`],
        ['#/quotes', '📄', 'Quotes', `${G.all('quotes').filter(q => ['draft', 'sent'].includes(G.quoteStatus(q))).length} open`]
      ]) + sec('Money', [
        ['#/payments', '💵', 'Payments received', ''],
        ['#/expenses', '💸', 'Expenses & receipts', ''],
        ['#/timesheets', '⏱', 'Timesheets', 'Hours worked per job']
      ]) + sec('Setup', [
        ['#/services', '🏷', 'Services & price list', `${G.all('services').length} items`],
        ['#/prices', '🏡', 'Price per cut (properties)', 'Update prices for the season'],
        ['#/settings', '⚙️', 'Business settings', 'Logo, tax, terms, invoice numbers, messages'],
        ['#/docset', '🧾', 'Invoice look (PDF)', 'Header, colours, columns, stamps, payment stub'],
        ['#/reminders', '🔔', 'Reminders', S.notifyMorning ? 'Morning job list at ' + G.fmtTime(S.notifyTime) : 'Off'],
        ['#/leadset', '📥', 'Leads settings', 'Sources, lost reasons, pictures, reply time'],
        ['#/fields', '🧩', 'Custom fields', `${(S.customFields || []).length} field${(S.customFields || []).length === 1 ? '' : 's'}`],
        ['#/import', '📥', 'Import from your old app', 'Customers, old invoices and what was owed at the cutover'],
        ['#/addresses', '📍', 'Address list (offline)', 'Every house number and postal code for address suggestions'],
        ['#/mapscheck', '🗺', 'Maps check', 'Test the Google key here, and what the page refused'],
        ['#/past', '📦', 'Past seasons', (() => { const n = G.all('pastInvoices').length; return n ? n + ' old invoices loaded' : 'Load last season to compare'; })()],
        ['#/duplicates', '🧬', 'Find & merge duplicate customers', ''],
        ['#/deleted', '🗑', 'Deleted items', (() => { const n = G.all('deleted').length; return n ? n + ' in the log · put back what was deleted' : 'Nothing deleted yet'; })()],
        ['#/backup', '💾', 'Backup & restore', S.lastAutoBackup ? 'Last auto backup ' + G.fmtShort(S.lastAutoBackup) : 'Protect your data'],
        ['#/display', '👁', 'Display & text size', 'Choose what each screen shows'],
        ['#/security', '🔒', 'App lock (PIN)', S.pinHash ? 'On' : 'Off'],
        G.syncOn && G.syncOn() && ['owner', 'admin'].includes(G.role()) ? ['#/team', '🧑‍🤝‍🧑', 'Team', (() => { const t = G.phone().team; return t && t.members ? t.members.length + ' people' + ((t.invites || []).length ? ' · ' + t.invites.length + ' invite' + (t.invites.length > 1 ? 's' : '') + ' open' : '') : 'Who is in the team, invites'; })()] : null,
        G.heldCount && ['owner', 'admin'].includes(G.role()) && G.syncOn && G.syncOn() ? ['#/held', '📥', 'Held from the crew', (() => { const n = G.heldCount(); return n ? n + ' waiting for you to accept or discard' : 'Nothing waiting'; })()] : null,
        G.teamDeletesNew && G.isOwner() && G.syncOn && G.syncOn() ? ['#/teamdeletes', '🔎', 'Deleted by the team', (() => { const n = G.teamDeletesNew(); return n ? n + ' new since you last looked' : 'Nothing new'; })()] : null,
        ['#/account', '🔐', 'Account & sync', G.accountLine ? G.accountLine() : '']
      ]) + `<p class="small muted center">Garuda CRM · private · works offline · ${G.syncOn && G.syncOn() ? 'synced with your business\'s server' : 'all data stays on this phone'}</p>`;
    }
  };

  // ---------- display: text size and what each screen shows ----------
  const SCALES = [[0.85, 'Smallest'], [0.9, 'Small'], [0.95, 'Medium'], [1, 'Normal']];
  const GROUPS = [
    ['Today screen', ['todayStrip', 'todayNums', 'todayNext', 'todayTodo', 'todayJobs', 'todayBilling', 'todayOwing', 'todayTomorrow', 'todayMonth']],
    ['Job rows (Today, Schedule, Route)', ['rowAddress', 'rowJob', 'rowTime', 'rowTags']],
    ['Customer page', ['custStats', 'custUpcoming', 'custUnpaid', 'custDetails']],
    ['Route', ['routeMap']]
  ];
  V.display = {
    title: 'Display', tab: 'more',
    render() {
      const sc = +G.db().settings.fsScale || 1;
      const box = (title, keys) => `<div class="section-h"><h2>${h(title)}</h2></div><div class="list">${keys.map(k => `<label class="row"><input type="checkbox" data-act-change="showToggle" data-key="${k}" ${G.show(k) ? 'checked' : ''}><div class="main"><b>${h(G.SHOW[k][0])}</b></div></label>`).join('')}</div>`;
      return `<div class="card"><h3>Text size</h3>
          <div class="seg">${SCALES.map(([v, t]) => `<button type="button" class="${Math.abs(sc - v) < 0.01 ? 'on' : ''}" data-act="fsScale" data-val="${v}">${t}</button>`).join('')}</div>
          <div class="row" style="border:0;padding:0"><div class="avatar">SC</div><div class="main"><b>Sample Customer</b><small>123 Main St, Springfield · Service</small></div><span class="amt">$50.00</span></div>
          <p class="small muted">This changes every screen. Android's own font size still applies on top.</p></div>
        <div class="card"><h3>Schedule · Month view</h3>
          <div class="seg">${[['agenda', 'Agenda'], ['dense', 'Dense']].map(([v, t]) => `<button type="button" class="${(G.db().settings.monthViewStyle || 'agenda') === v ? 'on' : ''}" data-act="monthStyle" data-val="${v}">${t}</button>`).join('')}</div>
          <p class="small muted">Agenda: day numbers with a count, the chosen day's jobs listed below. Dense: every day shows its customers' names; slide sideways to see the whole week.</p></div>
        <p class="small muted pad-l">Untick anything you don't want to see. Nothing is deleted — it is only hidden.</p>
        ${GROUPS.map(([t, keys]) => box(t, keys)).join('')}
        <div class="card"><h3>Addresses</h3>
          <label class="checkline"><input type="checkbox" data-act-change="addrLookup" ${G.db().settings.addrLookup === false ? '' : 'checked'}> Suggest addresses while I type</label>
          <p class="small muted">Addresses already in the app and the address list on this phone come first; then Google suggests addresses near your business address (needs the Google Maps key in Settings → Maps). Picking one also saves where it is, so the property shows on the route map straight away; an address typed out is placed when it is saved.</p></div>
        <button class="btn alt block" data-act="showReset">Show everything again</button>`;
    }
  };
  G.actChange.showToggle = el => { const S = G.db().settings; S.show = S.show || {}; S.show[el.dataset.key] = el.checked ? 1 : 0; G.save(); };
  G.act('monthStyle', d => { G.db().settings.monthViewStyle = d.val === 'dense' ? 'dense' : 'agenda'; G.save(); G.render(); G.toast(d.val === 'dense' ? 'Month view: dense' : 'Month view: agenda'); });
  G.act('fsScale', d => { G.db().settings.fsScale = +d.val; G.save(); G.applyScale(); G.render(); });
  G.actChange.addrLookup = el => { G.db().settings.addrLookup = el.checked; G.save(); G.toast(el.checked ? 'Address suggestions on' : 'Address suggestions off'); };
  G.act('showReset', () => { const S = G.db().settings; S.show = {}; S.fsScale = 1; G.save(); G.applyScale(); G.render(); G.toast('Everything is showing again'); });

  // ---------- invoice look (document settings) ----------
  V.docset = {
    title: 'Invoice look', tab: 'more',
    render() {
      const S = G.db().settings, D = Object.assign({}, G.DOC_DEFAULTS, S.doc || {});
      const seg = (k, opts) => `<div class="seg">${opts.map(([v, t]) => `<button type="button" class="${D[k] === v ? 'on' : ''}" data-act="docSet" data-k="${k}" data-val="${v}">${t}</button>`).join('')}</div>`;
      const tick = (k, t) => `<label class="checkline"><input type="checkbox" data-act-change="docTick" data-k="${k}" ${D[k] ? 'checked' : ''}> ${t}</label>`;
      return `<p class="small muted pad-l">Company name, phone, email, website, address and ${h(G.taxName())} number come from Business settings. Changes apply to PDFs made from now on — an invoice already sent keeps the look it was sent with.</p>
        <div class="card"><h3>Header</h3>
          <div class="fld"><span>Layout</span>${seg('layout', [['basic', 'Basic'], ['compact', 'Compact'], ['env1', '#10 single window'], ['env2', '#10 dual window']])}</div>
          <div class="fld"><span>Style</span>${seg('style', [['modern', 'Modern'], ['clean', 'Clean']])}</div>
          <label class="fld"><span>Header colour</span><input type="color" value="${h(D.headerColor)}" data-act-change="docColor"></label>
          <div class="fld"><span>Logo size</span>${seg('logoSize', [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']])}</div>
          <p class="small muted">${S.hasLogo ? 'Logo added (Business settings).' : 'No logo — the company name is used. Add one in Business settings if you want.'}</p>
          ${tick('showPhone', 'Show phone')}${tick('showEmail', 'Show email')}${tick('showWebsite', 'Show website')}</div>
        <div class="card"><h3>Line items</h3>${tick('showQty', 'Show quantities')}${tick('showUnitPrice', 'Show unit prices')}${tick('showLineTotal', 'Show line totals')}
          <p class="small muted">Can be changed for one invoice too: invoice → More… → Client view.</p></div>
        <div class="card"><h3>Extras</h3>${tick('showPaidDate', 'Show the paid date on paid invoices')}${tick('accountBalance', 'Show the account balance (all invoices) under the invoice balance')}
          ${tick('lateStamp', '"PAST DUE" stamp on overdue invoices')}${tick('paymentStub', 'Return payment stub (#8 envelope) on unpaid invoices')}
          <div class="fld"><span>Footer text size</span>${seg('footerSize', [[7, 'Small'], [8, 'Normal'], [9.5, 'Large']])}</div></div>
        <button class="btn block" data-act="docPreview">📄 Preview with your latest invoice</button>`;
    }
  };
  const docSave = (k, v) => { const S = G.db().settings; S.doc = Object.assign({}, S.doc || {}, { [k]: v }); G.save(); };
  G.act('docSet', d => { docSave(d.k, d.k === 'footerSize' ? +d.val : d.val); G.render(); });
  G.actChange.docTick = el => docSave(el.dataset.k, el.checked);
  G.actChange.docColor = el => docSave('headerColor', el.value);
  G.act('docPreview', () => { const inv = G.all('invoices').filter(i => i.status !== 'void').sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
    if (!inv) { G.warn('Make an invoice first'); return; }
    G.pdfInvoice(Object.assign({}, inv, { docSnap: null })); });

  // ---------- services / price list ----------
  V.services = {
    title: 'Price list', tab: 'more',
    render() {
      const list = G.all('services').slice().sort((a, b) => (a.category || '').localeCompare(b.category || '') || (a.sort || 0) - (b.sort || 0) || a.name.localeCompare(b.name));
      const cats = [...new Set(list.map(s => s.category || 'Other'))];
      return `<p class="small muted pad-l">Pick these when building quotes, jobs and invoices.</p>
        ${cats.map(cat => `<div class="section-h"><h2>${h(cat)}</h2></div><div class="list">${list.filter(s => (s.category || 'Other') === cat).map(s => `<div class="row" data-act="editService" data-id="${s.id}"><div class="main"><b>${h(s.name)}</b><small>${s.type === 'product' ? 'Product · ' : ''}${h(s.desc || '')}${+s.cost ? ' · cost ' + money(s.cost) : ''}${s.taxable === false ? ' · no tax' : ''}</small></div><span class="amt">${+s.price ? money(s.price) : '<span class="gold-t">Set price</span>'}<small class="muted"> /${h(s.unit || 'job')}</small></span></div>`).join('')}</div>`).join('') || G.empty('No services yet.')}
        <button class="btn block" data-act="editService">+ Add service or product</button>
        <button class="btn alt block" data-act="bulkPrice">Change all prices by %</button>`;
    }
  };
  G.act('editService', d => {
    const sv = G.get('services', d.id), isNew = !sv, s = sv || { taxable: true, unit: 'job', type: 'service' };
    const cats = [...new Set(G.all('services').map(x => x.category).filter(Boolean))];
    G.openSheet(`<h2>${isNew ? 'New item' : 'Edit item'}</h2><form>
      ${G.fld('Name *', 'name', s.name, 'text', 'required')}
      <div class="grid2">${G.sel('Type', 'type', s.type || 'service', [['service', 'Service'], ['product', 'Product']])}${G.fld('Category', 'category', s.category, 'text', 'list="catList"')}</div>
      <datalist id="catList">${cats.map(c => `<option value="${h(c)}">`).join('')}</datalist>
      <div class="grid3">${G.fld('Price (optional)', 'price', +s.price ? s.price : '', 'number', 'step="0.01" inputmode="decimal" placeholder="Set per customer"')}${G.sel('Per', 'unit', s.unit, ['job', 'visit', 'hour', 'sq ft', 'yard', 'bag', 'each', 'month', 'season'])}${G.fld('Your cost', 'cost', s.cost || '', 'number', 'step="0.01" inputmode="decimal"')}</div>
      ${G.fld('Description', 'desc', s.desc)}
      <label class="checkline" ${G.taxInUse() ? '' : 'hidden'}><input type="checkbox" name="taxable" ${s.taxable === false ? '' : 'checked'}> Charge ${h(G.taxName())}</label>
      ${G.formEnd('Save', isNew ? '' : '<button type="button" class="btn red" id="delSvc">Delete</button>')}</form>`, fd => {
      Object.assign(s, { name: fd.get('name').trim(), type: fd.get('type'), category: fd.get('category').trim(), price: +fd.get('price') || 0, unit: fd.get('unit'), cost: +fd.get('cost') || 0, desc: fd.get('desc').trim(), taxable: !!fd.get('taxable') });
      if (isNew) { s.sort = G.all('services').length; G.add('services', s); }
      G.save(); G.render();
    });
    const del = G.$('#delSvc');
    if (del) del.onclick = () => { G.closeSheet(); G.undoable('Item deleted', () => G.remove('services', x => x.id === s.id), { ask: 'Delete this item from the price list?', yes: 'Delete', trash: { kind: 'Price list item', label: s.name } }); };
  });
  G.act('bulkPrice', () => {
    G.openSheet(`<h2>Change all prices</h2><form>${G.fld('By % (e.g. 5 or -10)', 'pct', 5, 'number', 'step="0.5" required')}<p class="small muted">Rounds to the nearest dollar. Existing jobs and invoices keep their prices.</p>${G.formEnd('Apply')}</form>`, fd => {
      const pct = +fd.get('pct') || 0;
      G.undoable(`Prices changed by ${pct}%`, () => G.all('services').forEach(s => { s.price = Math.round(s.price * (1 + pct / 100)); }));
    });
  });

  // ---------- settings ----------
  V.settings = {
    title: 'Settings', tab: 'more',
    render() {
      const S = G.db().settings;
      return `<form id="setForm">
        <div class="card"><h3>Business</h3>
        <div class="logo-row"><img id="logoImg" alt="" ${S.hasLogo ? 'data-photo="logo"' : 'src="icons/icon-192.png"'}><div><button type="button" class="btn alt" id="logoBtn">${S.hasLogo ? 'Change logo' : 'Upload logo'}</button>${S.hasLogo ? '<button type="button" class="btn alt" id="logoDel">Use default</button>' : ''}<div class="small muted">Shown on invoices and quotes</div></div></div>
        ${G.fld('Business name', 'bizName', S.bizName)}${G.fld('Your name', 'owner', S.owner)}
        <div class="grid2">${G.fld('Phone', 'phone', S.phone, 'tel')}${G.fld('Email', 'email', S.email, 'email')}</div>
        ${G.fld('Address', 'address', S.address)}${G.fld('Website', 'website', S.website)}</div>
        ${G.taxChangeCard()}<div class="card"><h3>Tax</h3>
        <p class="small muted">Not registered? Keep the rate at 0 — nothing is charged and no tax line shows. When you register, enter the rate and the day you start charging it: invoices dated before that day have no tax, invoices from that day on do. Jobs always use the current rate. Invoices already made never change; quotes keep theirs until you update them on the Tax change list.</p>
        <div class="grid2">${G.fld('Tax name (e.g. HST, GST)', 'taxLabel', S.taxLabel || '')}${G.fld('Rate % (0 = not charging)', 'taxRate', S.taxRate, 'number', 'step="0.001" min="0"')}</div>
        ${G.fld('Charge from', 'taxFrom', S.taxFrom && S.taxFrom > G.today() ? S.taxFrom : G.today(), 'date')}
        ${S.taxFrom && S.taxFrom > G.today() && +S.taxBefore !== +S.taxRate ? `<p class="small"><b>${h(G.taxName())} ${+S.taxRate}% starts ${h(G.fmtDateY(S.taxFrom))}.</b> Until then ${+S.taxBefore}%.</p>` : ''}
        ${G.fld('HST / business number (shown on invoices)', 'taxNo', S.taxNo)}</div>
        <div class="card"><h3>Maps</h3>
        <label class="checkline"><input type="checkbox" name="googleUse" ${S.googleOff ? '' : 'checked'}> Use Google Maps</label>
        <p class="small muted">Off: nothing is asked of Google on any phone or on the web — no map, no address suggestions, no drive times; Optimize orders stops by straight-line distance. The key below stays saved for when you turn it back on.</p>
        ${G.fld('Google Maps key', 'googleKey', S.googleKey || '', 'text', 'autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste the key from your Google Cloud project"')}
        <p class="small muted">Used for the route map, address suggestions and drive times. Empty: no map, and Optimize orders stops by straight-line distance. Every phone of the business uses this key.</p></div>
        <div class="card"><h3>Job costing</h3>${G.fld('Labour cost per hour ($) — used for job profit', 'labourRate', S.labourRate || '', 'number', 'step="0.01" min="0" inputmode="decimal"')}</div>
        <div class="card"><h3>Invoices & quotes</h3>
        <div class="grid2">${G.fld('Next invoice #', 'nextInvoice', S.nextInvoice, 'number')}${G.fld('Next quote #', 'nextQuote', S.nextQuote, 'number')}</div>
        <div class="grid2">${G.sel('Default payment terms', 'payTerm', S.payTerm, G.TERMS.map(t => [t[0], t[1]]))}${G.fld('Quotes valid (days)', 'quoteValidDays', S.quoteValidDays, 'number', 'min="1"')}</div>
        ${G.sel('Recurring visits on invoices', 'invoiceLines', S.invoiceLines, [['per_visit', 'One line per visit, with its date'], ['combined', 'One combined line per service']])}
        <label class="checkline"><input type="checkbox" name="autoApplyCredit" ${S.autoApplyCredit ? 'checked' : ''}> Use customer credit automatically on new invoices</label>
        <p class="small muted">Off (recommended): the invoice shows "💳 credit available — Apply" and nothing is used until you tap it.</p>
        ${G.area('Invoice footer / how to pay', 'terms', S.terms)}
        ${G.area('Quote footer', 'quoteTerms', S.quoteTerms)}</div>
        <div class="card"><h3>Text message templates</h3><p class="small muted">Used by the "On my way" and "Remind" buttons. They open your messages app — nothing is sent automatically. Placeholders: [first_name] [business] [address] [invoice_number] [balance] [email] [due_date]</p>
        ${G.area('On my way', 'onMyWayText', S.onMyWayText)}
        ${G.area('Payment reminder', 'reminderText', S.reminderText)}
        ${G.fld('Google review link', 'reviewLink', S.reviewLink, 'url', 'placeholder="https://g.page/r/…/review"')}
        ${G.area('Review request ([review_link] is replaced)', 'reviewText', S.reviewText)}
        <p class="small muted">With a review link set, a ⭐ Review button appears after a job is paid.</p></div>
        <button class="btn block">Save settings</button></form>`;
    },
    after(root) {
      root.querySelector('#setForm').onsubmit = e => {
        e.preventDefault();
        const S = G.db().settings, fd = new FormData(e.target);
        // Invoice / quote numbers can never go back to a number already used.
        const maxInv = Math.max(0, ...G.all('invoices').map(i => +i.num || 0)), maxQ = Math.max(0, ...G.all('quotes').map(q => +q.num || 0));
        if (+fd.get('nextInvoice') <= maxInv) { G.warn(`Next invoice # must be above ${maxInv} (already used)`); return; }
        if (+fd.get('nextQuote') <= maxQ) { G.warn(`Next quote # must be above ${maxQ} (already used)`); return; }
        const t = G.today(), nowRate = G.rateOn(t), oldRate = +S.taxRate || 0, oldFrom = S.taxFrom || '';
        for (const [k, v] of fd) { if (k === 'taxFrom') continue; if (['taxRate', 'nextQuote', 'nextInvoice', 'quoteValidDays', 'labourRate'].includes(k)) { if (v !== '') S[k] = +v; } else S[k] = String(v).trim(); }
        G.setTaxRate(S, oldRate, oldFrom, nowRate, fd.get('taxFrom') || t);
        S.autoApplyCredit = !!fd.get('autoApplyCredit');
        if (fd.get('googleUse')) delete S.googleOff; else S.googleOff = true; delete S.googleUse;   // the Maps switch: off is stored, on is the default
        G.fixSettings(S);
        if (G.gmapsReset) { const waits = !S.googleOff && G.gmapsKeyWaits(); G.gmapsReset(); if (waits) { G.save(); G.toast('Settings saved · the new Maps key is used by the map from the next app start'); G.render(); return; } }
        G.save(); G.toast('Settings saved'); G.render();
      };
      root.querySelector('#logoBtn').onclick = async () => {
        const id = await G.takePhoto(); if (!id) return;
        await G.photoPut('logo', await G.photoGet(id)); await G.photoDel(id);
        G.db().settings.hasLogo = true; G.logoSet && G.logoSet(true); G.logoChanged && G.logoChanged(); G.save(); G.render(); G.toast('Logo saved');
      };
      const del = root.querySelector('#logoDel');
      if (del) del.onclick = async () => { await G.photoDel('logo'); G.db().settings.hasLogo = false; G.logoSet && G.logoSet(false); G.logoChanged && G.logoChanged(); G.save(); G.render(); };
    }
  };

  // ---------- reminders (local notifications) ----------
  V.reminders = {
    title: 'Reminders', tab: 'more',
    render() {
      const S = G.db().settings, native = !!(G.native() && G.native().LocalNotifications);
      return `<form id="remForm" class="card">
        <p class="small muted">Phone notifications from the app itself — they work offline and are only for you.</p>
        <label class="checkline"><input type="checkbox" name="notifyMorning" ${S.notifyMorning ? 'checked' : ''}> Morning job list (e.g. "Today: 6 jobs, first 9:00 AM Raj Patel")</label>
        ${G.fld('Time', 'notifyTime', S.notifyTime, 'time')}
        <label class="checkline"><input type="checkbox" name="notifyOverdue" ${S.notifyOverdue ? 'checked' : ''}> Monday reminder of overdue invoices</label>
        <label class="checkline"><input type="checkbox" name="notifyQuotes" ${S.notifyQuotes ? 'checked' : ''}> Follow up on quotes sent 7 days ago with no answer</label>
        <label class="checkline"><input type="checkbox" name="notifyReminders" ${S.notifyReminders ? 'checked' : ''}> Payment reminder due: notify me 3, 7 and 14 days after an invoice is due (tap it to open the reminder text)</label>
        <button class="btn block">Save</button>
        ${native ? '' : '<p class="small muted">Notifications only work in the Android app.</p>'}</form>
        <div class="card"><h3>📍 Arrival</h3>
        <label class="checkline"><input type="checkbox" id="arrN" ${S.arrivalNudge === false ? '' : 'checked'}> Offer to clock in when I arrive at a job</label>
        <p class="small muted">While the app is open, it checks your position and shows a one-tap <b>Clock in</b> when you reach a job — and <b>Clock out</b> once you drive away. Nothing runs in the background and your location never leaves the phone.</p>
        <p class="small muted">It works for properties with a saved location. You don't have to do anything: the first time you clock in at a property, its location is saved.</p>
        <div id="arrPermBox"></div></div>`;
    },
    after(root) {
      const arr = root.querySelector('#arrN');
      arr.onchange = () => { G.db().settings.arrivalNudge = arr.checked; G.save(); G.syncArrivalWatch(); G.toast(arr.checked ? 'Arrival nudge on' : 'Arrival nudge off'); };
      // Only offer the button when Android has not granted location yet.
      (async () => {
        let st = 'prompt';
        try { st = (await navigator.permissions.query({ name: 'geolocation' })).state; } catch (e) { /* older WebView */ }
        if (st === 'granted' || G.db().settings.arrivalOk) return;
        root.querySelector('#arrPermBox').innerHTML = st === 'denied'
          ? '<p class="small muted">Location is blocked for this app. Turn it on in Android Settings → Apps → Garuda CRM → Permissions → Location.</p>'
          : '<button class="btn alt block" id="arrPerm">Allow location</button>';
        const bt = root.querySelector('#arrPerm');
        if (bt) bt.onclick = async () => {
          try { await G.here(); G.db().settings.arrivalOk = true; G.save(); G.syncArrivalWatch(); G.toast('Location allowed ✓'); G.render(); }
          catch (e) { G.warn('Could not get your location: ' + (e.message || 'permission denied')); }
        };
      })();
      root.querySelector('#remForm').onsubmit = async e => {
        e.preventDefault(); const S = G.db().settings, fd = new FormData(e.target);
        S.notifyReminders = !!fd.get('notifyReminders'); S.notifyMorning = !!fd.get('notifyMorning'); S.notifyOverdue = !!fd.get('notifyOverdue'); S.notifyQuotes = !!fd.get('notifyQuotes'); S.notifyTime = fd.get('notifyTime') || '07:00';
        G.save(); await G.scheduleNotifications(true); G.toast('Reminders saved');
      };
    }
  };
  // Re-plan the next 14 days of notifications. Cheap, runs after changes and at startup.
  G.scheduleNotifications = async function (ask) {
    const P = G.native(); if (!P || !P.LocalNotifications) return;
    const LN = P.LocalNotifications, S = G.db().settings;
    try {
      let perm = await LN.checkPermissions();
      if (perm.display !== 'granted' && ask) perm = await LN.requestPermissions();
      if (perm.display !== 'granted') return;
      const pending = await LN.getPending();
      if (pending.notifications.length) await LN.cancel({ notifications: pending.notifications.map(n => ({ id: n.id })) });
      const list = [], [hh, mm] = (S.notifyTime || '07:00').split(':').map(Number), now = new Date();
      const at = (d, H, M) => { const x = G.parse(d); x.setHours(H, M, 0, 0); return x; };
      for (let i = 0; i < 14; i++) {
        const d = G.addDays(G.today(), i);
        if (S.notifyMorning) {
          const vs = G.visitsOn(d).filter(v => v.status === 'scheduled'), when = at(d, hh, mm);
          if (vs.length && when > now) {
            const f = vs[0], c = G.customer((G.get('jobs', f.jobId) || {}).customerId);
            list.push({ id: 1000 + i, title: `Today: ${vs.length} job${vs.length > 1 ? 's' : ''}`, body: `First: ${[G.fmtTime(f.time), c.name].filter(Boolean).join(' ')}`, schedule: { at: when, allowWhileIdle: true } });
          }
        }
        if (S.notifyOverdue && G.dow(d) === 1) {
          const od = G.all('invoices').filter(inv => G.isOpenInv(inv) && inv.due && inv.due < d), when = at(d, 9, 0);
          if (od.length && when > now) list.push({ id: 2000 + i, title: `${od.length} overdue invoice${od.length > 1 ? 's' : ''}`, body: `${money(od.reduce((s, x) => s + G.balanceOf(x), 0))} owing — open "Who owes me"`, schedule: { at: when, allowWhileIdle: true } });
        }
      }
      if (S.notifyQuotes) {
        G.all('quotes').filter(q => q.status === 'sent' && q.sentAt).forEach((q, k) => {
          const when = at(G.addDays(q.sentAt, 7), 10, 0);
          if (when > now && k < 50) list.push({ id: 3000 + k, title: 'Follow up on a quote', body: `Quote ${G.docNo(q)} for ${G.customer(q.customerId).name} — ${money(G.calcDoc(q).total)}`, schedule: { at: when } });
        });
      }
      if (S.notifyReminders) {
        let k = 0;
        G.all('invoices').filter(G.isOpenInv).forEach(inv => [3, 7, 14].forEach(n => {
          const when = at(G.addDays(inv.due || inv.issued, n), 9, 30), c = G.customer(inv.customerId);
          if (when > now && when < new Date(Date.now() + 15 * 86400000) && k < 60) list.push({ id: 4000 + k++, title: `Reminder due: ${c.name}`, body: `Invoice ${G.docNo(inv)} is ${G.nDays(n)} overdue · ${money(G.balanceOf(inv))}. Tap to text a reminder.`, schedule: { at: when, allowWhileIdle: true }, extra: { invoiceId: inv.id } });
        }));
      }
      // Private channel: on a locked phone the notification shows no customer names or amounts.
      try { await LN.createChannel({ id: 'garuda', name: 'Garuda CRM reminders', importance: 4, visibility: 0 }); list.forEach(n => { n.channelId = 'garuda'; }); } catch (e) { /* older Android: default channel */ }
      if (list.length) await LN.schedule({ notifications: list });
    } catch (e) { /* notifications are best effort */ }
  };

  // ---------- backup ----------
  V.backup = {
    title: 'Backup', tab: 'more',
    render() {
      const S = G.db().settings, native = !!G.native();
      const n = k => G.all(k).length;
      return `<div class="card"><h3>On this phone</h3>
          <p class="small">${n('customers')} customers · ${n('properties')} properties · ${n('jobs')} jobs · ${n('visits')} visits · ${n('quotes')} quotes · ${n('invoices')} invoices · ${n('payments')} payments · ${n('expenses')} expenses</p>
          <p class="small muted">⚠ Uninstalling the app or clearing its storage deletes this data. Keep backups.</p></div>
        ${native ? `<div class="card"><h3>Automatic daily backup</h3>
          <label class="checkline"><input type="checkbox" id="autoB" ${S.autoBackup ? 'checked' : ''}> Save an encrypted backup every day to <b>Documents/GarudaCRM</b></label>
          <p class="small muted">${S.backupPass ? '🔒 Locked with your backup password. <a href="#" data-act="backupPass">Change password</a>' : '⚠ No backup password yet — backups stay inside the app only. <a href="#" data-act="backupPass">Set a password</a>'}</p>
          <p class="small muted">${S.lastAutoBackup ? `Last: ${G.fmtDateY(S.lastAutoBackup)} (${h(S.lastBackupWhere || '')})` : 'No automatic backup yet.'} Keeps the last 14 days.</p>
          <button class="btn alt block" data-act="backupNow">Back up now</button></div>` : ''}
        <div class="card"><h3>Save a backup file</h3><p class="small muted">Share it to Google Drive or email it to yourself so it survives a lost phone.${S.backupPass ? '' : ' Add a password to encrypt it.'}</p>
          ${S.backupPass ? '<p class="small" id="bpassUsed">🔒 Encrypted with your backup password (the same one as the daily backups).</p>' : G.fld('Password (optional, remember it!)', 'bpass', '', 'password', 'id="bpass" autocomplete="new-password"')}
          <label class="checkline"><input type="checkbox" id="bphotos"> Include photos (bigger file)</label>
          <button class="btn block" data-act="exportBackup">Save backup file</button></div>
        ${G.syncOn && G.syncOn() ? `<div class="card"><h3>Download the business's books again</h3>
          <p class="small muted">With sync on, the server holds the business's books: a backup file cannot replace them. This sends what is waiting on this phone first, then puts the server's books on this phone again. It needs a signal.</p>
          <button class="btn alt block" data-act="downloadAgain">Download the business's books again</button>
          <p class="small muted">Restoring a backup file is for a phone that does not sync.</p></div>`
        : `<div class="card"><h3>Restore</h3><p class="small muted">Replaces everything in the app with the backup file (works with all older versions too).</p>
          <input type="file" id="importFile" accept="application/json,.json"></div>`}
        <div class="card"><h3>Start over</h3><button class="btn red block" data-act="resetAll">Erase all data</button></div>`;
    },
    after(root) {
      const ab = root.querySelector('#autoB');
      if (ab) ab.onchange = async () => {
        const S = G.db().settings;
        if (ab.checked && !S.backupPass && !(await askBackupPass())) { ab.checked = false; return; }
        S.autoBackup = ab.checked; G.save(); G.render();
      };
      const imp = root.querySelector('#importFile'); if (imp) imp.onchange = async e => {
        const f = e.target.files[0]; if (!f) return;
        try {
          let txt = await f.text();
          if (G.isEncrypted(txt)) {
            const pass = await G.prompt('This backup is password protected', 'Password', 'password');
            if (!pass) return;
            try { txt = await G.decrypt(txt, pass); } catch (err) { G.warn('Wrong password'); return; }
          }
          const d = JSON.parse(txt), count = (d.customers || d.clients || []).length;
          if (!(await G.confirm(`Restore backup with ${count} customers? Everything on this phone will be replaced.`, 'Restore'))) return;
          await G.importData(txt); G.go('#/');
          // The PIN belongs to the phone, not the backup: a phone without one gets a short note.
          if (!G.db().settings.pinHash) G.warnAct('Backup restored. No PIN on this phone — set one in More → App lock.', 'Set PIN', () => G.go('#/security'));
        } catch (err) { G.warn('That file is not a valid Garuda CRM backup'); }
      };
    }
  };
  // The password for automatic backups stays in the app's private storage; the backup files hold only ciphertext.
  async function askBackupPass() {
    const p1 = await G.prompt('Backup password (at least 6 characters). You need it to restore — write it down.', 'Password', 'password');
    if (!p1) return false;
    if (p1.length < 6) { G.warn('Use at least 6 characters'); return false; }
    const p2 = await G.prompt('Type the backup password again', 'Password', 'password');
    if (p1 !== p2) { G.warn("Passwords don't match"); return false; }
    G.db().settings.backupPass = p1; G.save(); G.toast('Backup password saved 🔒'); return true;
  }
  G.askBackupPass = askBackupPass;   // the first upload (sync build 4) starts with an encrypted backup
  G.act('backupPass', async () => { await askBackupPass(); G.render(); });
  G.act('exportBackup', async () => {
    // The stored backup password is used automatically (one password for all backups); without one, a
    // password typed here is optional and saving unencrypted is warned about, as before.
    const pass = G.db().settings.backupPass || (G.$('#bpass') || {}).value || '', photos = !!(G.$('#bphotos') || {}).checked;
    if (!pass && !(await G.confirm('No password: anyone who gets this file can read all your customers and invoices. Save it unencrypted?', 'Save anyway'))) return;
    G.toast('Preparing backup…');
    let data = await G.exportData(photos);
    if (pass) data = await G.encrypt(data, pass);
    G.saveFile(`garuda-crm-backup-${G.today()}${pass ? '-locked' : ''}.json`, data, 'application/json');
  });
  G.act('backupNow', async () => { const w = await G.autoBackup(true); G.warn(w ? 'Backup saved to ' + w : 'Backup failed'); G.render(); });
  G.act('custCsv', () => {
    const rows = [['Name', 'Business', 'Phone', 'Mobile', 'Email', 'Billing address', 'Properties', 'Price per cut', 'Tags', 'Balance', 'Credit', 'Deposits held', 'Lifetime paid', 'Payment terms', 'Notes']]
      .concat(G.all('customers').map(c => [c.name, c.company, c.phone, c.phone2, c.email, c.billingAddress, G.propsOf(c.id).map(p => p.address).join(' | '), G.propsOf(c.id).map(p => p.pricePerCut || '').join(' | '), (c.tags || []).join('; '), G.customerBalance(c.id), G.customerCredit(c.id), G.r2(G.heldDeposits(c.id).reduce((s, p) => s + p.amount, 0)), G.customerLifetime(c.id), G.termLabel(G.custTerm(c.id)), c.notes]));
    G.xlsxExport({ title: 'Customers', base: 'Customers', sheets: [{ name: 'Customers', rows: rows }] });
  });
  G.act('resetAll', async () => {
    if (!(await G.confirm('Erase ALL data on this phone?', 'Erase'))) return;
    if (!(await G.confirm('Are you sure? This cannot be undone. Make a backup first.', 'Yes, erase everything'))) return;
    await G.resetAll(); G.go('#/');
  });

  // Import (customers, old invoices, what was owed at the cutover): js/importer.js (sync step 2, build 6).

  // ---------- address list for offline suggestions (file made with tools/addrlist.py) ----------
  let addrPending = null;
  const nfmt = n => Number(n || 0).toLocaleString('en-CA');
  const cityList = cs => cs.slice(0, 12).map(c => `${h(c[0])} ${nfmt(c[2])}`).join(' · ') + (cs.length > 12 ? ` · and ${cs.length - 12} more` : '');
  G.act('downloadAgain', async () => {
    if (!(await G.confirm('Download the business’s books again? What waits on this phone is sent first; then this phone holds the server’s books.', 'Download again', false))) return;
    G.toast('Downloading the business’s books…');
    const r = await G.downloadAgain(); if (!r.ok) { G.warn(r.error); return; }
    G.go('#/');
  });
  V.addresses = {
    title: 'Address list', tab: 'more',
    render() {
      addrPending = null;
      return `<div class="card"><h3>Address list (offline)</h3>
        <p class="small">Load a file with every street address in your area — house numbers, postal codes and map spots. Address suggestions then come from this phone first: they work with no signal and fill in the postal code. The online search is only used when the list has nothing.</p>
        <ol class="steps small"><li>Get the address list file for your area (made from the national address register with the app's address-list tool).</li><li>Save it to your phone (Drive / email), then pick it below — you will see a preview first.</li></ol>
        <input type="file" id="addrFile" accept=".gz,.txt,application/gzip,application/x-gzip,text/plain"></div>
        <div id="addrPreview"></div><div class="section-h"><h2>On this phone</h2></div><div id="addrLoaded"><p class="small muted pad-l">Checking…</p></div>`;
    },
    after(root) {
      const shown = root.querySelector('#addrLoaded');
      G.addrInfo().then(m => {
        shown.innerHTML = m ? `<div class="card" id="addrMeta"><b>${nfmt(m.count)} addresses · ${nfmt(m.streets)} streets · ${m.cities.length} ${m.cities.length === 1 ? 'city' : 'cities'}</b>
          <p class="small">${h(m.name || '')}${m.name ? ' · ' : ''}loaded ${h(new Date(m.loadedAt).toLocaleDateString('en-CA', { dateStyle: 'medium' }))}</p>
          <p class="small muted">${cityList(m.cities)}</p>${m.source ? `<p class="small muted">Source: ${h(m.source)}</p>` : ''}
          <button class="btn red sm" data-act="addrRemove">Remove</button></div>` : G.empty('No address list loaded. Suggestions use the addresses you already have, then the online search.');
      });
      root.querySelector('#addrFile').onchange = async e => {
        const f = e.target.files[0]; if (!f) return;
        const prev = root.querySelector('#addrPreview');
        prev.innerHTML = '<div class="card"><p class="small">Reading the file…</p></div>';
        try { addrPending = G.addrParse(await G.addrReadFile(f)); }
        catch (err) { addrPending = null; prev.innerHTML = ''; G.warn(err && /address|unpack/.test(err.message) ? err.message : 'Could not read that file'); return; }
        const P = addrPending, cs = P.cities.filter(c => c.n).map(c => [c.name, c.prov, c.n]).sort((a, b) => b[2] - a[2]);
        prev.innerHTML = `<div class="card" id="addrPrev"><h3>Preview — nothing saved yet</h3>
          <div class="stats"><div class="stat"><b>${nfmt(P.count)}</b><span>Addresses</span></div><div class="stat"><b>${nfmt(P.streets.length)}</b><span>Streets</span></div><div class="stat"><b>${cs.length}</b><span>${cs.length === 1 ? 'City' : 'Cities'}</span></div></div>
          ${P.name ? `<p class="small"><b>${h(P.name)}</b></p>` : ''}<p class="small muted">${cityList(cs)}</p>
          ${P.source ? `<p class="small muted">Source: ${h(P.source)}</p>` : ''}
          <p class="small">Replaces any address list already on this phone. Your customers and their addresses are not changed.</p>
          <button class="btn block" id="addrGo">Load ${nfmt(P.count)} addresses</button></div>`;
        prev.querySelector('#addrGo').onclick = async ev => {
          ev.target.disabled = true; ev.target.textContent = 'Loading…';
          try { const m = await G.addrLoad(addrPending); addrPending = null; G.toast(`Address list loaded: ${nfmt(m.count)} addresses`); G.render(); }
          catch (err) { ev.target.disabled = false; ev.target.textContent = 'Try again'; G.warn('Could not save the address list (phone storage full?)'); }
        };
      };
    }
  };
  G.act('addrRemove', async () => {
    if (!(await G.confirm('Remove the address list from this phone? Suggestions will use the online search again. Your customers are not changed.', 'Remove'))) return;
    await G.addrRemove(); G.toast('Address list removed'); G.render();
  });

  // ---------- PIN lock ----------
  V.security = {
    title: 'App lock', tab: 'more',
    render() {
      const on = !!G.db().settings.pinHash;
      return `<div class="card"><h3>PIN lock is ${on ? 'ON' : 'OFF'}</h3>
        <p class="small muted">Asks for a 4–6 digit PIN when the app opens or comes back after a minute in the background.</p>
        <button class="btn block" data-act="setPin">${on ? 'Change PIN' : 'Turn on PIN'}</button>
        ${on ? '<div style="height:8px"></div><button class="btn red block" data-act="clearPin">Turn off PIN</button>' : ''}</div>
        <p class="small muted">If you forget the PIN you'll need to clear the app's data and restore a backup.</p>`;
    }
  };
  G.act('setPin', () => {
    G.openSheet(`<h2>Set PIN</h2><form>${G.fld('New PIN (4–6 digits)', 'p1', '', 'password', 'inputmode="numeric" pattern="[0-9]{4,6}" required autocomplete="off"')}
      ${G.fld('Repeat PIN', 'p2', '', 'password', 'inputmode="numeric" pattern="[0-9]{4,6}" required autocomplete="off"')}${G.formEnd('Save PIN')}</form>`, async fd => {
      if (fd.get('p1') !== fd.get('p2')) { G.warn("PINs don't match"); return false; }
      const S = G.db().settings; S.pinHash = await G.hashPin(fd.get('p1')); S.pinLen = fd.get('p1').length; S.pinFails = 0; S.pinLockUntil = 0; G.save(); G.toast('PIN lock on'); G.render();
    });
  });
  G.act('clearPin', () => { const S = G.db().settings; S.pinHash = ''; S.pinLen = 0; G.save(); G.toast('PIN lock off'); G.render(); });
  G.showLock = function () {
    if (!G.db().settings.pinHash || document.getElementById('lock')) return;
    const el = document.createElement('div'); el.id = 'lock';
    el.innerHTML = `<div class="lock-box"><img src="icons/icon-192.png" alt=""><h2>Garuda CRM</h2><p class="muted">Enter your PIN</p>
      <input type="password" inputmode="numeric" maxlength="6" id="pinIn" autocomplete="off"><div class="lock-err" id="pinErr"></div></div>`;
    document.body.appendChild(el);
    const inp = el.querySelector('#pinIn'), err = el.querySelector('#pinErr'), S = G.db().settings;
    const wait = () => Math.max(0, (+S.pinLockUntil || 0) - Date.now());
    let t = null;
    const tick = () => {
      clearTimeout(t); const w = wait();
      inp.disabled = !!w;
      if (w) { err.textContent = `Too many wrong PINs. Try again in ${w > 60000 ? Math.ceil(w / 60000) + ' min' : Math.ceil(w / 1000) + ' s'}.`; t = setTimeout(tick, 1000); }
      else if (/Too many/.test(err.textContent)) { err.textContent = ''; inp.focus(); }
    };
    setTimeout(() => inp.focus(), 50); tick();
    let busy = false;
    inp.oninput = async () => {
      if (wait() || busy) { inp.value = ''; return; }
      const v = inp.value, need = +S.pinLen || 0;
      if (v.length < (need || 4)) return;
      busy = true; const ok = await G.checkPin(v, S.pinHash); busy = false;
      if (ok) {
        clearTimeout(t); el.remove();
        S.pinFails = 0; S.pinLockUntil = 0; S.pinLen = v.length;
        if (!S.pinHash.startsWith('pbkdf2$')) S.pinHash = await G.hashPin(v); // upgrade old hashes
        G.save(); return;
      }
      if (v.length >= (need || 6)) {
        S.pinFails = (+S.pinFails || 0) + 1; inp.value = '';
        err.textContent = 'Wrong PIN' + (S.pinFails >= 3 && S.pinFails < 5 ? ` · ${5 - S.pinFails} more tr${5 - S.pinFails === 1 ? 'y' : 'ies'} before a wait` : '');
        if (S.pinFails >= 5) S.pinLockUntil = Date.now() + Math.min(15 * 60000, 30000 * 2 ** (S.pinFails - 5));
        G.save(); G.flush(); tick();
      }
    };
  };
})(window.G);

/* Custom fields (user-defined) and timesheets. */
(function (G) {
  'use strict';
  const { h, money } = G;
  const V = G.views;
  const ENT = [['customer', 'Customers'], ['property', 'Properties'], ['job', 'Jobs']];
  const TYPES = [['text', 'Text'], ['number', 'Number'], ['yesno', 'Yes / No'], ['date', 'Date']];
  const fieldsFor = ent => (G.db().settings.customFields || []).filter(f => f.entity === ent);
  // Form inputs for an entity's custom fields (names cf_<id>).
  G.customFieldsHtml = (ent, obj) => {
    const fs = fieldsFor(ent); if (!fs.length) return '';
    const val = f => ((obj && obj.custom) || {})[f.id];
    return fs.map(f => f.type === 'yesno' ? `<label class="checkline"><input type="checkbox" name="cf_${f.id}" ${val(f) ? 'checked' : ''}> ${h(f.label)}</label>`
      : G.fld(h(f.label), 'cf_' + f.id, val(f) == null ? '' : val(f), f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text', f.type === 'number' ? 'step="any" inputmode="decimal"' : '')).join('');
  };
  G.readCustomFields = (ent, obj, fd) => {
    const fs = fieldsFor(ent); if (!fs.length) return;
    obj.custom = obj.custom || {};
    fs.forEach(f => { const v = fd.get('cf_' + f.id); obj.custom[f.id] = f.type === 'yesno' ? !!v : f.type === 'number' ? (v === '' ? '' : +v) : (v || '').trim(); });
  };
  G.customFieldsPairs = (ent, obj) => fieldsFor(ent).map(f => { const v = ((obj && obj.custom) || {})[f.id]; return [f.label, f.type === 'yesno' ? (v ? 'Yes' : '') : f.type === 'date' ? G.fmtDateY(v) : v]; }).filter(x => x[1] !== '' && x[1] != null);
  G.customFieldsView = (ent, obj) => { const pr = G.customFieldsPairs(ent, obj); return pr.length ? `<dl class="kv card">${pr.map(([k, v]) => `<dt>${h(k)}</dt><dd>${h(v)}</dd>`).join('')}</dl>` : ''; };

  V.fields = {
    title: 'Custom fields', tab: 'more',
    render() {
      const fs = G.db().settings.customFields || [];
      return `<p class="small muted pad-l">Add your own fields, e.g. “Gate code”, “Lawn sq ft”, “Has dog”. They appear on the forms and detail pages.</p>
        ${ENT.map(([e, t]) => `<div class="section-h"><h2>${t}</h2></div>${fieldsFor(e).length ? `<div class="list">${fieldsFor(e).map(f => `<div class="row" data-act="editField" data-id="${f.id}"><div class="main"><b>${h(f.label)}</b><small>${h((TYPES.find(x => x[0] === f.type) || TYPES[0])[1])}</small></div></div>`).join('')}</div>` : G.empty('No fields.')}`).join('')}
        <button class="btn block mt" data-act="editField">+ Add field</button>`;
    }
  };
  G.act('editField', d => {
    const S = G.db().settings, f0 = (S.customFields || []).find(x => x.id === d.id), isNew = !f0, f = f0 || { entity: 'customer', type: 'text' };
    G.openSheet(`<h2>${isNew ? 'New field' : 'Edit field'}</h2><form>
      ${G.fld('Label *', 'label', f.label, 'text', 'required')}
      <div class="grid2">${G.sel('For', 'entity', f.entity, ENT)}${G.sel('Type', 'type', f.type, TYPES)}</div>
      ${G.formEnd('Save', isNew ? '' : '<button type="button" class="btn red" id="delF">Delete</button>')}</form>`, fd => {
      Object.assign(f, { label: fd.get('label').trim(), entity: fd.get('entity'), type: fd.get('type') });
      if (isNew) { f.id = G.uid(); S.customFields.push(f); }
      G.save(); G.render();
    });
    const del = G.$('#delF'); if (del) del.onclick = () => { G.closeSheet(); G.undoable('Field deleted', () => { S.customFields = S.customFields.filter(x => x.id !== f.id); }, { ask: 'Delete this custom field?', yes: 'Delete' }); };
  });

  // Timesheets: hours per week, per job, with export.
  V.timesheets = {
    title: 'Timesheets', tab: 'more',
    render() {
      const wk = G.state.filter.tsWeek || G.addDays(G.today(), -((G.dow(G.today()) + 6) % 7));
      const end = G.addDays(wk, 6), S = G.db().settings;
      const list = G.all('timesheets').filter(t => t.date >= wk && t.date <= end).sort((a, b) => b.date.localeCompare(a.date));
      const total = list.reduce((a, t) => a + (+t.minutes || 0), 0);
      return `<div class="week-nav"><button class="btn alt" data-act="tsWeek" data-val="-7">‹</button><div class="grow center"><b>${h(G.fmtShort(wk))} – ${h(G.fmtShort(end))}</b></div><button class="btn alt" data-act="tsWeek" data-val="7">›</button></div>
        ${G.timerBar()}
        <div class="card"><span class="muted small">Hours this week</span><div class="big">${h(G.fmtHours(total))}</div>${G.role() === 'crew' ? '' : +S.labourRate ? `<div class="small muted">Labour cost ${G.money(total / 60 * S.labourRate)} at ${G.money(S.labourRate)}/h</div>` : '<div class="small muted">Set a labour cost per hour in Settings to see job costing.</div>'}</div>
        ${list.length ? `<div class="list">${list.map(t => { const j = G.get('jobs', t.jobId) || {}; return `<div class="row${t.edited ? ' edited' : ''}" data-act="editTime" data-id="${t.id}"><div class="avatar sm">⏱</div><div class="main"><b>${h(G.customer(j.customerId).name)}</b><small>${h(G.fmtDate(t.date))}${G.timeSpan(t) ? ' · ' + h(G.timeSpan(t)) : ''} · ${h(j.title || '')}${t.note ? ' · ' + h(t.note) : ''}${t.edited ? ' · <span class="edited-chip">' + h(G.timeEditedNote(t)) + '</span>' : ''}</small></div><span class="amt">${h(G.fmtHours(t.minutes))}</span></div>`; }).join('')}</div>` : G.empty('No time logged this week.')}
        ${G.role() === 'crew' ? '' : '<button class="btn alt block" data-act="exportTime">Export all time (Excel)</button>'}`;
    }
  };
  G.act('tsWeek', d => { const cur = G.state.filter.tsWeek || G.addDays(G.today(), -((G.dow(G.today()) + 6) % 7)); G.state.filter.tsWeek = G.addDays(cur, +d.val); G.render(); });
  G.act('exportTime', () => G.xlsxExport({ title: 'Timesheets', base: 'Timesheets', sheets: [{ name: 'Timesheets', rows: [['Date', 'Customer', 'Job #', 'Job', 'Minutes', 'Hours', 'Note']].concat(G.all('timesheets').slice().sort((a, b) => a.date.localeCompare(b.date)).map(t => { const j = G.get('jobs', t.jobId) || {}; return [t.date, G.customer(j.customerId).name, j.num, j.title, t.minutes, G.r2(t.minutes / 60), t.note]; })) }] }));

  // ---------- Tax change list: who to tell before the new rate starts, and what still has the old rate ----------
  const perVisit = j => ['per_visit', 'monthly'].includes(j.billing);
  const priceAt = (j, rate) => G.calc(j.items, j.discount, j.discountPct, j.discMode, rate);
  G.taxChangeList = () => {
    const S = G.db().settings, C = S.taxChange; if (!C) return null;
    const t = G.today(), yr = t.slice(0, 4) + '-01-01', next = {};
    G.all('visits').forEach(v => { if (v.status !== 'scheduled' || v.date < t) return; const j = G.get('jobs', v.jobId); if (!j || j.status !== 'active') return; if (!next[j.id] || v.date < next[j.id]) next[j.id] = v.date; });
    const byCust = {};
    Object.keys(next).forEach(id => { const j = G.get('jobs', id); (byCust[j.customerId] = byCust[j.customerId] || []).push(j); });
    const row = (c, jobs, booked) => {
      const items = jobs.map(j => ({ j, next: next[j.id] || '', a: priceAt(j, C.before), b: priceAt(j, C.rate) }));
      return { c, booked, items, same: items.every(x => x.a.total === x.b.total), told: (C.told || {})[c.id] || '' };
    };
    const up = Object.keys(byCust).map(cid => G.get('customers', cid)).filter(Boolean)
      .map(c => row(c, byCust[c.id].sort((a, b) => next[a.id].localeCompare(next[b.id])), true)).sort((a, b) => a.items[0].next.localeCompare(b.items[0].next) || a.c.name.localeCompare(b.c.name));
    const worked = new Set();
    G.all('visits').forEach(v => { if (v.status === 'done' && v.date >= yr) { const j = G.get('jobs', v.jobId); if (j) worked.add(j.customerId); } });
    G.all('invoices').forEach(i => { if (i.status !== 'void' && (i.issued || '') >= yr) worked.add(i.customerId); });
    const season = [...worked].filter(cid => !byCust[cid]).map(cid => G.get('customers', cid)).filter(c => c && !c.prospect)
      .map(c => { const js = G.all('jobs').filter(j => j.customerId === c.id && j.status !== 'cancelled').sort((a, b) => (b.created || '').localeCompare(a.created || '')); return row(c, js.slice(0, 1), false); })
      .sort((a, b) => a.c.name.localeCompare(b.c.name));
    const quotes = G.all('quotes').filter(q => ['draft', 'sent', 'approved'].includes(q.status) && !q.jobId && !q.invoiceId && +q.taxRate !== +C.rate);
    const drafts = G.all('invoices').filter(i => i.status === 'draft' && +i.taxRate !== +C.rate);
    const toTell = up.concat(season).filter(r => !r.same);
    return { C, up, season, quotes, drafts, toTell, told: toTell.filter(r => r.told).length };
  };
  G.taxChangeInfo = () => {
    const L = G.taxChangeList(); if (!L || L.C.done) return null;
    const left = [L.quotes.length && `${L.quotes.length} quote${L.quotes.length > 1 ? 's' : ''}`, L.drafts.length && `${L.drafts.length} draft${L.drafts.length > 1 ? 's' : ''}`].filter(Boolean).join(' and ');
    return { title: `${G.taxName()} ${+L.C.rate}% from ${G.fmtShort(L.C.from)} — tell your customers`, sub: `${L.told} of ${L.toTell.length} told` + (left ? ` · ${left} to update` : '') };
  };
  G.taxChangeCard = () => { const i = G.taxChangeInfo(); return i ? `<div class="list"><a class="row" href="#/taxchange"><div class="avatar sm">📣</div><div class="main"><b class="gold-t">${h(i.title)}</b><small>${h(i.sub)}</small></div><span class="muted">›</span></a></div>` : ''; };
  // The text message: first name, the start day, and each job's new price (tax added on top).
  G.taxMsg = r => {
    const S = G.db().settings, C = S.taxChange, name = G.taxName(), first = String(r.c.name || '').trim().split(/\s+/)[0] || 'there';
    const head = +C.rate > +C.before ? `from ${G.fmtDateY(C.from)}, ${name} (${+C.rate}%) will be added to our invoices.` : `from ${G.fmtDateY(C.from)}, ${name} on our invoices changes to ${+C.rate}%.`;
    const lines = r.items.filter(x => x.a.total !== x.b.total).map(x => `Your ${String(x.j.title || 'service').toLowerCase()} will be ${money(G.r2(x.b.sub - x.b.disc))} + ${money(x.b.tax)} ${name} = ${money(x.b.total)}${perVisit(x.j) ? ' per visit' : ''}.`);
    return `Hi ${first}, ${head} ${lines.join(' ')} Thank you!${S.bizName ? ' — ' + S.bizName : ''}`.replace(/\s+/g, ' ').trim();
  };
  V.taxchange = {
    title: 'Tax change', tab: 'more',
    render() {
      const L = G.taxChangeList();
      if (!L) return G.empty('No tax change to tell customers about. It appears here when you change the rate in Business settings.');
      const C = L.C, name = G.taxName();
      const custRow = r => {
        const ph = r.c.phone || r.c.phone2, detail = r.same ? `No ${name} on their work (tax unticked)` : r.items.map(x => `${x.j.title || 'Job'}${x.next ? ' · next ' + G.fmtShort(x.next) : ''} · ${money(x.a.total)} → ${money(x.b.total)}${perVisit(x.j) ? '/visit' : ''}`).join(' · ');
        const btns = r.same ? '' : (ph ? `<a class="btn alt sm" data-link href="${h(G.sms(ph, G.taxMsg(r)))}">💬 Text</a>` : `<button class="btn alt sm" data-act="taxCopy" data-cid="${r.c.id}">Copy text</button>`)
          + `<button class="btn sm ${r.told ? 'gold' : 'alt'}" data-act="taxTold" data-cid="${r.c.id}">${r.told ? '✓ Told' : 'Told?'}</button>`;
        return `<div class="row"><div class="main"><a data-link href="#/customer/${r.c.id}"><b>${h(r.c.name)}</b></a><small>${h(detail)}</small>${ph ? `<small>${h(G.phoneFmt(G.phoneClean(ph)))}</small>` : ''}</div><div class="right tax-btns">${btns}</div></div>`;
      };
      const sec = (title, rows, empty) => `<div class="section-h"><h2>${title}</h2></div>` + (rows.length ? `<div class="list">${rows.map(custRow).join('')}</div>` : G.empty(empty));
      return `<div class="card"><h3>${h(name)} ${+C.rate}% from ${h(G.fmtDateY(C.from))}</h3>
          <p class="small muted">Until then ${+C.before}%. Invoices dated from ${h(G.fmtShort(C.from))} add ${h(name)} on top of your prices. Tell your customers first: 💬 Text opens your messages with the note written for you (nothing is sent until you send it). Tick “Told” as you go.</p>
          <p><b>${L.told} of ${L.toTell.length} told</b></p>
          <div class="actions"><button class="btn alt" data-act="taxExport">⬇ Excel list</button><button class="btn alt" data-act="taxDone">Finished — close the list</button></div></div>`
        + sec(`Visits booked · ${L.up.length}`, L.up, 'No customers with visits booked.')
        + sec(`Had work this year, nothing booked · ${L.season.length}`, L.season, 'Nobody else this year.')
        + `<div class="section-h"><h2>Open quotes at the old rate · ${L.quotes.length}</h2></div>` + (L.quotes.length
          ? `<div class="list">${L.quotes.map(q => `<a class="row" href="#/quote/${q.id}"><div class="main"><b>${h(G.docNo(q))} · ${h(G.customer(q.customerId).name)}</b><small>${h(q.title || '')} · ${+q.taxRate}% · ${money(G.calcDoc(q).total)} → ${money(G.calc(q.items, q.discount, q.discountPct, q.discMode, C.rate).total)}</small></div></a>`).join('')}</div>
             <button class="btn block mt" data-act="taxUpdQuotes">Update all ${L.quotes.length} to ${+C.rate}%</button><p class="small muted pad-l">A quote already sent shows the old price: send it again after updating.</p>`
          : G.empty('None.'))
        + `<div class="section-h"><h2>Draft invoices at the old rate · ${L.drafts.length}</h2></div>` + (L.drafts.length
          ? `<div class="list">${L.drafts.map(i => `<a class="row" href="#/invoice/${i.id}"><div class="main"><b>${h(G.docNo(i))} · ${h(G.customer(i.customerId).name)}</b><small>${+i.taxRate}% · ${money(G.calcDoc(i).total)}</small></div></a>`).join('')}</div>
             <button class="btn block mt" data-act="taxUpdDrafts">Update all ${L.drafts.length} to ${+C.rate}%</button>`
          : G.empty('None.'));
    }
  };
  G.act('taxTold', d => { const C = G.db().settings.taxChange; if (!C) return; C.told = C.told || {}; if (C.told[d.cid]) delete C.told[d.cid]; else C.told[d.cid] = G.today(); G.save(); G.render(); });
  G.act('taxCopy', async (d, el) => {
    const L = G.taxChangeList(), r = L && L.toTell.find(x => x.c.id === d.cid); if (!r) return;
    try { await navigator.clipboard.writeText(G.taxMsg(r)); el.textContent = 'Copied ✓'; } catch (e) { G.warn('Could not copy — the message is: ' + G.taxMsg(r)); }
  });
  G.act('taxUpdQuotes', () => { const L = G.taxChangeList(); if (!L) return; G.undoable('', () => L.quotes.forEach(q => { q.taxRate = +L.C.rate; }), { ask: `Update ${L.quotes.length} quote${L.quotes.length > 1 ? 's' : ''} to ${+L.C.rate}%?`, yes: 'Update' }); });
  G.act('taxUpdDrafts', () => { const L = G.taxChangeList(); if (!L) return; G.undoable('', () => L.drafts.forEach(i => { i.taxRate = +L.C.rate; }), { ask: `Update ${L.drafts.length} draft invoice${L.drafts.length > 1 ? 's' : ''} to ${+L.C.rate}%?`, yes: 'Update' }); });
  G.act('taxDone', () => G.undoable('', () => { G.db().settings.taxChange.done = true; location.hash = '#/settings'; }, { ask: 'Close the tax change list? Your rate and its start day stay as they are.', yes: 'Close list', danger: false }));
  G.act('taxExport', () => {
    const L = G.taxChangeList(); if (!L) return;
    const rows = [['Customer', 'Phone', 'Email', 'Group', 'Job', 'Next visit', 'Price now ($)', 'Price with tax ($)', 'Told']];
    [[L.up, 'Visits booked'], [L.season, 'Had work this year']].forEach(([list, grp]) => list.forEach(r => (r.items.length ? r.items : [{}]).forEach(x => rows.push([r.c.name, G.phoneFmt(G.phoneClean(r.c.phone || r.c.phone2)), r.c.email || '', grp, x.j ? x.j.title : '', x.next || '', x.a ? x.a.total : '', x.b ? x.b.total : '', r.told || '']))));
    G.xlsxExport({ title: `${G.taxName()} ${+L.C.rate}% from ${L.C.from} — customers to tell`, base: 'Tax-change', sheets: [{ name: 'Customers', rows }] });
  });
  // ---------- Deleted items (N5): what was deleted, when, by whom, the amount; Restore puts it back ----------
  V.deleted = {
    title: 'Deleted items', tab: 'more',
    render() {
      const list = G.all('deleted').slice().sort((a, b) => b.at - a.at);
      // Removed customers past the 6-year mark: their money records can now be erased too.
      const ready = G.erasableRemoved(), readyHtml = ready.length ? `<div class="section-h"><h2>Ready to erase</h2></div><p class="small muted pad-l">Removed customers whose invoices and payments are past the 6 years tax rules require.</p><div class="list">${ready.map(c => `<div class="row"><div class="main"><b>Removed customer</b><small>${h(G.customerFile(c.id).invoices + ' invoices · ' + G.customerFile(c.id).payments + ' payments')} · kept until ${h(G.fmtDateY(G.eraseReadyOn(c.id)))}</small></div><div class="right">${G.isOwner() ? `<button class="btn red sm" data-act="eraseRemoved" data-id="${c.id}">Erase records</button>` : ''}</div></div>`).join('')}</div>` : '';
      if (!list.length && readyHtml) return readyHtml;
      if (!list.length) return G.empty('Nothing deleted yet. Anything you delete (payments, invoices, quotes, jobs, visits, customers…) is listed here and can be put back.');
      return readyHtml + `<p class="small muted pad-l">Everything deleted is kept here — what, when, who and the amount. Restore puts it back as it was. A finished job, a job paid on the spot and a merge are listed too: Undo takes back just that change.</p><div class="list">${list.map(e => {
        const when = new Date(e.at).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' });
        const cust = !e.restoredAt && ((e.items || {}).customers || [])[0];
        const tail = e.change ? (e.undoneAt ? `<span class="small muted">Undone ${h(G.fmtShort(new Date(e.undoneAt).toISOString().slice(0, 10)))}</span>` : `<button class="btn alt sm" data-act="undoChange" data-id="${e.id}">Undo</button>`)
          : e.restoredAt ? `<span class="small muted">Restored ${h(G.fmtShort(new Date(e.restoredAt).toISOString().slice(0, 10)))}</span>`
          : (e.restore === false ? '' : `<button class="btn alt sm" data-act="restoreDeleted" data-id="${e.id}">Restore</button>`)
            + (cust && G.isOwner() ? `<button class="btn red sm" data-act="forgetDeleted" data-id="${e.id}">Remove for good</button>` : '');
        return `<div class="row"><div class="main"><b>${h(e.kind)}${e.amount ? ' · ' + money(e.amount) : ''}</b><small>${h(e.label)}</small><small>${h(when)} · ${h(G.userName(e.by))}</small></div><div class="right">${tail}</div></div>`;
      }).join('')}</div>`;
    }
  };
  // Undo one recorded change (build 4): only what it changed; refused if any of it changed since.
  G.act('undoChange', async d => {
    const e = G.get('deleted', d.id); if (!e) return;
    if (!(await G.confirm(`Undo "${e.kind}: ${e.label}"? Everything it changed is put back as it was.`, 'Undo', false))) return;
    const r = G.undoChange(d.id);
    if (!r.ok) { G.warn(`Can't undo: ${r.col ? 'part of it was changed since' + (r.who ? ' by ' + r.who : '') : 'it is no longer there'}. Change it back by hand.`); return; }
    G.save(); G.render();
  });
  G.act('restoreDeleted', d => { const n = G.restoreDeleted(d.id); G.save(); G.render(); if (!n) G.warn('Nothing to put back — it is already there.'); });
  // A deleted customer (who had no money records — safe delete allows no other) erased for good.
  G.act('forgetDeleted', async d => {
    const e = G.get('deleted', d.id), c = e && ((e.items || {}).customers || [])[0]; if (!c || !G.isOwner()) return;
    if (!(await G.confirm(`Remove ${c.name} for good? The copy kept here is erased, with anything else of theirs in Deleted items. It cannot be put back.`, 'Continue'))) return;
    if (!(await G.confirm(`This cannot be undone. Remove ${c.name} for good?`, 'Remove for good'))) return;
    G.eraseCustomer(c.id, { full: true, jobIds: ((e.items || {}).jobs || []).map(j => j.id) }); G.save(); await G.flush(); G.render();
  });
  G.act('eraseRemoved', async d => {
    const c = G.get('customers', d.id); if (!c || !c.removed || !G.isOwner()) return;
    const f = G.customerFile(c.id);
    if (!(await G.confirm(`Erase this removed customer's ${f.invoices} invoices and ${f.payments} payments? They are past the 6 years tax rules require. Your past reports will no longer include them.`, 'Continue'))) return;
    if (!(await G.confirm('This cannot be undone. Erase the records?', 'Erase records'))) return;
    G.eraseCustomer(c.id, { full: true }); G.save(); await G.flush(); await G.cleanPhotos(); G.render();
  });
})(window.G);

/* Garuda CRM — More menu, price list, settings, reminders, backup, PIN lock. (Import: importer.js) */
(function (G) {
  'use strict';
  const { h, money } = G;
  const V = G.views = G.views || {};

  V.more = {
    title: 'More', tab: 'more',
    render() {
      const S = G.db().settings;
      // Item 60 (7 Dec): on the web, a screen that works only in the phone app says so before it is opened.
      const phoneOnly = sub => G.WEB ? 'Phone only — in the app on your phone' : sub;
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
        // the counts say what they count (replay Day 4, owner 10 Dec)
        ['#/jobs', '🔧', 'Jobs', (() => { const js = G.all('jobs'), act = js.filter(j => j.status === 'active'), rep = act.filter(j => j.rule && j.rule.freq !== 'none').length, fin = js.filter(j => j.status === 'completed').length;
          return [`${act.length} with visits to come${rep ? ` (${rep} repeating)` : ''}`, fin ? `${fin} finished` : ''].filter(Boolean).join(' · '); })()],
        ['#/quotes', '📄', 'Quotes', (() => { const st = G.all('quotes').map(G.quoteStatus), n = k => st.filter(s => s === k).length;
          return [n('sent') ? `${n('sent')} waiting for an answer` : '', n('approved') ? `${n('approved')} approved, not a job yet` : '', n('draft') ? `${n('draft')} draft${n('draft') > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ') || 'None open'; })()],
        G.views.board ? ['#/board', '🧭', 'Live board', 'Where the day\'s work stands, person by person'] : null   // item 65 (7 Dec): reachable at phone width too
      ]) + sec('Money', [
        ['#/payments', '💵', 'Payments received', ''],
        ['#/expenses', '💸', 'Expenses & receipts', ''],
        ['#/timesheets', '⏱', 'Timesheets', 'Hours worked per job']
      ]) + sec('Setup', [
        ['#/services', '🏷', 'Services & price list', `${G.nOf(G.all('services').length, 'item', 'items')}`],
        ['#/prices', '🏡', 'Price per cut (properties)', 'Update prices for the season'],
        ['#/settings', '⚙️', 'Business settings', '🔒 Logo, tax, payment methods, Maps key, terms, invoice numbers'],
        ['#/templates', '💬', 'Message templates', 'On my way, payment reminder, review request'],
        ['#/docset', '🧾', 'Invoice look (PDF)', 'Header, colours, columns, stamps, payment stub'],
        ['#/reminders', '🔔', 'Reminders', S.notifyMorning ? 'Morning job list at ' + G.fmtTime(S.notifyTime) : 'Off'],
        ['#/leadset', '📥', 'Leads settings', 'Sources, lost reasons, pictures, reply time'],
        ['#/fields', '🧩', 'Custom fields', `${(S.customFields || []).length} field${(S.customFields || []).length === 1 ? '' : 's'}`],
        ['#/import', '📥', 'Import from your old app', phoneOnly('Customers, old invoices and what was owed at the cutover')],
        ['#/addresses', '📍', 'Address list (offline)', phoneOnly('Every house number and postal code for address suggestions')],
        ['#/mapscheck', '🗺', 'Maps check', 'Test the Google key here, and what the page refused'],
        ['#/past', '📦', 'Past seasons', phoneOnly((() => { const n = G.all('pastInvoices').length; return n ? G.nOf(n, 'old invoice', 'old invoices') + ' loaded' : 'Load last season to compare'; })())],
        ['#/duplicates', '🧬', 'Find & merge duplicate customers', ''],
        ['#/deleted', '🗑', 'Deleted items', (() => { const n = G.all('deleted').length; return n ? n + ' in the log · put back what was deleted' : 'Nothing deleted yet'; })()],
        ['#/backup', '💾', 'Backup & restore', S.lastAutoBackup ? 'Last auto backup ' + G.fmtShort(S.lastAutoBackup) : 'Protect your data'],
        ['#/display', '👁', 'Display & text size', 'Choose what each screen shows'],
        ['#/security', '🔒', 'App lock (PIN)', phoneOnly(S.pinHash ? 'On' : 'Off')],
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
    ['Today screen', ['todayActivity', 'todayLeads', 'todayStrip', 'todayNums', 'todayNext', 'todayTodo', 'todayJobs', 'todayBilling', 'todayOwing', 'todayTomorrow', 'todayMonth']],
    ['Job rows (Today, Schedule, Route)', ['rowAddress', 'rowJob', 'rowTime', 'rowTags']],
    ['Customer page', ['custUpcoming', 'custDetails']],
    ['Route', ['routeMap']]
  ];
  V.display = {
    title: 'Display', tab: 'more',
    render() {
      const sc = +G.db().settings.fsScale || 1;
      const box = (title, keys) => `<div class="section-h"><h2>${h(title)}</h2></div><div class="list">${keys.map(k => `<label class="row"><input type="checkbox" data-act-change="showToggle" data-key="${k}" ${G.show(k) ? 'checked' : ''}><div class="main"><b>${h(G.SHOW[k][0])}</b></div></label>`).join('')}</div>`;
      return `<div class="card"><h3>Text size</h3>
          <div class="seg${SCALES.length > 3 ? ' many' : ''}">${SCALES.map(([v, t]) => `<button type="button" class="${Math.abs(sc - v) < 0.01 ? 'on' : ''}" data-act="fsScale" data-val="${v}">${t}</button>`).join('')}</div>
          <div class="row" style="border:0;padding:0"><div class="avatar">SC</div><div class="main"><b>Sample Customer</b><small>123 Main St, Springfield · Service</small></div><span class="amt">$50.00</span></div>
          <p class="small muted">This changes every screen. Android's own font size still applies on top.</p></div>
        <div class="card"><h3>Schedule · Month view</h3>
          <div class="seg">${[['agenda', 'Agenda'], ['dense', 'Dense']].map(([v, t]) => `<button type="button" class="${(G.db().settings.monthViewStyle || 'agenda') === v ? 'on' : ''}" data-act="monthStyle" data-val="${v}">${t}</button>`).join('')}</div>
          <p class="small muted">Agenda: day numbers with a count, the chosen day's jobs listed below. Dense: every day shows its customers' names; slide sideways to see the whole week.</p></div>
        <p class="small muted pad-l">Untick anything you don't want to see. Nothing is deleted — it is only hidden.</p>
        ${GROUPS.map(([t, keys]) => box(t, keys.filter(k => k !== 'todayActivity' || G.WEB))).join('')}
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
      const seg = (k, opts) => `<div class="seg${opts.length > 3 ? ' many' : ''}">${opts.map(([v, t]) => `<button type="button" class="${D[k] === v ? 'on' : ''}" data-act="docSet" data-k="${k}" data-val="${v}">${t}</button>`).join('')}</div>`;
      const tick = (k, t) => `<label class="checkline"><input type="checkbox" data-act-change="docTick" data-k="${k}" ${D[k] ? 'checked' : ''}> ${t}</label>`;
      return `<p class="small muted pad-l">Company name, phone, email, website, address and ${h(G.taxName())} number come from Business settings. Changes apply to PDFs made from now on — an invoice already sent keeps the look it was sent with.</p>
        <div class="card"><h3>Header</h3>
          <div class="fld"><span>Layout</span>${seg('layout', [['basic', 'Basic'], ['compact', 'Compact'], ['env1', '#10 single window'], ['env2', '#10 dual window']])}</div>
          <div class="fld"><span>Style</span>${seg('style', [['modern', 'Modern'], ['clean', 'Clean']])}</div>
          <label class="fld"><span>Header colour</span><input type="color" value="${h(D.headerColor)}" data-act-change="docColor"></label>
          <div class="fld"><span>Logo size</span>${seg('logoSize', [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']])}</div>
          <p class="small muted">${S.hasLogo ? 'Logo added (Business settings).' : 'No logo — the company name is used. Add one in Business settings if you want.'}</p>
          ${tick('showPhone', 'Show phone')}${tick('showEmail', 'Show email')}${tick('showWebsite', 'Show website')}</div>
        <div class="card"><h3>Line items</h3>${tick('showQty', 'Show quantities')}${tick('showUnitPrice', 'Show unit prices')}${tick('showLineTotal', 'Show line totals')}${tick('alwaysSubtotal', 'Always show Subtotal')}
          <p class="small muted">Off: the Subtotal shows only when a tax, discount, deposit or refund line makes it differ from the Total.</p>
          <p class="small muted">Can be changed for one invoice too: invoice → More… → Client view.</p></div>
        <div class="card"><h3>Extras</h3>${tick('showPaidDate', 'Show the paid date on paid invoices')}${tick('accountBalance', 'Show the account balance (all invoices) under the invoice balance')}
          ${tick('lateStamp', 'Late stamp when overdue')}${tick('paymentStub', 'Return payment stub (#8 envelope) on unpaid invoices')}
          <div class="fld"><span>Footer text size</span>${seg('footerSize', [[7, 'Small'], [8, 'Normal'], [9.5, 'Large']])}</div></div>
        <button class="btn block" data-act="docPreview">📄 Preview with your latest invoice</button>`;
    }
  };
  const docSave = (k, v) => { if (!G.spaceOpen()) { G.render(); return; }   // behind the Business settings door (owner, 10 Dec): shut meanwhile, nothing saved
    const S = G.db().settings; S.doc = Object.assign({}, S.doc || {}, { [k]: v }); G.save(); };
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
      return `<form id="setForm" data-keep>
        <div class="card"><h3>Business</h3>
        <div class="logo-row"><img id="logoImg" alt="" ${S.hasLogo ? 'data-photo="logo"' : 'src="icons/icon-192.png"'}><div><button type="button" class="btn alt" id="logoBtn">${S.hasLogo ? 'Change logo' : 'Upload logo'}</button>${S.hasLogo ? '<button type="button" class="btn alt" id="logoDel">Use default</button>' : ''}<div class="small muted">Shown on invoices and quotes</div></div></div>
        ${G.fld('Business name', 'bizName', S.bizName)}${G.fld('Your name', 'owner', S.owner)}
        <div class="grid2">${G.fld('Phone', 'phone', S.phone, 'tel')}${G.fld('Email', 'email', S.email, 'email')}</div>
        ${G.fld('Address', 'address', S.address)}${G.fld('Website', 'website', S.website)}</div>
        <div class="card"><h3>Tax</h3>
        <label class="checkline"><input type="checkbox" name="taxOn" ${!S.taxOff && +S.taxRate > 0 ? 'checked' : ''}> Charge tax</label>
        <p class="small muted">Off: no invoice or quote gets tax. On: every invoice and quote made from now on carries the rate below; one invoice can still be set to no tax on its own. Invoices already issued never change; a draft takes the rate when it is issued.</p>
        <div class="grid2">${G.fld('Tax name (e.g. HST, GST)', 'taxLabel', S.taxLabel || '')}${G.fld('Rate %', 'taxRate', +S.taxRate || '', 'number', 'step="0.001" min="0"')}</div>
        ${G.fld('HST / business number (shown on invoices)', 'taxNo', S.taxNo)}
        <p class="small muted">🔒 A change to the tax asks for ${askWord()} when you save, every time.</p></div>
        <div class="card"><h3>Payment methods you take</h3>
        <p class="small muted">Only these are offered when you record a payment. Payments already recorded keep their method.</p>
        <div class="chips wrap">${G.PAY_METHODS.map(m => `<label class="chip-radio"><input type="checkbox" name="payMethod" value="${h(m)}" ${G.payMethods().includes(m) ? 'checked' : ''}><span>${h(m)}</span></label>`).join('')}</div></div>
        <div class="card"><h3>Maps</h3>
        <label class="checkline"><input type="checkbox" name="googleUse" ${S.googleOff ? '' : 'checked'}> Use Google Maps</label>
        <p class="small muted">Off: nothing is asked of Google on any phone or on the web — no map, no address suggestions, no drive times; Optimize orders stops by straight-line distance. The key below stays saved for when you turn it back on.</p>
        ${S.googleKey && !G.state.keyEdit
          ? `<div class="fld"><span>Google Maps key</span><div class="key-row"><b class="key-mask">${S.googleKey ? '•••• ' + h(String(S.googleKey).trim().slice(-4)) : 'No key saved'}</b><button type="button" class="btn alt sm" data-act="keyChange">${S.googleKey ? 'Change key' : 'Add key'}</button></div></div>`
          : G.fld('Google Maps key', 'googleKey', '', 'text', 'autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste the key from your Google Cloud project"')}
        ${G.keyCheckLine()}
        <p class="small muted">Used for the route map, address suggestions and drive times. Empty: no map, and Optimize orders stops by straight-line distance. Every phone of the business uses this key.</p></div>
        <div class="card"><h3>Job costing</h3>${G.fld('Labour cost per hour ($) — used for job profit', 'labourRate', S.labourRate || '', 'number', 'step="0.01" min="0" inputmode="decimal"')}</div>
        <div class="card"><h3>Invoices & quotes</h3>
        ${G.syncOn && G.syncOn() ? `<p class="small" id="nextNums">Numbers come from the server, in order: next invoice <b>#${G.nextNumSeen('invoices')}</b> · next quote <b>#${G.nextNumSeen('quotes')}</b></p>`   // owner, 10 Dec: the fields did nothing with sync on
          : `<div class="grid2">${G.fld('Next invoice #', 'nextInvoice', S.nextInvoice, 'number')}${G.fld('Next quote #', 'nextQuote', S.nextQuote, 'number')}</div>`}
        <div class="grid2">${G.sel('Default payment terms', 'payTerm', S.payTerm, G.TERMS.map(t => [t[0], t[1]]))}${G.fld('Quotes valid (days)', 'quoteValidDays', S.quoteValidDays, 'number', 'min="1"')}</div>
        ${G.sel('Recurring visits on invoices', 'invoiceLines', S.invoiceLines, [['per_visit', 'One line per visit, with its date'], ['combined', 'One combined line per service']])}
        <label class="checkline"><input type="checkbox" name="autoApplyCredit" ${S.autoApplyCredit ? 'checked' : ''}> Use customer credit automatically on new invoices</label>
        <p class="small muted">Off (recommended): the invoice shows "💳 credit available — Apply" and nothing is used until you tap it.</p>
        ${G.area('Invoice footer / how to pay', 'terms', S.terms)}
        ${G.area('Quote footer', 'quoteTerms', S.quoteTerms)}</div>
        <button class="btn block">Save settings</button></form>`;
    },
    after(root) {
      root.querySelector('#setForm').onsubmit = async e => {
        e.preventDefault();
        const S = G.db().settings, fd = new FormData(e.target), keyBefore = String(S.googleKey || '').trim();
        // The page is behind the locked space's door (owner, 10 Dec): still open when saving, or asked again. A change to the
        // tax asks for the code now, every time (always-ask), even with the door open.
        if (!(await G.unlockSpace('Business settings'))) return;
        const taxHere = fd.has('taxRate'), keyTyped = String(fd.get('googleKey') || '').trim();
        const taxChanged = taxHere && (!!fd.get('taxOn') !== (!S.taxOff && +S.taxRate > 0) || String(fd.get('taxRate')) !== String(+S.taxRate || '')
          || String(fd.get('taxLabel') || '') !== String(S.taxLabel || '') || String(fd.get('taxNo') || '') !== String(S.taxNo || ''));
        if (taxChanged && !(await G.askNow('Changing the tax'))) return;
        // Invoice / quote numbers can never go back to a number already used.
        const maxInv = Math.max(0, ...G.all('invoices').map(i => +i.num || 0)), maxQ = Math.max(0, ...G.all('quotes').map(q => +q.num || 0));
        if (fd.has('nextInvoice') && +fd.get('nextInvoice') <= maxInv) { G.warn(`Next invoice # must be above ${maxInv} (already used)`); return; }
        if (fd.has('nextQuote') && +fd.get('nextQuote') <= maxQ) { G.warn(`Next quote # must be above ${maxQ} (already used)`); return; }
        if (fd.get('taxOn') && !(+fd.get('taxRate') > 0)) { G.warn('Enter the tax rate, or untick Charge tax'); return; }
        const pm = fd.getAll('payMethod'); if (!pm.length) { G.warn('Tick at least one payment method you take'); return; }
        for (const [k, v] of fd) { if (k === 'taxOn' || k === 'payMethod') continue; if (k === 'googleKey' && !String(v).trim()) continue;   /* an empty box keeps the saved key */ if (['taxRate', 'nextQuote', 'nextInvoice', 'quoteValidDays', 'labourRate'].includes(k)) { if (v !== '') S[k] = +v; } else S[k] = String(v).trim(); }
        if (taxHere) { if (fd.get('taxOn')) delete S.taxOff; else S.taxOff = true; }
        if (pm.length === G.PAY_METHODS.length) delete S.payMethods; else S.payMethods = G.PAY_METHODS.filter(m => pm.includes(m));   // every method = none stored   // the tax switch (7 Dec): off is stored, the rate kept
        S.autoApplyCredit = !!fd.get('autoApplyCredit');
        if (fd.get('googleUse')) delete S.googleOff; else S.googleOff = true; delete S.googleUse;   // the Maps switch: off is stored, on is the default
        G.fixSettings(S);
        const keyNew = String(S.googleKey || '').trim() !== keyBefore;
        if (G.gmapsReset) { const waits = !S.googleOff && G.gmapsKeyWaits(); G.gmapsReset(); if (waits) { G.save(); G.state.keyCheck = keyNew && S.googleKey ? { state: 'later' } : G.state.keyCheck; G.state.keyEdit = false; G.render(); G.saved(G.$('#setForm')); return; } }
        G.state.keyEdit = false; G.save(); G.render(); G.saved(G.$('#setForm'));
        if (keyNew && G.gkey()) G.checkMapsKey();   // the Maps key: checked once with Google, the answer shown in its card
      };
      root.querySelector('#logoBtn').onclick = async () => {
        const id = await G.takePhoto(); if (!id) return;
        // the door's re-check, as every other save here (replay Day 3): the picker can stay open past the 5 minutes
        if (!(await G.unlockSpace('Business settings'))) { await G.photoDel(id); return; }
        await G.photoPut('logo', await G.photoGet(id)); await G.photoDel(id);
        G.db().settings.hasLogo = true; G.logoSet && G.logoSet(true); G.logoChanged && G.logoChanged(); G.save(); G.render(); G.toast('Logo saved');
      };
      const del = root.querySelector('#logoDel');
      if (del) del.onclick = async () => { if (!(await G.unlockSpace('Business settings'))) return; await G.photoDel('logo'); G.db().settings.hasLogo = false; G.logoSet && G.logoSet(false); G.logoChanged && G.logoChanged(); G.save(); G.render(); };
    }
  };

  // Message templates (owner, 10 Dec): the texts for "On my way", "Remind" and the review request, out of Business settings
  // into their own screen, not behind the door. Who can change them does not change: owner and admin (the server refuses
  // business-settings changes from office), the same record as Business settings.
  V.templates = {
    title: 'Message templates', tab: 'more',
    render() {
      const S = G.db().settings;
      return `<form id="tmplForm" data-keep>
        <div class="card"><p class="small muted">Used by the "On my way" and "Remind" buttons. They open your messages app — nothing is sent automatically. Placeholders: [first_name] [business] [address] [invoice_number] [balance] [email] [due_date]</p>
        ${G.area('On my way', 'onMyWayText', S.onMyWayText)}
        ${G.area('Payment reminder', 'reminderText', S.reminderText)}
        ${G.fld('Google review link', 'reviewLink', S.reviewLink, 'url', 'placeholder="https://g.page/r/…/review"')}
        ${G.area('Review request ([review_link] is replaced)', 'reviewText', S.reviewText)}
        <p class="small muted">With a review link set, a ⭐ Review button appears after a job is paid.</p></div>
        <button class="btn block">Save templates</button></form>`;
    },
    after(root) {
      root.querySelector('#tmplForm').onsubmit = e => {
        e.preventDefault();
        const S = G.db().settings, fd = new FormData(e.target);
        ['onMyWayText', 'reminderText', 'reviewLink', 'reviewText'].forEach(k => { if (fd.has(k)) S[k] = String(fd.get(k) || '').trim(); });
        G.fixSettings(S); G.save(); G.render(); G.saved(G.$('#tmplForm'));
      };
    }
  };

  // The Maps key (the button standard, owner 4–7 Dec): shown masked once saved, only its last 4 characters; "Change key"
  // opens an empty box for a new one — the saved key is never shown again (an empty box keeps it). After a save the key is
  // checked once with Google; the wait and the answer show in the card, never on the Save button.
  G.act('keyChange', async () => { if (!(await G.unlockSpace('Changing the Maps key'))) return; G.state.keyEdit = true; G.render(); const i = G.$('#setForm [name=googleKey]'); if (i) i.focus(); });
  G.keyCheckLine = () => { const k = G.state.keyCheck; if (!k) return '<p class="small key-check" hidden></p>';
    return k.state === 'checking' ? '<p class="small key-check">Checking with Google…</p>'
      : k.state === 'ok' ? '<p class="small green-t key-check">✓ Google accepted the key</p>'
      : k.state === 'later' ? '<p class="small muted key-check">Saved. Google is asked about the new key when the app next starts (the map library loads once per start).</p>'
      : `<p class="small red-t key-check">Google did not accept the key: ${h(k.why || 'no answer')}</p>`; };
  G.checkMapsKey = async () => {
    const paint = () => { const c = G.$('#setForm .key-check'); if (c) c.outerHTML = G.keyCheckLine(); };
    G.state.keyCheck = { state: 'checking' }; paint();
    let res;
    try {
      G.gmapsAuthFailed = false;
      await G.gmaps();
      await new Promise(r => setTimeout(r, 2500));   // Google tells of a key it refuses a moment after its library loads
      if (G.gmapsAuthFailed) res = { state: 'bad', why: 'Google refused it (check the key and its restrictions in your Google Cloud project)' };
      else { const a = String(G.db().settings.address || '').trim(); res = { state: 'ok' }; if (a) { const p = await G.geocode(a).catch(() => null); if (!p) res = { state: 'bad', why: 'the map loaded, but your business address got no answer' }; } }
    } catch (e) { res = { state: 'bad', why: G.mapsWhy(e) || String(e.message || e) }; }
    G.state.keyCheck = res; paint();
  };

  // ---------- reminders (local notifications) ----------
  V.reminders = {
    title: 'Reminders', tab: 'more',
    render() {
      const S = G.db().settings, native = !!(G.native() && G.native().LocalNotifications);
      return `<form id="remForm" class="card" data-keep>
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
        G.save(); G.saved(e.target); await G.scheduleNotifications(true);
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
          <p class="small">${G.nOf(n('customers'), 'customer', 'customers')}${(k => k ? ` (${k} inactive or prospects)` : '')(G.all('customers').filter(c => G.isInactive(c) || c.prospect).length)} · ${G.nOf(n('properties'), 'property', 'properties')} · ${G.nOf(n('jobs'), 'job', 'jobs')} · ${G.nOf(n('visits'), 'visit', 'visits')} · ${G.nOf(n('quotes'), 'quote', 'quotes')} · ${G.nOf(n('invoices'), 'invoice', 'invoices')} · ${G.nOf(n('payments'), 'payment', 'payments')} · ${n('expenses')} expenses</p>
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
        ${G.WEB ? '' : `<div class="card" id="eraseCard"><h3>Erase this device's copy</h3>
          <p class="small">Erases what is kept on this ${native ? 'phone' : 'device'} — the books, photos and settings — and signs it out. ${G.syncOn && G.syncOn()
            ? "<b>The server's books are not touched:</b> signing in again brings them back. Changes not sent yet would be lost, so it waits until nothing is waiting."
            : '<b>This device does not sync, so its copy is the only one.</b> A backup file is saved first.'} It asks you to type ERASE, then for ${askWord()}.</p>
          <button class="btn red block" data-act="eraseDevice">Erase this device's copy</button></div>`}`;   // owner, 10 Dec: narrowed, renamed; not on the web (Sign out covers it)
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
          if (!(await G.confirm(`Restore backup with ${G.nOf(count, 'customer', 'customers')}? Everything on this phone will be replaced.`, 'Restore'))) return;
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
    // The button feedback standard (7 Dec): a real wait says so; a failure is told on the button, with the reason — never
    // hidden (Cosmo's item 4: an error here used to stay silent). On the phone: Save and Share.
    if (G.fbBusyNow('exportBackup:')) return;
    const end = G.fbBusy('exportBackup:', 'Preparing…');
    let data;
    try { data = await G.exportData(photos); if (pass) data = await G.encrypt(data, pass); }
    catch (e) { end('fail', 'Could not save the backup', { why: String((e && e.message) || e) }); return; }
    end();
    await G.saveFile(`garuda-crm-backup-${G.today()}${pass ? '-locked' : ''}.json`, data, 'application/json', false, { choose: true, noSave: !pass, btn: 'exportBackup:' });
  });
  G.act('backupNow', async () => {
    if (G.fbBusyNow('backupNow:')) return;
    const end = G.fbBusy('backupNow:', 'Backing up…');
    let w = false, why = ''; try { w = await G.autoBackup(true); } catch (e) { why = String((e && e.message) || e); }
    G.render(); if (w) end('words', 'Saved ✓'); else end('fail', 'Could not back up', { why: why || 'the phone did not write the file' });
  });
  G.act('custCsv', () => {
    const rows = [['Name', 'Business', 'Phone', 'Mobile', 'Email', 'Billing address', 'Properties', 'Price per cut', 'Tags', 'Balance', 'Credit', 'Deposits held', 'Lifetime paid', 'Payment terms', 'Notes']]
      .concat(G.all('customers').map(c => [c.name, c.company, c.phone, c.phone2, c.email, c.billingAddress, G.propsOf(c.id).map(p => p.address).join(' | '), G.propsOf(c.id).map(p => p.pricePerCut || '').join(' | '), (c.tags || []).join('; '), G.customerBalance(c.id), G.customerCredit(c.id), G.r2(G.heldDeposits(c.id).reduce((s, p) => s + p.amount, 0)), G.customerLifetime(c.id), G.termLabel(G.custTerm(c.id)), c.notes]));
    G.xlsxExport({ title: 'Customers', base: 'Customers', sheets: [{ name: 'Customers', rows: rows }] });
  });
  // Erase this device's copy (owner, 10 Dec; F-014 discussion): this device only — the server's books are never touched (it
  // sends nothing). With sync on: refused while anything is waiting to be sent (changes, documents waiting for their number,
  // photos). Without sync: a backup file first (with photos; encrypted with the backup password if there is one), and nothing
  // is erased unless it was saved. Then ERASE typed, then the always-ask. Not on the web: it keeps nothing on the computer.
  const typedErase = () => new Promise(res => { let ok = false;
    G.openSheet(`<h2>Erase this device's copy</h2><p class="small">This cannot be undone. Type <b>ERASE</b> to go on.</p>
      <form id="eraseTyped" data-noask>${G.fld('Type ERASE', 'word', '', 'text', 'required autocomplete="off" autocapitalize="characters" spellcheck="false"')}${G.formEnd('Erase')}</form>`, fd => {
      if (String(fd.get('word') || '').trim() !== 'ERASE') { G.warn('Type ERASE, in capitals, to erase.'); return false; }
      ok = true; });
    G.sheetGone(() => res(ok)); });
  // the same count as Sign out (changes, photos), plus documents still waiting for their number
  G.eraseWaiting = async () => G.syncOn && G.syncOn() ? (G.syncWaiting ? G.syncWaiting() : 0) + ['invoices', 'quotes', 'jobs'].reduce((n, c) => n + G.all(c).filter(x => x.numberPending && !x.num).length, 0)
    + (G.photosWaiting ? await G.photosWaiting() : 0) : 0;
  G.act('eraseDevice', async () => {
    if (G.WEB) return;
    if (G.syncOn && G.syncOn()) {
      const w = await G.eraseWaiting();
      if (w) { G.warn(`Nothing erased: ${G.nOf(w, 'thing is', 'things are')} still waiting to be sent to the server. Let it sync (More → Account & sync), then erase.`); return; }
    } else {
      if (!(await G.confirm("This device does not sync, so its copy is the only one. A backup file is saved first (with photos); nothing is erased unless it is saved.", 'Save the backup', false))) return;
      const pass = G.db().settings.backupPass || '';
      if (!pass && !(await G.confirm('No backup password: anyone who gets this file can read all your customers and invoices. Save it unencrypted?', 'Save anyway'))) return;
      let r = false;
      try { let data = await G.exportData(true); if (pass) data = await G.encrypt(data, pass);
        r = await G.saveFile(`garuda-crm-backup-${G.today()}${pass ? '-locked' : ''}-before-erase.json`, data, 'application/json', false, { direct: true }); }
      catch (e) { r = false; }
      if (r !== true && r !== 'download') { G.warn('No backup saved, so nothing was erased.'); return; }
    }
    if (!(await typedErase())) return;
    if (!(await G.askNow("Erasing this device's copy"))) return;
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

  // ---------- the locked space (security package stage 1; the owner's build go of 7 Dec) ----------
  // What can hurt the business most sits behind one lock: Backup & restore, the imports (old app, past seasons), the
  // whole-books exports (Reports → Export everything), the tax card, the Maps key, changing the server, the team's changes
  // and Remove for good. A report's own Excel or PDF stays outside (the owner's decision 4). Unlock: on the phone the
  // fingerprint or face (the phone's own prompt — the app gets only yes or no, never the fingerprint), else the app PIN;
  // with neither, and on the web, the code from the authenticator app. Open for 5 minutes, and shut the moment the app goes
  // to the background. F-014 (replay Day 2, owner's go of 10 Dec): ONLY its own unlock opens it — the code typed to sign in
  // never does (before, any code typed in the last 4 minutes counted, so for up to 4 minutes after a sign-in with the code
  // everything locked was open without asking).
  const OPEN_MS = 5 * 60000; let openUntil = 0, closer = null;
  // whole screens behind the lock; Business settings and its three sister screens are its door (owner, 10 Dec)
  G.SPACE = { backup: 'Backup & restore', import: 'Importing from your old app', past: 'Past seasons',
    settings: 'Business settings', docset: 'Invoice look', fields: 'Custom fields', leadset: 'Leads settings' };
  G.spaceOpen = () => Date.now() < openUntil;
  const here = () => (G.hashPath().replace(/^#\/?/, '') || '').split('/')[0];
  // A control that shows the lock (🔒 while shut) carries class "lockdep": the screen is drawn again when the window opens
  // or shuts, so the lock it shows is always the lock as it is (E1, 15 Dec: Reports kept its open look after the window shut).
  const lockScreen = () => G.SPACE[here()] || here() === 'settings' || !!document.querySelector('#view .lockdep');
  G.spaceClose = () => { const was = openUntil > 0; openUntil = 0; clearTimeout(closer);
    if (was && lockScreen() && !G.sheetOpen()) G.render(); };
  const opened = () => { openUntil = Date.now() + OPEN_MS; clearTimeout(closer); closer = setTimeout(G.spaceClose, OPEN_MS + 50);
    setTimeout(() => { if (lockScreen() && !G.sheetOpen()) G.render(); }, 0); return true; };
  // the one shared window, said where it is opened (owner, 15 Dec)
  const SHARED = 'This opens Business settings, Backup and Exports for 5 minutes.';
  G.spaceShared = SHARED;
  // the lock as a control shows it: 🔒 while the window is shut (the control also carries class "lockdep")
  G.lockMark = () => G.spaceOpen() ? '' : '🔒 ';
  document.addEventListener('visibilitychange', () => { if (document.hidden) G.spaceClose(); });
  // the phone's own fingerprint / face prompt (null: none on this phone; false: not given)
  const bioOk = async (what, pin) => {
    const N = G.native(), B = N && N.BiometricAuthNative; if (!B) return null;
    try { const c = await B.checkBiometry(); if (!c || !c.isAvailable) return null; } catch (e) { return null; }
    try { await B.internalAuthenticate({ reason: what, androidTitle: 'Unlock', androidSubtitle: what, cancelTitle: pin ? 'Use the app PIN' : 'Cancel', allowDeviceCredential: false, androidConfirmationRequired: false }); return true; }
    catch (e) { return false; } };
  // the app PIN (the same wrong-PIN count and wait as the app lock)
  const pinWait = S => Math.max(0, (+S.pinLockUntil || 0) - Date.now());
  const askPin = (what, now) => new Promise(res => {
    const S = G.db().settings; let ok = false;
    G.openSheet(`<h2>${now ? 'Your PIN, please' : 'Unlock'}</h2><p class="small">${now ? `${h(what)} needs the app PIN, typed now.` : `${h(what)} is in the locked space. Type the app PIN to open it. ${SHARED}`}</p>
      <form id="spacePin" data-noask>${G.fld('App PIN', 'pin', '', 'password', 'inputmode="numeric" maxlength="6" required autocomplete="off"')}${G.formEnd('Unlock')}</form>`, async (fd, f) => {
      const w = pinWait(S); if (w) { G.warn(`Too many wrong PINs. Try again in ${w > 60000 ? Math.ceil(w / 60000) + ' min' : Math.ceil(w / 1000) + ' s'}.`); return false; }
      if (await G.checkPin(String(fd.get('pin') || ''), S.pinHash)) { S.pinFails = 0; S.pinLockUntil = 0; G.save(); ok = true; return; }
      S.pinFails = (+S.pinFails || 0) + 1; if (S.pinFails >= 5) S.pinLockUntil = Date.now() + Math.min(15 * 60000, 30000 * 2 ** (S.pinFails - 5));
      G.save(); const i = f.querySelector('[name=pin]'); if (i) i.value = '';
      G.warn('Wrong PIN' + (S.pinFails >= 3 && S.pinFails < 5 ? ` · ${5 - S.pinFails} more tr${5 - S.pinFails === 1 ? 'y' : 'ies'} before a wait` : '')); return false;
    });
    G.sheetGone(() => res(ok));
    const i = G.$('#spacePin [name=pin]'); if (i) try { i.focus(); } catch (e) { /* fine */ }
  });
  const canCode = () => { const a = G.phone().auth; return !!(a && a.access && !a.pending && !a.expired && a.aal === 'aal2' && G.freshCode); };
  // what the always-ask will ask for here, in words (the tax card, the erase card)
  const askWord = () => canCode() || G.WEB ? 'the code from your authenticator app' : 'your fingerprint or face, or the app PIN';
  // Can this phone open the locked space at all without an app PIN (a fingerprint or face, or a two-factor sign-in)?
  G.spaceMeans = async () => { if (canCode()) return true; if (G.WEB) return false;
    const N = G.native(), B = N && N.BiometricAuthNative; if (!B) return false;
    try { const c = await B.checkBiometry(); return !!(c && c.isAvailable); } catch (e) { return false; } };
  // true once open (asks for what it needs); false: not opened (cancelled, or nothing to open it with — said so)
  G.unlockSpace = async what => {
    if (G.spaceOpen()) return true;
    const S = G.db().settings;
    if (!G.WEB) {
      const b = await bioOk(what, !!S.pinHash);
      if (b) return opened();
      if (S.pinHash) return (await askPin(what)) ? opened() : false;
      if (b === false && !canCode()) return false;
    }
    if (canCode()) return (await G.freshCode(what, true, SHARED)) ? opened() : false;
    G.warn(G.WEB ? `${what} is in the locked space, which opens with the code from your authenticator app: sign in with two-factor first.`
      : `${what} is in the locked space. Set an app PIN first (More → App lock): the locked space then opens with your fingerprint or face, or that PIN.`);
    return false;
  };
  // Always-ask (owner, 10 Dec): tax, team and erase ask at the moment of the change, even inside an open window — the
  // authenticator code wherever this sign-in has two-factor (always on the web); on a phone with no two-factor sign-in (no
  // sync), the fingerprint or face, else the app PIN. It never opens the window by itself.
  G.askNow = async what => {
    if (canCode()) return G.freshCode(what, true);
    if (!G.WEB) { const S = G.db().settings, b = await bioOk(what, !!S.pinHash);
      if (b) return true; if (S.pinHash) return askPin(what, true); if (b === false) return false; }
    G.warn(G.WEB ? `${what} needs the code from your authenticator app: sign in with two-factor first.`
      : `${what} needs your fingerprint or face, or the app PIN. Set an app PIN first (More → App lock).`);
    return false;
  };
  G.spaceCard = what => `<div class="card lock-card"><h3>🔒 ${h(what)} is locked</h3>
    <p class="small muted">What can hurt the business most is behind a lock. It opens with ${G.WEB ? 'the code from your authenticator app' : 'your fingerprint or face, the app PIN, or the code from your authenticator app'} for 5 minutes, and shuts when you leave the app. One unlock opens Business settings, Backup and Exports together.</p>
    <button class="btn block" data-act="spaceUnlock" data-what="${h(what)}">🔓 Unlock</button></div>`;
  G.act('spaceUnlock', async d => { if (await G.unlockSpace(d.what || 'This')) G.render(); });

  // ---------- PIN lock ----------
  V.security = {
    title: 'App lock', tab: 'more',
    render() {
      const on = !!G.db().settings.pinHash;
      return `<div class="card"><h3>PIN lock is ${on ? 'ON' : 'OFF'}</h3>
        <p class="small muted">Asks for a 4–6 digit PIN when the app opens or comes back after a minute in the background.</p>
        <button class="btn block" data-act="setPin">${on ? 'Change PIN' : 'Turn on PIN'}</button>
        ${on ? '<div style="height:8px"></div><button class="btn red block" data-act="clearPin">Turn off PIN</button>' : ''}
        <p class="small muted">🔒 Turning the PIN on, changing it or turning it off is in the locked space: it asks to unlock first (your fingerprint or face, the PIN itself, or the code from your authenticator app).</p></div>
        <p class="small muted">If you forget the PIN, your fingerprint or face, or the code from your authenticator app, opens the locked space to set a new one; with neither, clear the app's data and sign in again.</p>`;
    }
  };
  // The app PIN's own settings are in the locked space (owner, 8 Dec): otherwise someone holding the open phone could set a
  // PIN and then open the locked space with it. A first PIN on a phone with nothing else to open the space (no fingerprint or
  // face, no two-factor sign-in) is set without asking: there is no lock to get past yet.
  const pinGate = async what => (!G.db().settings.pinHash && !(await G.spaceMeans())) || G.unlockSpace(what);
  G.act('setPin', async () => {
    if (!(await pinGate(G.db().settings.pinHash ? 'Changing the app PIN' : 'Turning on the app PIN'))) return;
    G.openSheet(`<h2>Set PIN</h2><form>${G.fld('New PIN (4–6 digits)', 'p1', '', 'password', 'inputmode="numeric" pattern="[0-9]{4,6}" required autocomplete="off"')}
      ${G.fld('Repeat PIN', 'p2', '', 'password', 'inputmode="numeric" pattern="[0-9]{4,6}" required autocomplete="off"')}${G.formEnd('Save PIN')}</form>`, async fd => {
      if (fd.get('p1') !== fd.get('p2')) { G.warn("PINs don't match"); return false; }
      const S = G.db().settings; S.pinHash = await G.hashPin(fd.get('p1')); S.pinLen = fd.get('p1').length; S.pinFails = 0; S.pinLockUntil = 0; G.save(); G.toast('PIN lock on'); G.render();
    });
  });
  G.act('clearPin', async () => { if (!(await pinGate('Turning off the app PIN'))) return; const S = G.db().settings; S.pinHash = ''; S.pinLen = 0; G.save(); G.toast('PIN lock off'); G.render(); });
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
      ${G.formEnd('Save', isNew ? '' : '<button type="button" class="btn red" id="delF">Delete</button>')}</form>`, async fd => {
      if (!(await G.unlockSpace('Custom fields'))) return false;   // behind the Business settings door (owner, 10 Dec)
      Object.assign(f, { label: fd.get('label').trim(), entity: fd.get('entity'), type: fd.get('type') });
      if (isNew) { f.id = G.uid(); S.customFields.push(f); }
      G.save(); G.render();
    });
    const del = G.$('#delF'); if (del) del.onclick = async () => { if (!(await G.unlockSpace('Custom fields'))) return; G.closeSheet(); G.undoable('Field deleted', () => { S.customFields = S.customFields.filter(x => x.id !== f.id); }, { ask: 'Delete this custom field?', yes: 'Delete' }); };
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
        ${G.role() === 'crew' ? '' : `<button class="btn alt block lockdep" data-act="exportTime">${G.lockMark()}Export all time (Excel)</button>`}`;
    }
  };
  G.act('tsWeek', d => { const cur = G.state.filter.tsWeek || G.addDays(G.today(), -((G.dow(G.today()) + 6) % 7)); G.state.filter.tsWeek = G.addDays(cur, +d.val); G.render(); });
  G.act('exportTime', () => G.xlsxExport({ title: 'Timesheets', base: 'Timesheets', sheets: [{ name: 'Timesheets', rows: [['Date', 'Customer', 'Job #', 'Job', 'Minutes', 'Hours', 'Note']].concat(G.all('timesheets').slice().sort((a, b) => a.date.localeCompare(b.date)).map(t => { const j = G.get('jobs', t.jobId) || {}; return [t.date, G.customer(j.customerId).name, j.num, j.title, t.minutes, G.r2(t.minutes / 60), t.note]; })) }] }));

  // ---------- Deleted items (N5): what was deleted, when, by whom, the amount; Restore puts it back ----------
  V.deleted = {
    title: 'Deleted items', tab: 'more',
    render() {
      const list = G.all('deleted').slice().sort((a, b) => b.at - a.at);
      // Removed customers past the 6-year mark: their money records can now be erased too.
      const ready = G.erasableRemoved(), readyHtml = ready.length ? `<div class="section-h"><h2>Ready to erase</h2></div><p class="small muted pad-l">Removed customers whose invoices and payments are past the 6 years tax rules require.</p><div class="list">${ready.map(c => `<div class="row"><div class="main"><b>Removed customer</b><small>${h(G.customerFile(c.id).invoices + ' invoices · ' + G.customerFile(c.id).payments + ' payments')} · kept until ${h(G.fmtDateY(G.eraseReadyOn(c.id)))}</small></div><div class="right">${G.isOwner() ? `<button class="btn red sm" data-act="eraseRemoved" data-id="${c.id}">Erase records</button>` : ''}</div></div>`).join('')}</div>` : '';
      if (!list.length && readyHtml) return readyHtml;
      if (!list.length) return G.empty('Nothing deleted yet. Anything you delete (payments, invoices, quotes, jobs, visits, customers…) is listed here and can be put back.');
      // Item 59 leftover (owner, 8 Dec): two headings — what was deleted (Restore) and the changes recorded with an Undo.
      const row = e => {
        const when = new Date(e.at).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' });
        const cust = !e.restoredAt && ((e.items || {}).customers || [])[0];
        const tail = e.change ? (e.undoneAt ? `<span class="small muted">Undone ${h(G.fmtShort(new Date(e.undoneAt).toISOString().slice(0, 10)))}</span>` : `<button class="btn alt sm" data-act="undoChange" data-id="${e.id}">Undo</button>`)
          : e.restoredAt ? `<span class="small muted">Restored ${h(G.fmtShort(new Date(e.restoredAt).toISOString().slice(0, 10)))}</span>`
          : (e.restore === false ? '' : `<button class="btn alt sm" data-act="restoreDeleted" data-id="${e.id}">Restore</button>`)
            + (cust && G.isOwner() ? `<button class="btn red sm" data-act="forgetDeleted" data-id="${e.id}">Remove for good</button>` : '');
        return `<div class="row"><div class="main"><b>${h(e.kind)}${e.amount ? ' · ' + money(e.amount) : ''}</b><small>${h(e.label)}</small><small>${h(when)} · ${h(G.userName(e.by))}</small></div><div class="right">${tail}</div></div>`;
      };
      const gone = list.filter(e => !e.change), changes = list.filter(e => e.change);
      return readyHtml + (gone.length ? `<div class="section-h"><h2>Deleted</h2></div><p class="small muted pad-l">Everything deleted is kept here — what, when, who and the amount. Restore puts it back as it was.</p><div class="list" id="delGone">${gone.map(row).join('')}</div>` : '')
        + (changes.length ? `<div class="section-h"><h2>Changes you can undo</h2></div><p class="small muted pad-l">A finished job, a job paid on the spot, a merge, and a job cancelled, paused, ended or rescheduled (with the visits it removed). Undo takes back just that change.</p><div class="list" id="delChanges">${changes.map(row).join('')}</div>` : '');
    }
  };
  // Undo one recorded change (build 4): only what it changed; refused if any of it changed since.
  G.act('undoChange', async d => {
    const e = G.get('deleted', d.id); if (!e) return;
    // A payment this change made goes for good (the server never takes a payment back): as the other Remove-for-good roads,
    // the locked space first, then its question, then the fresh code (owner's decision, 8 Dec). Other Undos ask neither.
    const payGone = (e.change || []).some(c => c.col === 'payments' && !c.before);
    if (payGone && !(await G.unlockSpace('Taking a payment back'))) return;
    if (!(await G.confirm(`Undo "${e.kind}: ${e.label}"? Everything it changed is put back as it was.`, 'Undo', false))) return;
    if (payGone && !(await G.forGoodCode('Taking a payment back'))) return;
    const r = G.undoChange(d.id);
    if (!r.ok) { G.warn(`Can't undo: ${r.col ? 'part of it was changed since' + (r.who ? ' by ' + r.who : '') : 'it is no longer there'}. Change it back by hand.`); return; }
    G.save(); G.render(); if (payGone) { await G.flush(); G.forGoodSend(); }
  });
  G.act('restoreDeleted', d => { const n = G.restoreDeleted(d.id); G.save(); G.render(); if (!n) G.warn('Nothing to put back — it is already there.'); });
  // A deleted customer (who had no money records — safe delete allows no other) erased for good.
  G.act('forgetDeleted', async d => {
    const e = G.get('deleted', d.id), c = e && ((e.items || {}).customers || [])[0]; if (!c || !G.isOwner()) return;
    if (!(await G.unlockSpace('Remove for good'))) return;
    if (!(await G.confirm(`Remove ${c.name} for good? The copy kept here is erased, with anything else of theirs in Deleted items. It cannot be put back.`, 'Continue'))) return;
    if (!(await G.confirm(`This cannot be undone. Remove ${c.name} for good?`, 'Remove for good'))) return;
    if (!(await G.forGoodCode('Remove for good'))) return;
    G.eraseCustomer(c.id, { full: true, jobIds: ((e.items || {}).jobs || []).map(j => j.id) }); G.save(); await G.flush(); G.render(); G.forGoodSend();
  });
  G.act('eraseRemoved', async d => {
    const c = G.get('customers', d.id); if (!c || !c.removed || !G.isOwner()) return;
    if (!(await G.unlockSpace('Erasing the records'))) return;
    const f = G.customerFile(c.id);
    if (!(await G.confirm(`Erase this removed customer's ${G.nOf(f.invoices, 'invoice', 'invoices')} and ${G.nOf(f.payments, 'payment', 'payments')}? They are past the 6 years tax rules require. Your past reports will no longer include them.`, 'Continue'))) return;
    if (!(await G.confirm('This cannot be undone. Erase the records?', 'Erase records'))) return;
    if (!(await G.forGoodCode('Erasing the records'))) return;
    G.eraseCustomer(c.id, { full: true }); G.save(); await G.flush(); await G.cleanPhotos(); G.render(); G.forGoodSend();
  });
})(window.G);

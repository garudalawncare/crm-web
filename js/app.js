/* Garuda CRM — router, global search, quick-create and startup. */
(function (G) {
  'use strict';
  const { h } = G;
  const $ = G.$;
  const TOP = ['home', 'schedule', 'invoices', 'more'];   // Route opens from Schedule › Day and Today (has a back button)
  let route = { name: 'home', id: null };

  G.setTitle = t => { $('#title').textContent = t; };
  G.notFound = () => G.empty('Not found — it may have been deleted.');
  G.go = hash => { if (location.hash === hash) G.render(); else location.hash = hash; };
  G.needCustomer = () => { if (G.all('customers').length) return true; G.warn('Add a customer first'); G.customerForm(); return false; };
  G.chips = (key, opts, cur) => `<div class="chips">${opts.map(([k, t]) => `<button class="chip ${k === cur ? 'on' : ''}" data-act="filter" data-key="${key}" data-val="${k}">${t}</button>`).join('')}</div>`;

  // Build 8: screens a role does not use (the server refuses what they would change anyway). name → permission (G.can).
  G.LOCK = { settings: 'settings', docset: 'settings', fields: 'settings', leadset: 'settings', templates: 'settings', mapscheck: 'team', import: 'import', past: 'import', deleted: 'deleted' };
  const shutFor = (name, crewShut) => crewShut || (G.LOCK[name] && !G.can(G.LOCK[name]));
  G.render = function (keepScroll = true) {
    const parts = (location.hash.replace(/^#\/?/, '') || 'home').split('/');
    // Login-first (stage L1): with no sign-in remembered on this phone, every address shows the sign-in page (Join a team
    // stays open: an invite signs in too). The web version has its own gate (web/web.js). An expired sign-in is still
    // remembered: the books open and the app asks to sign in again only to sync.
    const gated = G.gateOn();
    const name = gated ? (parts[0] === 'join' ? 'join' : 'signin') : G.views[parts[0]] ? parts[0] : 'home';
    document.body.classList.toggle('gated', gated);
    const same = route.name === name && route.id === (parts[1] || null);
    if (route.name !== name && G.ticked) G.ticked.clear();   // ticked visits belong to the screen they were ticked on
    route = { name, id: parts[1] || null };
    // Build 10: a crew login has its own My visits, visit page and More, and opens nothing else (no money, no customers).
    const crew = G.crewMode && G.crewMode(), crewShut = crew && !G.CREW_VIEWS.has(name);
    const v = (crew && G.views['crew_' + name]) || G.views[name], y = window.scrollY;
    document.body.classList.toggle('crew-mode', !!crew);
    const today = document.querySelector('.tabbar a[data-tab=home] em'); if (today) today.textContent = crew ? 'My visits' : 'Today';
    // Pre-replay build: the four tab screens carry no title (the green bar keeps search; Schedule puts its Day / Week / Month
    // switch there); inner pages keep theirs.
    G.setTitle(TOP.includes(name) ? '' : (v.title || 'Garuda CRM'));
    $('#headSlot').innerHTML = !shutFor(name, crewShut) && v.head ? v.head(route.id) : '';
    const root = $('#view');
    const shut = crewShut || (G.LOCK[name] && !G.can(G.LOCK[name]));
    // the locked space (security package): a whole screen in it shows its lock until it is open
    const spaced = !shut && G.SPACE && G.SPACE[name] && !G.spaceOpen();
    root.innerHTML = shut ? G.empty(crewShut ? 'Not open to crew. Your visits are on My visits.' : `Not open to your role (${h(G.ROLE_NAME[G.role()] || G.role())}). Ask the owner if you need it.`) : spaced ? G.spaceCard(G.SPACE[name]) : v.render(route.id);
    if (v.after && !shut && !spaced) v.after(root, route.id);
    document.querySelectorAll('.tabbar a').forEach(a => a.classList.toggle('on', a.dataset.tab === v.tab));
    // Counter on the Invoices tab: customers with completed work not invoiced yet.
    const n = crew ? 0 : G.unbilled().length, tb = document.querySelector('.tabbar a[data-tab=invoices]');
    let bd = tb.querySelector('.tab-badge'); if (!bd) { bd = document.createElement('i'); bd.className = 'tab-badge'; tb.appendChild(bd); }
    bd.textContent = n; bd.hidden = !n;
    $('#backBtn').hidden = TOP.includes(name);
    if (G.selBar) G.selBar();
    G.fillPhotos(root);
    G.wireDrag(root);
    G.keepFormWire(root); G.fbRestore();   // the button feedback standard: Save grey until a change; a state survives a redraw
    if (G._focusSearch) { const s = root.querySelector(`[data-search="${G._focusSearch.key}"]`); if (s) { s.focus(); s.setSelectionRange(G._focusSearch.pos, G._focusSearch.pos); } G._focusSearch = null; }
    window.scrollTo(0, same && keepScroll ? y : 0);
  };

  // Generic list controls.
  G.act('filter', d => { G.state.filter[d.key] = d.val; G.render(); });
  G.act('tab', d => { G.state.tab[d.key] = d.val; G.render(); });
  G.actChange = G.actChange || {};
  G.actChange.schedPick = el => { if (el.value) { G.state.day = el.value; G.render(); } };
  document.addEventListener('input', e => {
    const s = e.target.closest('[data-search]');
    if (!s) return;
    G.state.q[s.dataset.search] = s.value;
    G._focusSearch = { key: s.dataset.search, pos: s.selectionStart };
    G.render();
  });
  document.addEventListener('change', e => {
    const el = e.target.closest('[data-act-change]');
    if (el && G.actChange[el.dataset.actChange]) G.actChange[el.dataset.actChange](el);
  });

  // ---------- quick create ----------
  G.applyScale = () => document.documentElement.style.setProperty('--fs-scale', (+G.db().settings.fsScale || 1).toFixed(2));
  G.act('quickCreate', () => quickCreate());
  // Create in the tab bar (pre-replay build): a stack above the bar on the right — Job nearest the thumb, Customer, then
  // All options (the six-tile sheet). The + turns into ✕; the ✕ or the dimmed screen closes it. Crew never see it.
  let createOpen = false;
  G.createMenu = open => {
    if (open && G.crewMode && G.crewMode()) open = false;
    createOpen = !!open;
    $('#createTab').setAttribute('aria-expanded', String(createOpen));
    $('#createDim').hidden = !createOpen; $('#createStack').hidden = !createOpen;
  };
  function quickCreate() {
    if (G.crewMode && G.crewMode()) return;   // build 10: crew create nothing
    G.openSheet(`<h2>Create new</h2><div class="grid-create">
      ${[['newJob', '🔧', 'Job'], ['newCustomer', '👤', 'Customer'], ['newQuote', '📄', 'Quote'], ['newInvoice', '🧾', 'Invoice'], ['quickPay', '💵', 'Payment'], ['newExpense', '💸', 'Expense'], ['newLead', '📥', 'Lead']]
        .map(([a, i, t]) => `<button class="create-btn" data-act="${a}"><span>${i}</span>${t}</button>`).join('')}</div>
      <button class="btn alt block" data-act="close">Cancel</button>`);
  }
  G.act('quickPay', () => {
    const cs = G.all('customers').filter(c => !G.isInactive(c)).map(c => ({ c, bal: G.customerBalance(c.id) })).sort((a, b) => b.bal - a.bal || a.c.name.localeCompare(b.c.name));
    if (!cs.length) { G.warn('Add a customer first'); return; }
    G.pick('Who paid?', cs.map(x => ({ id: x.c.id, title: x.c.name, sub: x.bal > 0 ? 'Owes ' + G.money(x.bal) : 'Nothing owing — saves as credit', search: G.customerSearchText(x.c) })), id => G.actions.custPayment({ id }));
  });

  // ---------- global search ----------
  function search() {
    if (G.crewMode && G.crewMode()) return;
    G.openSheet(`<h2>Search everything</h2><input class="search" id="gs" placeholder="Name, phone, address, job, invoice #…" autocomplete="off"><div id="gsr"></div><button class="btn alt block" data-act="close">Close</button>`);
    const inp = $('#gs'), out = $('#gsr'); setTimeout(() => inp.focus(), 50);
    inp.oninput = () => {
      const q = inp.value.trim().toLowerCase(); if (!q) { out.innerHTML = ''; return; }
      const m = (...xs) => xs.some(s => String(s || '').toLowerCase().includes(q));
      const res = [];
      G.all('customers').forEach(c => { if (G.matches(q, G.customerSearchText(c))) res.push([`#/customer/${c.id}`, '👤', c.name, c.phone || c.billingAddress]); });
      G.all('properties').forEach(p => { if (m(p.address)) res.push([`#/customer/${p.customerId}`, '🏡', p.address, G.customer(p.customerId).name]); });
      G.all('jobs').forEach(j => { if (m(j.title, '#' + j.num, 'job ' + j.num)) res.push([`#/job/${j.id}`, '🔧', `Job ${G.jobNo(j)} ${j.title}`, G.customer(j.customerId).name]); });
      // A draft has no number yet (build 3): found by its title or as "draft", shown as "Draft".
      const nk = (x, w) => x.num ? ['#' + x.num, w + ' ' + x.num] : ['draft ' + w];
      G.all('quotes').forEach(x => { if (m(...nk(x, 'quote'), x.title)) res.push([`#/quote/${x.id}`, '📄', `Quote ${G.docNo(x)}`, G.customer(x.customerId).name]); });
      G.all('invoices').forEach(x => { if (m(...nk(x, 'invoice'), x.num ? 'inv ' + x.num : '')) res.push([`#/invoice/${x.id}`, '🧾', `Invoice ${G.docNo(x)}`, G.customer(x.customerId).name + ' · ' + G.invStatus(x)]); });
      G.all('notes').forEach(n => { if (m(n.text)) res.push([`#/customer/${n.customerId}`, '📝', n.text.slice(0, 60), G.customer(n.customerId).name]); });
      (G.leadsOpen ? G.leadsOpen() : []).forEach(l => { if (m(l.name, l.phone, l.phone2, l.email, l.address, l.asked) || (G.phone10(q) && [G.phone10(l.phone), G.phone10(l.phone2)].includes(G.phone10(q)))) res.push([`#/lead/${l.id}`, '📥', l.name || l.phone || 'Lead', `Lead · ${l.source || ''} · ${l.status}`]); });
      out.innerHTML = res.length ? `<div class="list">${res.slice(0, 40).map(([hr, i, t, s]) => `<a class="row" href="${hr}"><div class="avatar sm">${i}</div><div class="main"><b>${h(t)}</b><small>${h(s || '')}</small></div></a>`).join('')}</div>` : G.empty('No results');
    };
  }

  // ---------- startup ----------
  let notifyTimer;
  G.onSave.push(() => { clearTimeout(notifyTimer); notifyTimer = setTimeout(() => { G.scheduleNotifications && G.scheduleNotifications(false); G.syncArrivalWatch(); }, 3000); });

  // Live clocks: any element with data-timer-start shows h:mm:ss since then.
  G.clockText = start => { const s = Math.max(0, Math.floor((Date.now() - +start) / 1000)); return `${Math.floor(s / 3600)}:${G.pad(Math.floor(s / 60) % 60)}:${G.pad(s % 60)}`; };
  setInterval(() => document.querySelectorAll('[data-timer-start]').forEach(el => { el.textContent = G.clockText(el.dataset.timerStart); }), 1000);

  async function boot() {
    if (G.webStop) return;   // the web version opened inside another page's frame: it does not start
    try { await G.load(); } catch (e) { $('#view').innerHTML = `<div class="empty">Could not open storage: ${h(e.message)}</div>`; return; }
    $('#createTab').onclick = () => G.createMenu(!createOpen);
    $('#createDim').onclick = () => G.createMenu(false);
    document.querySelectorAll('#createStack [data-create]').forEach(b => { b.onclick = () => { const a = b.dataset.create; G.createMenu(false); if (a === 'all') quickCreate(); else G.actions[a]({}); }; });
    $('#searchBtn').onclick = search;
    $('#backBtn').onclick = () => history.length > 1 ? history.back() : G.go('#/');
    // Leaving a screen with changes not saved (a Settings form) asks first; "Leave" goes on, Cancel stays with the changes.
    let leaving = false;
    window.addEventListener('hashchange', e => {
      const f = !leaving && G.unsavedForm();
      if (f) { const to = location.hash; history.replaceState(null, '', new URL(e.oldURL).hash || '#/');
        G.confirm('Leave without saving your changes?', 'Leave', false).then(ok => { if (ok) { leaving = true; f._dirty = false; location.hash = to; setTimeout(() => { leaving = false; }, 0); } });
        return; }
      G.closeSheet(); G.createMenu(false); if (G.mapExit) G.mapExit(); G.render(false); });
    // Pressed: a short buzz on the phone with every button (the standard's "pressed" step; the look is in app.css).
    document.addEventListener('pointerdown', e => { if (G.native() && navigator.vibrate && e.target.closest && e.target.closest('.btn, .tabbar a, .icon-btn')) { try { navigator.vibrate(8); } catch (x) { /* no buzz here */ } } }, { capture: true, passive: true });
    G.applyScale();
    if (G.trustCheck) G.trustCheck();   // trust this device: 90 days from the sign-in with the code
    G.render(false);
    G.showLock();

    const P = G.native();
    let hiddenAt = 0, lastDay = G.today();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { hiddenAt = Date.now(); G.flush(); G.stopArrivalWatch(); return; }
      G.syncArrivalWatch();
      if (hiddenAt && Date.now() - hiddenAt > 60000) G.showLock();
      if (G.refreshSignIn) G.refreshSignIn().catch(() => {});   // keep the sign-in fresh when there is signal
      // New day while the app stayed open: extend recurring schedules and refresh.
      if (G.today() !== lastDay) { lastDay = G.today(); if (G.topUpAll()) G.save(); if (!G.sheetOpen()) G.render(); }
    });
    window.addEventListener('pagehide', () => G.flush());
    if (P && P.App) {
      // Android back button: close sheet → go back → exit.
      P.App.addListener('backButton', () => {
        if (document.getElementById('pdfView')) G.closePdf();
        else if (document.getElementById('xlView')) G.closeXl();
        else if (!$('#createStack').hidden) G.createMenu(false);
        else if (G.mapExit && G.mapExit()) { /* the full-screen map closed */ }
        else if (G.sheetOpen()) G.closeSheetAsk();
        else if (route.name !== 'home') { if (TOP.includes(route.name)) G.go('#/'); else history.back(); }
        else P.App.exitApp();
      });
    }
    // Tapping a "reminder due" notification opens that invoice and the prefilled reminder text.
    if (P && P.LocalNotifications) P.LocalNotifications.addListener('localNotificationActionPerformed', ev => {
      const id = ev && ev.notification && ev.notification.extra && ev.notification.extra.invoiceId, inv = id && G.get('invoices', id);
      if (!inv) return;
      location.hash = '#/invoice/' + id;
      const c = G.customer(inv.customerId), ph = c.phone2 || c.phone;
      if (ph && G.isOpenInv(inv)) setTimeout(() => { G.logReminder(inv); location.href = G.sms(ph, G.reminderText(inv)); }, 600);
    });
    G.syncArrivalWatch();
    setTimeout(() => { G.tileClear().catch(() => {}); G.cleanShareCache(); G.autoBackup().catch(() => {}); G.cleanPhotos().catch(() => {}); G.scheduleNotifications && G.scheduleNotifications(false); if (G.refreshSignIn) G.refreshSignIn().catch(() => {}); if (G.syncOnStart) G.syncOnStart(); }, 3000);
    if (!P && !G.WEB && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  document.addEventListener('DOMContentLoaded', boot);
})(window.G);

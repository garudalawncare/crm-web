/* Garuda CRM, web version — the desktop frame (stage W1). Loaded after the app's own files, only by the web entry page.
   - The gate: nothing of the business shows until this browser is connected to the server, the person is signed in (with
     two-factor where the server asks for it) and their role uses the web (owner, admin, office). Crew use the phone app;
     the lead feed has no screens. Then the books are downloaded into memory (sync on, as a phone joining).
   - The frame: a sidebar instead of the bottom tabs from 900 px wide; the live status and the account in the top bar.
   - Live: the server is asked every 10 s while the page is visible, and soon after a change here.
   - Updates: every 10 minutes it looks for a newer version and offers Reload (never by itself, never while changes wait).
   - Closing or reloading with changes not sent yet asks first. Sign-out sends what waits, then forgets the session. */
(function (G) {
  'use strict';
  if (!G.WEB) return;
  const { h } = G;
  const $ = G.$;
  const V = G.views;
  const P = () => G.phone();
  const cli = () => GAuth.client(P().server || {});
  G.WEB_POLL_MS = 10000;
  G.WEB_VERSION_MS = 10 * 60000;
  G.WEB_ROLES = ['owner', 'admin', 'office'];
  // Nothing is kept on the computer, so the phone's PIN lock has nothing to guard.
  G.showLock = () => {};
  // The gate is open to every sign-in, crew too (the app's crew mode would otherwise shut it before it says why).
  if (G.CREW_VIEWS) G.CREW_VIEWS.add('websignin');

  // ---------- the gate ----------
  const member = a => (a.memberships || []).find(m => !m.needs_two_factor || a.aal === 'aal2');
  let entering = null, enterError = '', signingOut = false, wanted = '';
  G.webState = () => {
    const a = P().auth;
    if (!P().server) return 'connect';
    if (G.webAsking && !(a && a.access)) return 'asking';   // a new tab: an open one is handing over its sign-in
    if (!a || !a.access || a.expired) return 'signin';
    if (a.pending) return 'code';
    if (!a.memberships) return 'signin';
    const m = member(a);
    if (!m) return a.memberships.length ? 'code' : 'nomember';
    if (!G.WEB_ROLES.includes(m.role)) return m.role === 'crew' ? 'crew' : 'notweb';
    if (!G.syncOn()) return 'loading';
    return 'ready';
  };
  async function enter() {
    if (entering) return entering;
    enterError = '';
    entering = (async () => {
      const r = await G.syncStart();
      if (!r || !r.ok) enterError = (r && r.error) || 'The books could not be downloaded.';
      else if (G.webState() === 'ready') { const to = wanted && !/^#\/?websignin/.test(wanted) ? wanted : '#/'; wanted = '';
        // only off the sign-in screen: a page the person already opened in the meantime stays (7 Dec)
        if (!location.hash || /^#\/?websignin/.test(location.hash)) history.replaceState(null, '', to); }
    })().finally(() => { entering = null; G.render(false); });
    return entering;
  }
  V.websignin = {
    title: 'Garuda CRM', tab: '',
    render() {
      const st = G.webState(), a = P().auth || {};
      const note = '<p class="small muted">Nothing about your business is kept on this computer. Closing the browser signs you out — unless you trust this browser: then only your sign-in is kept, for 90 days.</p>';
      if (st === 'connect') return `<div class="card web-gate"><h3>Connect this browser to your business's server</h3>
          <p class="small muted">Once in this browser. From your server's dashboard: the project address and its publishable key (Project Settings → API). The publishable key is meant for apps; never use the secret one.</p>
          <form id="acServer">${G.fld('Server address', 'url', '', 'url', 'placeholder="https://….example" required autocomplete="off"')}${G.fld('Publishable key', 'key', '', 'text', 'required autocomplete="off" autocapitalize="off" spellcheck="false"')}
          <button class="btn block">Save</button></form></div>`;
      if (st === 'asking') return '<div class="card web-gate"><h3>Opening…</h3></div>';
      if (st === 'signin') return `<div class="card web-gate"><h3>Sign in</h3><p class="small muted">Server: ${h(P().server.url.replace(/^https?:\/\//, ''))}</p>
          <form id="acSignIn">${G.fld('Email', 'email', a.email || '', 'email', 'required autocomplete="username"')}${G.fld('Password', 'password', '', 'password', 'required autocomplete="current-password"')}
          <label class="checkline"><input type="checkbox" name="trust" id="webTrust"> Trust this browser: stay signed in here for 90 days, no code (your own computer only)</label>
          <button class="btn block">Sign in</button></form>${a.expired ? '<p class="small red-t">The server ended the sign-in. Sign in again.</p>' : ''}${note}
          <button class="btn alt block mt" data-act="acForget">Change server</button></div>`;
      if (st === 'code') return `<div class="web-gate">${V.account.render()}</div>`;
      const out = msg => `<div class="card web-gate"><h3>${h(a.email || '')}</h3><p>${msg}</p><button class="btn alt block" data-act="webSignOut">Sign out</button></div>`;
      if (st === 'crew') return out('The web version is not for crew yet. Your visits are in the Garuda CRM app on your phone.');
      if (st === 'notweb') return out('This sign-in has no screens in the web version.');
      if (st === 'nomember') return out('This account is not in a team yet. Ask the owner for an invite.');
      if (st === 'loading') return `<div class="card web-gate"><h3>${enterError ? 'Not loaded' : 'Loading the books…'}</h3>
          ${enterError ? `<p class="small red-t">${h(enterError)}</p><button class="btn block" data-act="webRetry">Try again</button><button class="btn alt block mt" data-act="webSignOut">Sign out</button>` : '<p class="small muted">Downloading what your role sees from the server.</p>'}</div>`;
      return '';
    },
    after(root) { V.account.after(root); if (G.webState() === 'loading' && !enterError && !entering) enter();
      const tr = root.querySelector('#webTrust');   // remembered for this tab until the sign-in (with its code) is complete
      if (tr) { try { tr.checked = !!sessionStorage.getItem('garudaWeb.wantTrust'); } catch (e) { /* fine */ }
        tr.onchange = () => { try { if (tr.checked) sessionStorage.setItem('garudaWeb.wantTrust', '1'); else sessionStorage.removeItem('garudaWeb.wantTrust'); } catch (e) { /* fine */ } }; } }
  };
  G.act('webRetry', () => { enterError = ''; G.render(); });
  // One sign-in per browser (security package, 7 Dec): a sign-in another tab of this browser made or refreshed comes here
  // too; a sign-out there signs this tab out as well, after sending what waits here.
  if (G.webOnAuth) {
    // (a tab still loading takes it once its books are open: before that the app reads it from this tab's session storage)
    const takeAuth = a => { if (!G.db()) { setTimeout(() => takeAuth(a), 100); return; }
      if (P().auth && P().auth.access === a.access) { G.render(); return; }
      const mine = P().auth || {}; P().auth = Object.assign({}, a, mine.memberships && !a.memberships ? { memberships: mine.memberships } : {}); G.save(); G.render(); };
    G.webOnAuth(takeAuth);
    G.webOnAskDone(() => G.render());
    G.webOnSignOut(async () => { if (G.syncOn() && G.syncWaiting()) await G.syncNow().catch(() => {});
      G.webForget(true); signingOut = true; location.replace(location.pathname); });
  }

  // A poll redraws the open screen when it ends (sync.js). While someone is typing in the page, or a field on it holds a
  // change not saved yet (search boxes aside), that redraw waits, so nothing typed is ever wiped; it happens once the page
  // holds nothing unsaved. Redraws the person causes (a click, a choice, a key, saving) happen as always.
  let polling = 0, heldBack = false;
  // (the background redraws: the end of a sync run, and of a photo round, which runs on its own after each sync)
  for (const f of ['syncNow', 'photoSyncNow']) { const f0 = G[f]; if (f0) G[f] = function () { polling++; return Promise.resolve(f0.apply(this, arguments)).finally(() => { polling--; }); }; }
  const typing = () => { const t = document.activeElement, v = document.getElementById('view');
    return !!(t && v && v.contains(t) && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable) && plain(t)); };
  const plain = el => !el.closest('[data-search]') && !el.hasAttribute('data-search');
  const edited = () => { const v = document.getElementById('view'); if (!v) return false;
    return [...v.querySelectorAll('input, textarea, select')].some(el => plain(el) && (el.tagName === 'SELECT' ? (el.multiple ? [...el.options].some(o => o.selected !== o.defaultSelected) : el.selectedIndex !== Math.max(0, [...el.options].findIndex(o => o.defaultSelected)))
      : el.type === 'checkbox' || el.type === 'radio' ? el.checked !== el.defaultChecked : el.type === 'file' ? false : el.value !== el.defaultValue)); };
  const busy = () => typing() || edited();
  // Item 40 (7 Dec): leaving a field by pressing a button used to run the held redraw between the press and the click,
  // so the page changed under the finger and the first tap was lost. While a press is down the redraw waits for the click.
  let pressing = false, afterPress = false;
  const release = () => { if (pressing) { afterPress = true; return; } setTimeout(() => { if (heldBack && !busy()) G.render(true, true); }, 0); };
  document.addEventListener('pointerdown', () => { pressing = true; }, true);
  const pressOver = () => { if (!pressing) return; pressing = false; if (afterPress) { afterPress = false; setTimeout(release, 0); } };
  ['pointerup', 'pointercancel'].forEach(t => document.addEventListener(t, () => setTimeout(pressOver, 0), true));
  document.addEventListener('focusout', release); document.addEventListener('input', release);
  let userTick = false;   // a redraw in the same moment as the person's own click, choice or key is theirs: never held back
  ['click', 'change', 'input', 'submit', 'keydown'].forEach(t => document.addEventListener(t, () => { userTick = true; setTimeout(() => { userTick = false; }, 0); }, true));
  G.webHeldBack = () => heldBack || !!(G.bgWaiting && G.bgWaiting());   // for the tests (a background redraw may be held in app.js too)
  if (G.bgBusy) G.bgBusy.push(busy);   // a background redraw also waits while someone types or holds a change not saved
  // The router: everything goes through the gate; the address asked for is kept and opened once in.
  const render0 = G.render;
  G.render = function (keepScroll, bg) {
    if (polling && !userTick && !G.navigating && busy()) { heldBack = true; return; }   // (going to another screen is never held: replay Day 20)
    heldBack = false;
    const st = G.webState(), gate = /^#\/?websignin/.test(location.hash);
    document.documentElement.classList.toggle('web-out', st !== 'ready');
    if (st !== 'ready' && !gate) { wanted = location.hash || '#/'; history.replaceState(null, '', '#/websignin'); }
    else if (st === 'ready' && gate) history.replaceState(null, '', wanted || '#/');
    render0.call(this, keepScroll, bg);
    frame();
  };

  // Phone-only screens: not in the web version.
  const PHONE_ONLY = { security: 'The PIN lock is for a phone. Nothing is kept on this computer.', import: 'Importing is done in the app on your phone.', past: 'Uploading past seasons is done in the app on your phone.', addresses: 'The offline address list is for a phone.' };
  Object.keys(PHONE_ONLY).forEach(k => { const o = V[k]; if (o) V[k] = { title: o.title, tab: o.tab, render: () => G.empty('Not in the web version. ' + PHONE_ONLY[k]) }; });

  // ---------- the frame: sidebar, live status, account ----------
  const NAV = [
    ['#/', '☀', 'Today', ['home']],
    ['#/activity', '⚡', 'Activity', ['activity']],
    ['#/board', '🧭', 'Live board', ['board']],
    ['#/schedule', '📅', 'Schedule', ['schedule', 'route', 'visit']],
    ['#/leads', '📥', 'Leads', ['leads', 'lead']],
    ['#/customers', '👥', 'Customers', ['customers', 'customer', 'duplicates']],
    ['#/jobs', '🔧', 'Jobs', ['jobs', 'job']],
    ['#/quotes', '📄', 'Quotes', ['quotes', 'quote']],
    ['#/invoices', '🧾', 'Invoices', ['invoices', 'invoice', 'billing', 'owing', 'batch']],
    ['#/payments', '💵', 'Payments', ['payments']],
    ['#/expenses', '💸', 'Expenses', ['expenses']],
    ['#/reports', '📊', 'Reports', ['reports']],
    ['#/team', '🧑‍🤝‍🧑', 'Team', ['team', 'teamdeletes', 'held'], () => G.syncOn() && ['owner', 'admin'].includes(G.role())],   // stage W6
    ['#/settings', '⚙️', 'Settings', ['settings', 'docset', 'leadset', 'fields', 'reminders', 'templates'], () => G.can('settings')],
    ['#/more', '☰', 'More', []]
  ];
  const shown = () => NAV.filter(x => !x[4] || x[4]());   // Team and Settings for the roles that use them
  G.webNav = () => shown().map(x => x[0]);
  const routeName = () => { const n = (G.hashPath().replace(/^#\/?/, '') || 'home').split('/')[0]; return V[n] ? n : 'home'; };
  function frame() {
    const side = $('#webSide'); if (!side) return;
    const st = G.webState(), a = P().auth || {}, m = a.access ? member(a) : null, n = routeName();
    const nav = shown(), on = nav.find(x => x[3].includes(n)) || nav[nav.length - 1];
    document.body.dataset.route = n;   // the stylesheet sizes some screens by what they are (forms narrower, reports wider)
    // Written only when it differs (Sunday pack, group 1): rewriting the links on every redraw replaced the link under a
    // press, so a sidebar tap just after a save could be lost.
    const put = (el, prop, v) => { if (el && el[prop] !== v) el[prop] = v; };
    put(side.querySelector('.ws-links'), 'innerHTML', nav.map(x => `<a class="ws-link ${x === on ? 'on' : ''}" href="${x[0]}"><span aria-hidden="true">${x[1]}</span>${h(x[2])}</a>`).join(''));
    put(side.querySelector('.ws-biz'), 'textContent', (P().sync && P().sync.businessName) || '');
    put(side.querySelector('.ws-who'), 'innerHTML', st === 'ready' ? `<b>${h(a.email || '')}</b><small>${h((G.ROLE_NAME && m && G.ROLE_NAME[m.role]) || (m && m.role) || '')}</small>` : '');
    live();
  }
  // The connection mark (Sunday pack, 14 Dec): nothing while the books are live; a red dot only when the server cannot be
  // reached, and a tap says why and what waits.
  function live() {
    const el = $('#webLive'); if (!el) return;
    const sy = P().sync, on = !!(sy && sy.on && G.webState() === 'ready');
    const w = on ? G.syncWaiting() : 0, bad = on && !!sy.lastError && (!sy.lastOk || sy.lastErrorAt > sy.lastOk);
    const since = bad && sy.lastOk ? ' since ' + new Date(sy.lastOk).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' }) : '';
    const why = bad ? `No connection to the server${since}${sy.lastError ? ' (' + sy.lastError + ')' : ''}.${w ? ` ${w} change${w > 1 ? 's' : ''} waiting to be sent: they go up by themselves when the connection is back.` : ' Nothing is waiting to be sent.'}` : '';
    if (el.dataset.why !== why) { el.dataset.why = why; el.title = why; }
    if (el.hidden === bad) el.hidden = !bad;
    el.classList.toggle('bad', bad);
  }
  G.act('webLiveWhy', () => { const el = $('#webLive'); if (el && el.dataset.why) G.warn(el.dataset.why); });

  document.addEventListener('DOMContentLoaded', () => {
    if (G.webStop) return;
    const side = document.createElement('aside'); side.id = 'webSide'; side.className = 'websidebar'; side.setAttribute('aria-label', 'Main');
    side.innerHTML = `<div class="ws-brand"><b>Garuda CRM</b><small class="ws-biz"></small></div>
      <button type="button" class="btn block ws-create" data-act="quickCreate">＋ Create</button>
      <nav class="ws-links"></nav><div class="ws-grow"></div>
      <div class="ws-account"><div class="ws-who"></div><button type="button" class="btn alt sm block" data-act="webSignOut">Sign out</button></div>`;
    document.body.prepend(side);
    const lv = document.createElement('button'); lv.type = 'button'; lv.id = 'webLive'; lv.className = 'web-live'; lv.hidden = true; lv.dataset.act = 'webLiveWhy';
    lv.setAttribute('aria-label', 'No connection: tap for the reason'); lv.textContent = '●';
    $('#searchBtn').before(lv);
    setInterval(live, 1000);
    poll(); versionLoop();
  });

  // ---------- live ----------
  function poll() { setTimeout(() => { if (!document.hidden && G.webState() === 'ready') G.syncNow().catch(() => {}); poll(); }, G.WEB_POLL_MS); }
  G.onSave.push(() => { if (G.syncOn() && G.syncWaiting()) G.syncSoon(1500); });   // a change here goes up within seconds (the phone waits ~20 s)

  // ---------- sign-out, and leaving with changes not sent ----------
  G.act('webSignOut', async () => {
    const unsent = () => G.syncOn() ? G.syncWaiting() + (G.personUnsent ? G.personUnsent() : 0) : 0;   // the person's own settings too (Day 20)
    let w = unsent();
    if (w) { await G.syncNow().catch(() => {}); w = unsent(); }
    if (!(await G.confirm(w ? `${w} change${w > 1 ? 's' : ''} could not be sent and will be lost. Sign out anyway?` : 'Sign out of this browser?', 'Sign out', !!w))) return;
    const a = P().auth; if (a && a.access) await cli().signOut(a).catch(() => {});
    G.webForget(); signingOut = true; location.replace(location.pathname);
  });
  // (a change of the person's own settings not sent yet counts too: replay Day 20, a Display tick lost with the closed tab;
  // and typing not saved yet in a sheet or a Settings form, sync or not: replay Day 21, a reload lost a new job half typed)
  window.addEventListener('beforeunload', e => { if (signingOut) return;
    if ((G.syncOn && G.syncOn() && (G.syncWaiting() || (G.personUnsent && G.personUnsent()))) || (G.unsavedTyped && G.unsavedTyped())) { e.preventDefault(); e.returnValue = ''; } });

  // ---------- a newer version ----------
  G.webCheckVersion = async () => {
    try {
      const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return false;
      const v = +(await r.json()).version; if (!(v > +window.GARUDA_VERSION)) return false;
      let el = $('#webNew'); if (!el) { el = document.createElement('div'); el.id = 'webNew'; el.className = 'web-new'; document.body.appendChild(el); }
      el.innerHTML = `<span>A new version is ready.</span><button type="button" class="btn sm" data-act="webReload">Reload</button>`;
      return true;
    } catch (e) { return false; }
  };
  G.act('webReload', async () => {
    if (G.syncOn() && G.syncWaiting()) { await G.syncNow().catch(() => {}); if (G.syncWaiting()) { G.warn('Changes are still waiting to be sent. Reload once they are sent.'); return; } }
    signingOut = true; location.reload();
  });
  function versionLoop() { setTimeout(() => { G.webCheckVersion().finally(versionLoop); }, G.WEB_VERSION_MS); }

  // ---------- keys ----------
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || G.webState() !== 'ready') return;
    const t = e.target, typing = t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
    if (e.key === 'Escape' && G.sheetOpen()) { G.closeSheetAsk(); return; }   // asks first when something was typed, like Cancel (E-day, 15 Dec)
    if (typing) return;
    if (e.key === '/') { e.preventDefault(); $('#searchBtn').click(); }
    else if (e.key === 'n' && !G.sheetOpen()) { e.preventDefault(); G.actions.quickCreate(); }
  });
})(window.G);

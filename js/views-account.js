/* Account & sync (sync step 2, build 2, 25 Nov 2026): connect this phone to the business's server, sign in
   with email + password, two-factor (authenticator app) where the server needs it. Everything here is this
   phone's own (G.phone().server, G.phone().auth): never in the business data, a backup or a sync.
   Login-first (stage L1, owner 3 Dec 2026): with no sign-in remembered the app opens on the sign-in page (V.signin, the
   same forms); a sign-in brings the business's books down by itself and is remembered, so after that the app opens
   straight into the books, with or without signal. Signing out removes the books from the phone once nothing waits to
   be sent. The PIN stays the phone's lock. */
(function (G) {
  'use strict';
  const { h } = G;
  const V = G.views;
  const P = () => G.phone();
  const cli = () => GAuth.client(P().server || {});
  let busy = false, enrolling = null;   // enrolling: { id, qr, secret, uri } while setting up two-factor
  const signedIn = () => { const a = P().auth; return !!(a && a.access && !a.pending); };
  // Two-factor is needed when the server says so for this person's role (owner, office); unknown → needed.
  const needs2fa = a => !a.memberships || a.memberships.some(m => m.needs_two_factor);
  G.accountLine = () => { const a = P().auth; if (!P().server) return 'Not connected'; if (!a || !a.access) return 'Not signed in'; if (a.pending) return 'Finish two-factor'; if (a.expired) return a.email + ' · sign in again';
    return G.syncLine && G.syncLine() ? G.syncLine() : a.email + ' · sync off'; };
  // Photos (sync build 5): sent in the background after the records; the count is from the last photo round.
  const photoLine = () => { const ph = P().photoSync || {}, bad = Object.keys(ph.bad || {}).length, del = Object.keys(ph.del || {}).length;
    return `<p class="small muted" id="photoLine">Photos: ${ph.waiting ? `${ph.waiting} to upload${ph.lastError ? ' · ' + h(ph.lastError) : ''}` : ph.lastOk ? 'all on the server' : 'not sent yet'}${del ? ` · ${del} to delete on the server` : ''}</p>${bad ? `<p class="small red-t">${bad} photo${bad > 1 ? 's' : ''} the server did not take (kept on this phone only).</p>` : ''}`; };
  const syncCard = a => { const sy = P().sync, t = x => new Date(x).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' });
    const ready = ['invoices', 'quotes', 'jobs'].reduce((n, c) => n + G.all(c).filter(x => x.numberPending && !x.num).length, 0), waiting = G.syncWaiting ? G.syncWaiting() : 0;
    const bad = Object.keys((sy && sy.rejected) || {}).length;
    if (sy && sy.on) return `<div class="card" id="syncCard"><h3>Sync</h3>
        <p class="big-line"><b>${h(G.syncLine())}</b></p>
        <p class="small muted">${sy.lastOk ? 'Last synced ' + h(t(sy.lastOk)) : 'Not synced yet'}${waiting ? ` · ${waiting} change${waiting > 1 ? 's' : ''} on this phone to send` : ' · nothing waiting'}</p>
        ${ready ? `<p class="small">${ready} document${ready > 1 ? 's' : ''} ready to issue: ${ready > 1 ? 'they get their numbers' : 'it gets its number'} from the server with signal.</p>` : ''}
        ${bad ? `<p class="small red-t">${bad} change${bad > 1 ? 's' : ''} the server could not read (kept on this phone only).</p>` : ''}
        ${G.role() === 'crew' && sy.crewWindow && sy.crewWindow.from ? `<p class="small muted">Crew: your own visits from ${h(G.fmtShort(sy.crewWindow.from))} to ${h(G.fmtShort(sy.crewWindow.to))}.</p>` : ''}
        ${photoLine()}
        <button class="btn block" data-act="syncNow">Sync now</button>
        <p class="small muted">Syncs by itself on opening, when you come back to the app, every few minutes, and soon after changes. With no signal the app keeps working and syncs later.</p></div>`;
    if (!a.memberships || !a.memberships.length) return '';
    // Login-first: sync starts by itself at sign-in. Still off here only when the server was out of reach at that moment
    // (it is tried again by itself). The first upload (build 4) is parked: no longer offered.
    return `<div class="card" id="syncCard"><h3>Sync</h3><p class="small muted">The business’s books come down as soon as there is signal; this phone tries again by itself.</p>
      ${sy && sy.lastError ? `<p class="small red-t">${h(sy.lastError)}</p>` : ''}<button class="btn alt block" data-act="syncStart">Try now</button></div>`; };
  const rolesText = a => (a.memberships || []).map(m => `${G.ROLE_NAME[m.role] || m.role} · ${m.business_name || 'business'}`).join(', ');
  // Build 8: a phone the owner removed from the team (it erased the business's data when it found out).
  const removedCard = () => { const r = P().sync && P().sync.removed; return r ? `<div class="card" id="acRemoved"><h3>Removed from the team</h3><p class="small">You were removed from ${h(r.business || 'the business')}${r.removedAt ? ' on ' + h(new Date(r.removedAt).toLocaleDateString('en-CA', { dateStyle: 'medium' })) : ''}. This phone’s copy of its data was erased and it no longer syncs.</p></div>` : ''; };

  V.account = {
    title: 'Account & sync', tab: 'more',
    render() {
      const s = P().server, a = P().auth;
      if (!s) return `${removedCard()}<div class="card"><h3>Invited to a team?</h3><p class="small muted">Paste the invite the owner sent you.</p><a class="btn block" href="#/join">Join a team</a></div>
          <div class="card"><h3>Connect to your business's server</h3>
          <p class="small muted">Once, on each phone. From your server's dashboard: the project address and its publishable key (Project Settings → API). The key is meant to be in apps; never use the secret one.</p>
          <form id="acServer">${G.fld('Server address', 'url', '', 'url', 'placeholder="https://….example" required autocomplete="off"')}${G.fld('Publishable key', 'key', '', 'text', 'required autocomplete="off" autocapitalize="off" spellcheck="false"')}
          <button class="btn block">Save</button></form></div>
          <p class="small muted pad-l">Once on each phone. Your business’s books come down after you sign in.</p>`;
      const host = h(s.url.replace(/^https?:\/\//, ''));
      if (a && a.pending) {
        if (a.pending === 'code') return `<div class="card"><h3>Two-factor code</h3><p class="small muted">Open your authenticator app and type the 6-digit code for this account (${h(a.email)}).</p>
          <form id="acCode">${G.fld('Code', 'code', '', 'text', 'inputmode="numeric" pattern="[0-9 ]{6,7}" autocomplete="one-time-code" required')}<button class="btn block">Confirm</button></form>
          <button class="btn alt block mt" data-act="acCancel">Cancel</button></div>`;
        const e = enrolling;
        return `<div class="card"><h3>Set up two-factor</h3><p class="small muted">Your role needs it: a 6-digit code from an authenticator app, as well as your password. Use any authenticator app.</p>
          ${e ? `<p class="small">On this phone: <a class="btn alt" href="${h(e.uri)}">Add to authenticator app</a></p>
            <p class="small">Or scan with another phone:</p><img class="qr" alt="Two-factor code to scan" src="${h(e.qr)}">
            <p class="small">Or type this key: <b class="mono" id="acSecret">${h(e.secret.replace(/(.{4})/g, '$1 ').trim())}</b></p>
            <form id="acEnroll">${G.fld('Code from the app', 'code', '', 'text', 'inputmode="numeric" pattern="[0-9 ]{6,7}" autocomplete="one-time-code" required')}<button class="btn block">Confirm</button></form>`
          : `<button class="btn block" data-act="acEnrollStart">Set up</button>`}
          <button class="btn alt block mt" data-act="acCancel">Cancel</button></div>`;
      }
      if (!a || !a.access) return `<div class="card"><h3>Sign in</h3><p class="small muted">Server: ${host}</p>
          <form id="acSignIn">${G.fld('Email', 'email', (a && a.email) || '', 'email', 'required autocomplete="username"')}${G.fld('Password', 'password', '', 'password', 'required autocomplete="current-password"')}
          <button class="btn block">Sign in</button></form>
          <p class="small muted">New here? Ask the owner for an invite, then use Join a team.</p></div>
          <a class="btn alt block" href="#/join">Join a team with an invite</a>${removedCard()}
          <button class="btn alt block mt" data-act="acForget">Change server</button>`;
      return `<div class="card"><h3>Signed in</h3>
          <p><b>${h(a.email)}</b></p>
          <p class="small">${a.aal === 'aal2' ? '🔐 Two-factor on' : 'Password only'}${rolesText(a) ? ' · ' + h(rolesText(a)) : ''}</p>
          ${P().me && P().me.name ? `<p class="small">On this phone your changes are recorded as <b>${h(P().me.name)}</b>.</p>` : ''}
          ${G.syncOn() && ['owner', 'admin'].includes(G.role()) ? '<a class="btn alt block" href="#/team">Team</a>' : ''}
          ${a.memberships && !a.memberships.length ? '<p class="small red-t">This account is not in a team yet. Ask the owner for an invite, then use Join a team.</p>' : ''}
          ${a.expired ? `<p class="small red-t">${a.expiredWhy === 'trust' ? 'Signed in 90 days ago on this phone: sign in again, with your code, to keep syncing. The books stay on this phone.' : 'The server ended this sign-in. The books stay on this phone; sign in again to sync.'}</p>
            <form id="acSignIn"><input type="hidden" name="email" value="${h(a.email)}">${G.fld('Password', 'password', '', 'password', 'required autocomplete="current-password"')}<button class="btn block">Sign in again</button></form>` : ''}
          <p class="small muted">Server: ${host}${a.checkedAt ? ' · checked ' + h(new Date(a.checkedAt).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' })) : ''}</p>
          ${G.WEB ? webTrustLine() : `<p class="small muted">This phone stays signed in with no signal${a.trustedUntil ? `, until ${h(G.fmtDateY(G.iso(new Date(a.trustedUntil))))} (90 days from the sign-in with your code); then sign in again` : ''}.</p>`}
          <button class="btn alt block" data-act="acSignOut">Sign out</button>
          <p class="small muted">Signing out removes the business’s books from this phone (they stay on the server and come back at the next sign-in).</p></div>${syncCard(a)}`;
    },
    after(root) {
      const on = (id, fn) => { const f = root.querySelector('#' + id); if (f) f.onsubmit = async e => { e.preventDefault(); if (busy) return; busy = true; try { await fn(new FormData(f)); } finally { busy = false; } }; };
      on('acServer', fd => {
        const url = String(fd.get('url') || '').trim().replace(/\/+$/, ''), key = String(fd.get('key') || '').trim();
        if (!/^https:\/\/[a-z0-9.-]+$/i.test(url)) { G.warn('Use the full https:// address of your server, nothing after it.'); return; }
        if (/^sb_secret_/i.test(key) || /service_role/.test(atobSafe(key))) { G.warn('That is the secret key. Use the publishable key — the secret one must never be on a phone.'); return; }
        P().server = { url, key }; G.save(); G.render();
      });
      on('acSignIn', async fd => {
        const r = await cli().signIn(fd.get('email'), fd.get('password'));
        if (!r.ok) { G.warn(r.error); return; }
        await afterPassword(r.session);
      });
      on('acCode', async fd => {
        const a = P().auth, v = await cli().checkCode(a, a.factorId, fd.get('code'));
        if (!v.ok) { G.warn(v.error); return; }
        await finish(v.session);
      });
      on('acEnroll', async fd => {
        const a = P().auth, v = await cli().checkCode(a, enrolling.id, fd.get('code'));
        if (!v.ok) { G.warn(v.error); return; }
        enrolling = null; await finish(v.session);
      });
    }
  };
  // The sign-in page (login-first): the same forms as Account & sync, before anything else opens.
  V.signin = {
    title: 'Garuda CRM', tab: '',
    render() { return `<div class="signin-head"><img src="icons/icon-192.png" alt=""><h2>Garuda CRM</h2><p class="small muted">Sign in to open your business’s books.</p></div>${V.account.render()}`; },
    after(root) { V.account.after(root); }
  };
  const atobSafe = k => { try { return atob(String(k).split('.')[1] || ''); } catch (e) { return ''; } };
  // After the password: memberships say whether two-factor is needed; then the code, or setting it up.
  async function afterPassword(s) {
    const c = cli(), m = await c.memberships(s);
    s.memberships = m.ok && Array.isArray(m.data) ? m.data : null;
    if (s.aal !== 'aal2' && needs2fa(s)) {
      const fs = await c.factors(s) || [], ok = fs.find(f => f.status === 'verified');
      s.pending = ok ? 'code' : 'enroll'; s.factorId = ok ? ok.id : '';
      P().auth = s; G.save(); G.render(); return;
    }
    await finish(s);
  }
  G.afterPassword = afterPassword;
  async function finish(s) {
    delete s.pending; delete s.factorId;
    s.trustedUntil = Date.now() + G.TRUST_MS;   // trust this device (owner, 7 Dec): this sign-in lasts 90 days
    const m = await cli().memberships(s); if (m.ok && Array.isArray(m.data)) s.memberships = m.data;
    // Build 8: another person signing in on this phone. Changes still waiting to be sent are the person before's: they are
    // sent first (under their name), so this sign-in waits. With nothing waiting the phone takes the server's copy again
    // for the new person at the next sync.
    const me = P().me, other = me && me.user && s.userId && me.user !== s.userId;
    if (other) {
      const waiting = G.syncWaiting ? G.syncWaiting() : 0;
      if (waiting) { cli().signOut(s).catch(() => {}); P().auth = { email: s.email };
        G.save(); G.render(); G.warn(`This phone has ${waiting} change${waiting > 1 ? 's' : ''} by ${me.name || 'the person signed in before'} not sent yet. They sign in once with signal to send ${waiting > 1 ? 'them' : 'it'}, then you can sign in.`); return; }
      if (P().sync && P().sync.on) P().sync.redownload = 'person';
    }
    const sy = P().sync, mine = (s.memberships || []).find(x => sy && x.business_id === sy.business) || (s.memberships || []).find(x => !x.needs_two_factor || s.aal === 'aal2');
    if (mine && G.setMe) G.setMe(mine, s);
    s.checkedAt = Date.now(); P().auth = s; G.save();
    G.deviceSeen(s);   // the new-device email: the server is told which device this sign-in finished on (best effort)
    // Login-first: the sign-in brings the business's books down by itself and opens them (the web version starts its own).
    if (!G.WEB && mine && !G.syncOn()) {
      location.hash = '#/'; G.render();
      const r = await G.syncStart().catch(e => ({ ok: false, error: String(e && e.message || e) }));
      if (r && !r.ok && r.why === 'nomember') G.warn(r.error);   // anything else shows in the sync line (Account & sync)
      G.render(); return;
    }
    G.render();
  }
  G.act('acEnrollStart', async () => {
    if (busy) return; busy = true;
    try {
      const a = P().auth, c = cli();
      for (const f of (await c.factors(a) || []).filter(x => x.status !== 'verified')) await c.unenroll(a, f.id);   // an unfinished set-up
      const r = await c.enroll(a);
      if (!r.ok) { G.warn(r.error); return; }
      enrolling = { id: r.data.id, qr: r.data.totp.qr_code, secret: r.data.totp.secret, uri: r.data.totp.uri }; G.render();
    } finally { busy = false; }
  });
  // A real wait (the network): the button says "Syncing…" and takes no second tap; then a colour change, or what went wrong
  // under it, in words (the button feedback standard, 7 Dec).
  G.act('syncNow', async (d, el) => { if (G.fbBusyNow('syncNow:')) return; const end = G.fbBusy('syncNow:', 'Syncing…');
    const r = await G.syncNow(); G.render(); end(r.ok ? 'ok' : 'fail', r.ok ? '' : 'Sync failed', { why: r.error }); });
  G.act('syncStart', async (d, el) => { if (G.fbBusyNow('syncStart:')) return; const end = G.fbBusy('syncStart:', 'Trying…');
    const r = await G.syncStart(); G.render(); end(r.ok ? 'ok' : 'fail', r.ok ? '' : 'Could not start sync', { why: r.error }); });
  G.act('firstUpload', async () => {
    if (G.uploadBusy) return;
    const fu = P().firstUpload, again = fu && !fu.done && fu.uploadedAt;
    if (!again && !(await G.confirm('Upload this phone’s books as the business’s starting books? An encrypted backup is saved first. Keep the app open and keep signal until it says done.', 'Upload', false))) return;
    if (!P().backupPass) { G.warn('First set a backup password: the upload starts with an encrypted backup.'); if (!(G.askBackupPass && await G.askBackupPass())) { G.render(); return; } }
    const r = await G.firstUpload();
    if (r.ok) G.toast(`First upload done: ${r.records} records and ${r.figures} figures match on both sides. Sync is on. Backup: ${r.where}.`);
    else G.warn(r.error);
    G.render();
  });
  G.act('acCancel', () => { enrolling = null; const a = P().auth; P().auth = a ? { email: a.email } : null; G.save(); G.render(); });
  // Changing the server is in the locked space on the phone (an address put there by someone else would take the next
  // sign-in). The web's own sign-in page keeps it open: no sign-in, nothing of the business in that browser yet.
  G.act('acForget', async () => { if (!G.WEB && !(await G.unlockSpace('Changing the server'))) return;
    if (!(await G.confirm('Disconnect this phone from the server?', 'Disconnect', false))) return; P().server = null; P().auth = null; G.save(); G.render(); });
  // Signing out (login-first): what waits to be sent goes first; while anything is still waiting the phone stays signed in
  // (with no signal it would be lost). Then the business's books and photos leave this phone and the sign-in page shows.
  G.act('acSignOut', async () => {
    if (!(await G.confirm('Sign out on this phone? The business’s books are removed from this phone; they stay on the server and come back when you sign in.', 'Sign out', false))) return;
    const a = P().auth;
    if (G.syncOn()) { await G.syncNow().catch(() => {}); if (G.photoSyncNow) await G.photoSyncNow().catch(() => {}); }
    const waiting = G.syncOn() ? G.syncWaiting() : 0, photos = G.syncOn() && G.photosWaiting ? await G.photosWaiting() : 0;
    if (waiting || photos) {
      G.warn(`Not signed out: ${[waiting ? `${waiting} change${waiting > 1 ? 's' : ''}` : '', photos ? `${photos} photo${photos > 1 ? 's' : ''}` : ''].filter(Boolean).join(' and ')} made on this phone ${waiting + photos > 1 ? 'are' : 'is'} not on the server yet. Sign out once ${waiting + photos > 1 ? 'they are' : 'it is'} sent (it needs signal${a && a.expired ? ', and Sign in again first' : ''}).`);
      G.render(); return;
    }
    if (a && a.access) await cli().signOut(a).catch(() => {});   // best effort; with no signal the phone signs out anyway
    await G.signOutHere();
  });
  // The new-device email (security package; the owner's approval of 8 Dec): once a sign-in finishes, the server's notice
  // function is told which device it was; a device new to a business owner's account sends the owner an email (kind,
  // roughly where, when — server/functions/new-device). The phone keeps its id for good (not in backups, not cleared at
  // sign-out); the web has the browser's own (web/boot.js: a trusted browser keeps one; any other session has its own).
  // Best effort: no signal, or a server without the function, changes nothing here.
  const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  G.deviceId = () => { if (G.WEB && G.webDeviceId) return G.webDeviceId(); const p = P(); if (!p.deviceId) { p.deviceId = newId(); G.save(); } return p.deviceId; };
  G.deviceSeen = s => { try { if (P().server && s && s.access) cli().deviceSeen(s, { device: G.deviceId(), app: G.WEB ? 'web' : 'phone' }).catch(() => {}); } catch (e) { /* best effort */ } };
  // Trust this device (security package, owner 7 Dec): a sign-in with the code lasts 90 days on a phone, then the phone signs
  // in again with the code (the books stay on it). A phone signed in before this counts its 90 days from now. On the web the
  // browser's own trust (web/boot.js) decides; an untrusted tab's sign-in ends with the tab anyway.
  G.TRUST_MS = 90 * 864e5;
  G.trustCheck = () => {
    const a = P().auth; if (G.WEB || !a || !a.access || a.pending) return;
    if (!a.trustedUntil) { a.trustedUntil = Date.now() + G.TRUST_MS; G.save(); }
    else if (Date.now() > a.trustedUntil && !a.expired) { a.expired = true; a.expiredWhy = 'trust'; G.save(); }
  };
  // A fresh code (security package, owner 7 Dec; server 021): with sync on, the owner's team changes and Remove for good
  // need the code from the authenticator app typed in the last 5 minutes — the server checks it, so a sign-in taken from a
  // device can do none of them. The app asks for the code first when its copy says the last one is over 4 minutes old (the
  // server's time, this phone's clock set against it), and again whenever the server says so. The code is checked on this
  // same sign-in (nothing else about it changes: its 90 days, the business, the role).
  const FRESH_MS = 4 * 60000;
  G.codeFresh = () => { const a = P().auth; return !!(a && +a.codeAt > 0 && Date.now() - (+a.lag || 0) - a.codeAt < FRESH_MS); };
  G.freshCode = async (what, again, note) => {
    if (!again && G.codeFresh()) return true;
    if (G.refreshSignIn) await G.refreshSignIn();
    const a = P().auth; if (!a || !a.access || a.pending || a.expired) { G.warn('Sign in again first (More → Account & sync).'); return false; }
    const fs = await cli().factors(a), f = fs && fs.find(x => x.status === 'verified');
    if (!fs) { G.warn(`${what} needs the code from your authenticator app, and the server checks it: no connection to the server now. Try again with signal.`); return false; }
    if (!f) { G.warn(`${what} needs the code from your authenticator app, and this account has none set up.`); return false; }
    return new Promise(res => {
      let ok = false;
      G.openSheet(`<h2>Your code, please</h2><p class="small">${h(what)} needs the 6-digit code from your authenticator app (${h(a.email || 'this account')}), typed now.${note ? ' ' + h(note) : ''}</p>
        <form id="freshCode" data-noask>${G.fld('Code', 'code', '', 'text', 'required inputmode="numeric" autocomplete="one-time-code" maxlength="8"')}${G.formEnd('Confirm')}</form>`, async fd => {
        const cur = P().auth, v = await cli().checkCode(cur, f.id, fd.get('code'));
        if (!v.ok) { G.warn(v.error); return false; }
        P().auth = Object.assign(v.session, { memberships: cur.memberships, checkedAt: cur.checkedAt }, cur.trustedUntil ? { trustedUntil: cur.trustedUntil } : {});
        G.save(); if (G.WEB) await G.flush();
        ok = true;
      });
      G.sheetGone(() => res(ok));
      const i = G.$('#freshCode [name=code]'); if (i) try { i.focus(); } catch (e) { /* fine */ }
    });
  };
  // Remove for good (customers, Deleted items, leads; an Undo that takes a payment back): with sync on, the code first.
  G.forGoodCode = what => G.syncOn() ? G.freshCode(what) : Promise.resolve(true);
  // …and sent straight away, while the code is fresh (the server refuses it otherwise, and its copy comes back).
  G.forGoodSend = () => { if (G.syncOn()) G.syncNow().catch(() => {}); };
  const webTrustLine = () => { const u = G.webTrusted ? G.webTrusted() : 0;
    return u ? `<p class="small">🔒 This browser is trusted until ${h(G.fmtDateY(G.iso(new Date(u))))}: it stays signed in, no code. Only the sign-in is kept here, never the books.</p><button class="btn alt block" data-act="webTrustStop">Stop trusting this browser</button>`
      : '<p class="small muted">This browser is not trusted: closing it signs you out. To trust it, sign out and sign in again with “Trust this browser” ticked.</p>'; };
  G.act('webTrustStop', () => { if (G.webTrustStop) G.webTrustStop(); G.render(); });
  G.signOutHere = async () => {
    await G.replaceAll({ version: 3, settings: {} });
    const a = P().auth; P().auth = a ? { email: a.email } : null;
    P().sync = null; P().me = null; P().team = null; P().held = null; P().photoSync = null; P().firstUpload = null;
    G.save(); await G.flush(); await G.photosErase().catch(() => {}); await G.photoDel('logo').catch(() => {});
    location.hash = '#/'; G.render();
  };
  // Keep the sign-in fresh when there is signal: on start and when the app comes back. Never blocks the app.
  // Web (one sign-in per browser, 7 Dec): the tabs share one sign-in, so one tab at a time refreshes it — the browser's lock;
  // inside it, a moment for the newest session another tab just told about, then refresh only if it still needs it.
  G.refreshSignIn = async () => (G.WEB && navigator.locks && navigator.locks.request)
    ? navigator.locks.request('garudaWeb.refresh', async () => { await new Promise(r => setTimeout(r, 80)); return refreshNow(); })
    : refreshNow();
  const refreshNow = async () => {
    G.trustCheck();
    const a = P().auth; if (!P().server || !a || !a.refresh || a.pending || a.expired) return;
    if (a.expiresAt - Date.now() > 5 * 60000) return;
    const r = await cli().refresh(a);
    if (r.ok) { P().auth = Object.assign(r.session, { memberships: a.memberships, checkedAt: Date.now() }, a.trustedUntil ? { trustedUntil: a.trustedUntil } : {}); G.save(); if (G.WEB) await G.flush(); }   // (web: the other tabs hear of it before the lock is let go)   // the new token says the sign-in level
    else if (r.status === 400 || r.status === 401) { a.expired = true; G.save(); }   // revoked or too old; no signal (0) changes nothing
  };
})(window.G);

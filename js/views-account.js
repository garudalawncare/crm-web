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
          ${a.expired ? `<p class="small red-t">The server ended this sign-in. The books stay on this phone; sign in again to sync.</p>
            <form id="acSignIn"><input type="hidden" name="email" value="${h(a.email)}">${G.fld('Password', 'password', '', 'password', 'required autocomplete="current-password"')}<button class="btn block">Sign in again</button></form>` : ''}
          <p class="small muted">Server: ${host}${a.checkedAt ? ' · checked ' + h(new Date(a.checkedAt).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' })) : ''}</p>
          <p class="small muted">This phone stays signed in with no signal.</p>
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
  G.act('syncNow', async () => { const r = await G.syncNow(); if (!r.ok) G.warn(r.error); G.render(); });
  G.act('syncStart', async () => { const r = await G.syncStart(); if (!r.ok) G.warn(r.error); G.render(); });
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
  G.act('acForget', async () => { if (!(await G.confirm('Disconnect this phone from the server?', 'Disconnect', false))) return; P().server = null; P().auth = null; G.save(); G.render(); });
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
  G.signOutHere = async () => {
    await G.replaceAll({ version: 3, settings: {} });
    const a = P().auth; P().auth = a ? { email: a.email } : null;
    P().sync = null; P().me = null; P().team = null; P().held = null; P().photoSync = null; P().firstUpload = null;
    G.save(); await G.flush(); await G.photosErase().catch(() => {}); await G.photoDel('logo').catch(() => {});
    location.hash = '#/'; G.render();
  };
  // Keep the sign-in fresh when there is signal: on start and when the app comes back. Never blocks the app.
  G.refreshSignIn = async () => {
    const a = P().auth; if (!P().server || !a || !a.refresh || a.pending) return;
    if (a.expiresAt - Date.now() > 5 * 60000) return;
    const r = await cli().refresh(a);
    if (r.ok) { P().auth = Object.assign(r.session, { memberships: a.memberships, checkedAt: Date.now() }); G.save(); }   // the new token says the sign-in level
    else if (r.status === 400 || r.status === 401) { a.expired = true; G.save(); }   // revoked or too old; no signal (0) changes nothing
  };
})(window.G);

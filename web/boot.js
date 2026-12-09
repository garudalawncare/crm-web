/* Garuda CRM, web version — loaded first by the web entry page, before any of the app's own files.
   - Web mode: G.WEB tells the shared code it runs as the web version (the app on a phone never loads this file).
   - Nothing about the business is kept on the computer: the books stay in memory (core.js), the session lives in this
     browser tab's session storage (it ends with the browser), and only the server's address and publishable key — typed
     once in this browser, not secret — are kept in local storage. Phone-only settings live in memory for the visit.
   - One sign-in per browser (the security package, owner 7 Dec): a new tab of this browser gets the sign-in from a tab
     already open, over the browser's own tab-to-tab channel — nothing is written to disk for it; a refreshed sign-in and a
     sign-out reach every open tab; closing the last tab still signs out.
   - Trust this browser (owner's decision, 7 Dec — the one deliberate exception to decision 3, made with it in view): ticked
     at sign-in, this browser keeps the sign-in (with the code already given) in local storage for up to 90 days, so a new
     window or a reopened browser needs no sign-in and no code. Only the sign-in: the books still stay in memory. Sign-out or
     "Stop trusting" removes it; after 90 days it goes and the next visit signs in with the code. The devices screen's
     remove (team stage) is the cover for a lost computer.
   - Opened inside another page's frame, it does not start (the free hosting cannot send a header that forbids framing). */
(function () {
  'use strict';
  const G = window.G = window.G || {};
  G.WEB = true;
  document.documentElement.classList.add('web');
  const SERVER = 'garudaWeb.server', AUTH = 'garudaWeb.auth';
  const read = (st, k) => { try { return JSON.parse(st.getItem(k) || 'null'); } catch (e) { return null; } };
  const write = (st, k, v) => { try { if (v == null) st.removeItem(k); else st.setItem(k, JSON.stringify(v)); } catch (e) { /* storage refused: memory only */ } };
  let held = null;   // the device record for this visit (everything that is not the server address or the session)
  let forgotten = false;   // signed out: the session is never written again by this page (it saves once more as it unloads)
  let cur = null, shared = '';   // the session this tab holds; the access token last told to the other tabs
  // ---------- trust this browser (90 days) ----------
  const TRUST = 'garudaWeb.trusted', WANT = 'garudaWeb.wantTrust', TRUST_MS = 90 * 864e5;
  const trusted = () => { const t = read(localStorage, TRUST); if (t && !(+t.until > Date.now() && t.auth && t.auth.access)) { write(localStorage, TRUST, null); return null; } return t; };
  G.webTrusted = () => { const t = trusted(); return t ? +t.until : 0; };
  G.webTrustStop = () => write(localStorage, TRUST, null);
  // ---------- this browser's device id (the new-device email; the owner's approval of 8 Dec) ----------
  // A trusted browser keeps one id for its 90 days, so its sign-ins are one known device; any other browser session has its
  // own, so each sign-in there is a new device (the owner should trust his own browser, or the emails become noise).
  const DEVICE = 'garudaWeb.device';
  const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  G.webDeviceId = () => {
    if (!trusted()) write(localStorage, DEVICE, null);
    let id = read(localStorage, DEVICE) || read(sessionStorage, DEVICE);
    if (!id) { id = newId(); write(sessionStorage, DEVICE, id); }
    return id;
  };
  const keepTrust = a => {   // the trusted copy follows this browser's sign-in (refreshes); another person's never inherits it
    const t = trusted(), want = !!read(sessionStorage, WANT);
    if (!a) { if (t) write(localStorage, TRUST, null); return; }
    if (t && (!t.auth.userId || t.auth.userId === a.userId)) { write(localStorage, TRUST, { auth: a, until: t.until }); return; }
    if (t) write(localStorage, TRUST, null);
    if (want && a.access && !a.pending && a.aal === 'aal2' && Array.isArray(a.memberships)) { write(localStorage, TRUST, { auth: a, until: Date.now() + TRUST_MS });
      const id = read(sessionStorage, DEVICE) || newId(); write(sessionStorage, DEVICE, id); write(localStorage, DEVICE, id);   // this browser's id, kept with the trust
      write(sessionStorage, WANT, null); }
  };
  // ---------- one sign-in per browser: the tabs' own channel ----------
  const ch = typeof BroadcastChannel === 'function' ? new BroadcastChannel('garudaWeb.session') : null;
  const whole = a => !!(a && a.access && !a.pending && !a.expired && Array.isArray(a.memberships));
  let onAuth = null, onOut = null, early = null;
  const tell = a => { if (ch && whole(a) && a.access !== shared) { shared = a.access; try { ch.postMessage({ type: 'auth', auth: a }); } catch (e) { /* nothing to tell */ } } };
  const take = a => {   // a session from another tab of this browser: the same person, and newer than the one held here
    if (forgotten || !whole(a) || !a.userId) return;
    if (cur && cur.userId && cur.userId !== a.userId) return;   // another person's sign-in never mixes with this tab's books
    if (cur && (cur.access === a.access || +cur.expiresAt > +a.expiresAt)) return;
    cur = a; shared = a.access; write(sessionStorage, AUTH, a);
    if (onAuth) onAuth(a); else early = a;
  };
  G.webAsking = false;   // a new tab, waiting a moment for a tab already open to hand over its sign-in
  let askDone = null;
  const asked = () => { if (!G.webAsking) return; G.webAsking = false; if (askDone) askDone(); };
  if (ch) ch.onmessage = e => { const m = e.data || {};
    if (m.type === 'ask' && whole(cur)) { try { ch.postMessage({ type: 'auth', auth: cur }); } catch (x) { /* fine */ } }
    else if (m.type === 'auth') { take(m.auth); if (whole(m.auth)) asked(); }
    else if (m.type === 'signout' && cur && m.userId && cur.userId === m.userId) { cur = null; forgotten = true; write(localStorage, TRUST, null); if (onOut) onOut(); }   // from now on this tab hands out nothing
  };
  G.webOnAuth = fn => { onAuth = fn; if (early) { const a = early; early = null; fn(a); } };   // web.js: put it in the open page
  G.webOnSignOut = fn => { onOut = fn; };
  G.webOnAskDone = fn => { askDone = fn; };
  G.webDevice = {
    get() { const d = Object.assign({}, held || {}), s = read(localStorage, SERVER), a = read(sessionStorage, AUTH) || (trusted() || {}).auth || null; if (s) d.server = s; else delete d.server; if (a) d.auth = a; else delete d.auth; cur = a || null; return held || s || a ? d : undefined; },
    put(d) { held = Object.assign({}, d); delete held.server; delete held.auth; write(localStorage, SERVER, d && d.server ? { url: d.server.url, key: d.server.key } : null);
      const a = !forgotten && d && d.auth ? d.auth : null; write(sessionStorage, AUTH, a); cur = a; tell(a);
      if (!forgotten && a && a.access) keepTrust(a); }
  };
  // sign-out: the session goes (the server address stays), and every other open tab of this browser signs out too
  G.webForget = (quiet) => { const u = cur && cur.userId; forgotten = true; write(sessionStorage, AUTH, null); write(localStorage, TRUST, null); held = null; cur = null;
    if (ch && u && !quiet) { try { ch.postMessage({ type: 'signout', userId: u }); } catch (e) { /* fine */ } } };
  // A new tab with no sign-in of its own asks the open ones (an answer comes in a few milliseconds; none within a moment: sign in)
  if (ch && !read(sessionStorage, AUTH) && !trusted() && read(localStorage, SERVER)) { G.webAsking = true; try { ch.postMessage({ type: 'ask' }); } catch (e) { /* fine */ } setTimeout(asked, 600); }
  let framed = true; try { framed = window.top !== window.self; } catch (e) { framed = true; }
  if (framed) {
    G.webStop = true;
    document.documentElement.classList.add('web-framed');   // the stylesheet hides everything but the notice
    document.addEventListener('DOMContentLoaded', () => {
      const n = document.createElement('div'); n.className = 'web-refused';
      n.innerHTML = '<h1>Garuda CRM</h1><p>This page cannot be opened inside another page. Open it in its own browser tab.</p>';
      document.body.prepend(n);
    });
  }
})();

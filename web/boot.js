/* Garuda CRM, web version — loaded first by the web entry page, before any of the app's own files.
   - Web mode: G.WEB tells the shared code it runs as the web version (the app on a phone never loads this file).
   - Nothing about the business is kept on the computer: the books stay in memory (core.js), the session lives in this
     browser tab's session storage (it ends with the browser), and only the server's address and publishable key — typed
     once in this browser, not secret — are kept in local storage. Phone-only settings live in memory for the visit.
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
  G.webDevice = {
    get() { const d = Object.assign({}, held || {}), s = read(localStorage, SERVER), a = read(sessionStorage, AUTH); if (s) d.server = s; else delete d.server; if (a) d.auth = a; else delete d.auth; return held || s || a ? d : undefined; },
    put(d) { held = Object.assign({}, d); delete held.server; delete held.auth; write(localStorage, SERVER, d && d.server ? { url: d.server.url, key: d.server.key } : null); write(sessionStorage, AUTH, !forgotten && d && d.auth ? d.auth : null); }
  };
  G.webForget = () => { forgotten = true; write(sessionStorage, AUTH, null); held = null; };   // sign-out: the session goes; the server address stays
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

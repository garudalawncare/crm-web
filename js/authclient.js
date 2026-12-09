/* Sign-in client (sync step 2, build 2, 25 Nov 2026). Talks to the server's sign-in service over plain HTTPS:
   email + password, two-factor (an authenticator app, TOTP) enroll / challenge / verify, refresh, sign out, and
   the server function my_memberships(). No library: one small file, also loaded by the node tests.
   The server address and its publishable key are this phone's settings (entered once in More → Account & sync);
   nothing about any one business is written in the code. The session (tokens) is kept on the phone only. */
(function (root) {
  'use strict';
  const TIMEOUT = 15000;
  const b64url = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return typeof atob === 'function' ? atob(s) : Buffer.from(s, 'base64').toString('binary'); };
  const claims = token => { try { return JSON.parse(decodeURIComponent(escape(b64url(String(token).split('.')[1])))); } catch (e) { return {}; } };
  // A message the owner can act on, from whatever the service answered.
  const say = (status, j) => {
    const raw = (j && (j.msg || j.error_description || j.message || j.error)) || '';
    if (status === 0) return 'No connection to the server. Check the signal and try again.';
    if (/invalid login credentials/i.test(raw)) return 'Wrong email or password.';
    // 021: the owner's team changes and Remove for good need a code typed in the last 5 minutes
    if (/fresh code needed/i.test(raw)) return 'This needs the code from your authenticator app, typed in the last 5 minutes.';
    if (/email not confirmed/i.test(raw)) return 'This email is not confirmed yet.';
    // The address changed between asking for a code check and sending the code (Wi-Fi ↔ mobile data).
    if (/ip address(es)? mismatch/i.test(raw)) return 'Your connection changed while the code was checked. Type the newest code again.';
    if (/invalid (totp|code)|code.*(invalid|expired)|expired/i.test(raw)) return 'That code did not work. Type the newest 6-digit code from your authenticator app.';
    if (/signups? not allowed|not allowed for this instance/i.test(raw)) return 'This account does not exist. Ask the business owner for an invite.';
    if (/invite code/i.test(raw)) return 'That invite code is not valid (used, expired or mistyped). Ask the owner for a new one.';
    if (/already (been )?registered|already exists/i.test(raw)) return 'This email already has an account.';
    if (/password.*(at least|should be|weak|short)/i.test(raw)) return 'Choose a longer password (at least 8 characters, not a common one).';
    if (status === 401 || status === 403) return raw || 'Not allowed.';
    if (status === 404) return 'The server address is not right.';
    return raw || ('The server answered ' + status + '.');
  };
  const enc = x => encodeURIComponent(x), encName = n => String(n).split('/').map(enc).join('/');
  function client(server, opt = {}) {
    const f = opt.fetch || (typeof fetch === 'function' ? fetch.bind(root) : null);
    const url = String((server && server.url) || '').replace(/\/+$/, ''), key = String((server && server.key) || '').trim();
    async function call(path, { method = 'POST', body, token } = {}) {
      if (!url || !key) return { ok: false, status: 0, error: 'Enter the server address and key first.' };
      const ctl = typeof AbortController === 'function' ? new AbortController() : null; const t = ctl && setTimeout(() => ctl.abort(), TIMEOUT);
      try {
        const r = await f(url + path, { method, signal: ctl && ctl.signal, headers: Object.assign({ apikey: key, 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}), body: body == null ? undefined : JSON.stringify(body) });
        const text = await r.text(); let j = null; try { j = text ? JSON.parse(text) : null; } catch (e) { j = { message: text.slice(0, 200) }; }
        return r.ok ? { ok: true, status: r.status, data: j } : { ok: false, status: r.status, error: say(r.status, j), raw: j };
      } catch (e) { return { ok: false, status: 0, error: say(0) }; } finally { if (t) clearTimeout(t); }
    }
    // A session as the phone keeps it: tokens, when the access token ends, who, and the sign-in level. Also (security
    // package, 021) when the code from the authenticator app was last given on this sign-in (codeAt, the server's time, from
    // the token's amr claim) and how far this phone's clock is ahead of the server's (lag, from the token's issue time).
    const codeTime = c => Math.max(0, ...(Array.isArray(c.amr) ? c.amr : []).filter(e => e && /^(mfa\/)?totp$/.test(e.method) && +e.timestamp > 0).map(e => +e.timestamp * 1000));
    const session = d => { const c = claims(d.access_token); return { codeAt: codeTime(c), lag: +c.iat > 0 ? Date.now() - c.iat * 1000 : 0, access: d.access_token, refresh: d.refresh_token, expiresAt: (d.expires_at ? d.expires_at * 1000 : Date.now() + (+d.expires_in || 3600) * 1000), userId: (d.user && d.user.id) || c.sub || '', email: (d.user && d.user.email) || c.email || '', aal: c.aal || 'aal1', factors: (d.user && d.user.factors) || null }; };
    return {
      claims, session,
      // Joining with an invite (step 3 build 8): the account is made only with an open code (the server's sign-up hook);
      // the person chooses their own password on their own phone.
      signUp: async (email, password, invite) => { const r = await call('/auth/v1/signup', { body: { email: String(email || '').trim(), password: String(password || ''), data: { invite: String(invite || '') } } });
        if (!r.ok) return r; if (!r.data || !r.data.access_token) return { ok: false, status: r.status, error: 'The account was made but not signed in. Sign in with the same email and password.' };
        return Object.assign(r, { session: session(r.data) }); },
      signIn: async (email, password) => { const r = await call('/auth/v1/token?grant_type=password', { body: { email: String(email || '').trim(), password: String(password || '') } }); return r.ok ? Object.assign(r, { session: session(r.data) }) : r; },
      refresh: async s => { const r = await call('/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: s.refresh } }); return r.ok ? Object.assign(r, { session: session(r.data) }) : r; },
      user: s => call('/auth/v1/user', { method: 'GET', token: s.access }),
      // Two-factor: a verified authenticator → challenge + verify; none yet → enroll (an unfinished one is removed first).
      factors: async s => { const r = await call('/auth/v1/user', { method: 'GET', token: s.access }); return r.ok ? ((r.data && r.data.factors) || []).filter(x => x.factor_type === 'totp') : null; },
      unenroll: (s, id) => call('/auth/v1/factors/' + encodeURIComponent(id), { method: 'DELETE', token: s.access }),
      // The server may give the QR code as SVG text or as a data: link; the app always gets a link an image can show.
      enroll: async (s, name) => { const r = await call('/auth/v1/factors', { body: { factor_type: 'totp', friendly_name: name || 'Authenticator ' + new Date().toISOString().slice(0, 16) }, token: s.access });
        if (r.ok && r.data && r.data.totp) { const q = String(r.data.totp.qr_code || '').trim(); r.data.totp.qr_code = !q || /^data:/i.test(q) ? q : 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(q); }
        return r; },
      challenge: (s, id) => call('/auth/v1/factors/' + encodeURIComponent(id) + '/challenge', { body: {}, token: s.access }),
      verify: async (s, id, challengeId, code) => { const r = await call('/auth/v1/factors/' + encodeURIComponent(id) + '/verify', { body: { challenge_id: challengeId, code: String(code || '').replace(/\s/g, '') }, token: s.access }); return r.ok ? Object.assign(r, { session: Object.assign(session(r.data), { email: s.email, userId: s.userId }) }) : r; },
      // One code check: a fresh challenge, then the code. If the server refuses only because the phone's address
      // changed between the two (moving between Wi-Fi and mobile data), once more with a new challenge.
      checkCode: async function (s, id, code) {
        let v = null, retried = false;
        for (let i = 0; i < 2; i++) {
          const ch = await call('/auth/v1/factors/' + encodeURIComponent(id) + '/challenge', { body: {}, token: s.access });
          if (!ch.ok) return Object.assign(ch, { retried });
          v = await this.verify(s, id, ch.data.id, code);
          const raw = v.raw && (v.raw.msg || v.raw.error_description || v.raw.message || v.raw.code) || '';
          if (v.ok || !/ip address(es)? mismatch|ip_address_mismatch/i.test(String(raw))) return Object.assign(v, { retried });
          retried = true;
        }
        return Object.assign(v, { retried });   // (Cosmo's note: the flag now reaches the caller)
      },
      // A server function (sync build 3: push, pull, issue_number), as the signed-in person.
      rpc: (s, fn, body) => call('/rest/v1/rpc/' + encodeURIComponent(fn), { body: body || {}, token: s.access }),
      memberships: s => call('/rest/v1/rpc/my_memberships', { body: {}, token: s.access }),
      signOut: s => call('/auth/v1/logout', { body: {}, token: s.access }),
      // The new-device email (security package): the server's notice function, told which device a sign-in finished on.
      deviceSeen: (s, body) => call('/functions/v1/new-device', { body, token: s.access }),
      // Photos (sync build 5): files in the server's private bucket, named '<business id>/<photo id>', reached only as
      // the signed-in person (the server's rules decide). A file is added once and never replaced (x-upsert false):
      // "already there" counts as done. Missing (not uploaded yet) is told apart from no signal.
      putFile: (s, bucket, name, blob) => file('POST', '/storage/v1/object/' + enc(bucket) + '/' + encName(name), s, blob, { 'Content-Type': (blob && blob.type) || 'image/jpeg', 'x-upsert': 'false' }),
      // A unique value on every download (build 8, live round of build 7): the storage service's cache must never answer
      // in place of the bucket's rules (a removed person, a deleted photo) — every view is checked again.
      getFile: (s, bucket, name) => file('GET', '/storage/v1/object/authenticated/' + enc(bucket) + '/' + encName(name) + '?v=' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), s),
      delFiles: (s, bucket, names) => call('/storage/v1/object/' + enc(bucket), { method: 'DELETE', body: { prefixes: names }, token: s.access })
    };
    // A file call: the body is the photo itself (not JSON); a download answers with the photo.
    async function file(method, path, s, blob, headers) {
      if (!url || !key) return { ok: false, status: 0, error: 'Enter the server address and key first.' };
      const ctl = typeof AbortController === 'function' ? new AbortController() : null; const t = ctl && setTimeout(() => ctl.abort(), 60000);
      try {
        const r = await f(url + path, { method, signal: ctl && ctl.signal, headers: Object.assign({ apikey: key, Authorization: 'Bearer ' + s.access }, headers || {}), body: blob || undefined });
        if (r.ok) return method === 'GET' ? { ok: true, status: r.status, blob: await r.blob() } : { ok: true, status: r.status };
        const text = await r.text(); let j = null; try { j = text ? JSON.parse(text) : null; } catch (e) { j = { message: text.slice(0, 200) }; }
        const code = String((j && (j.statusCode || j.status)) || r.status), what = String((j && (j.error || j.message)) || '');
        if (method === 'POST' && (code === '409' || /duplicate|already exists/i.test(what))) return { ok: true, status: 409, existed: true };
        if (method === 'GET' && (code === '404' || /not.?found/i.test(what))) return { ok: false, status: 404, missing: true, error: 'Not on the server yet.' };
        return { ok: false, status: r.status, error: say(r.status, j), raw: j };
      } catch (e) { return { ok: false, status: 0, error: say(0) }; } finally { if (t) clearTimeout(t); }
    }
  }
  const api = { client, claims };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.GAuth = api;
})(typeof window !== 'undefined' ? window : globalThis);

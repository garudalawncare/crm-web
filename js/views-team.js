/* The team (sync step 3, build 8, 26 Nov 2026): the Team screen, joining a team with an invite, and the owner's list of
   the team's deletes. Everything a role may do is decided by the server (migrations 007–011); these screens only show
   what that role can use. The owner invites each person with a one-time code (shown once, 48 hours) that they enter on
   their own phone with their own email and a password they choose; removing someone takes effect on their next request.
   Nothing about one business is written here: names, roles and the server's address come from the server and the phone. */
(function (G) {
  'use strict';
  const { h } = G;
  const V = G.views;
  const P = () => G.phone();
  const cli = () => GAuth.client(P().server || {});
  let busy = false;
  const when = x => x ? new Date(x).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' }) : '';
  const ROLE_HELP = { admin: 'Everything except the team and Remove for good · two-factor', office: 'Customers, schedule, quotes, invoices, payments, expenses, reports, timesheets — not the business settings, the team, Deleted items or the importer · two-factor',
    crew: 'Their own visits (coming in a later build) · password only',
    intake: 'Lands enquiries as leads (website form, messages, missed calls); sees nothing · its own login, password only' };
  // Team changes need a fresh code (security package, 021): asked first, and once more if the server still says so.
  const NO_CODE = { ok: false, error: 'Nothing changed: changing the team needs the code from your authenticator app.' };
  const call = async (fn, body) => {
    if (!G.syncOn()) return { ok: false, error: 'Sign in and start sync first (More → Account & sync).' };
    if (G.refreshSignIn) await G.refreshSignIn();
    if (!(await G.askNow('Changing the team'))) return NO_CODE;   // always-ask (owner, 10 Dec): the code at the moment of the change, every time — the only ask (the screen's own unlock dropped after replay Day 3)
    const send = () => cli().rpc(P().auth, fn, Object.assign({ business: P().sync.business }, body || {}));
    const r = await send();
    if (r.ok || !/fresh code needed/i.test((r.raw && r.raw.message) || '')) return r;
    return (await G.freshCode('Changing the team', true)) ? send() : NO_CODE;
  };
  const once = fn => async (...a) => { if (busy) return; busy = true; try { return await fn(...a); } finally { busy = false; } };

  // ---- the invite as shared: words for the person, the code, and one line the app reads (server address + key + code) ----
  const b64u = s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64u = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return decodeURIComponent(escape(atob(s))); };
  const inviteLine = code => 'garuda-invite:' + b64u(JSON.stringify({ u: P().server.url, k: P().server.key, c: code }));
  G.inviteText = inv => `${inv.name}, you are invited to join ${(P().sync && P().sync.businessName) || 'the business'} on Garuda CRM (${G.ROLE_NAME[inv.role] || inv.role}).\n`
    + `On your phone: Garuda CRM → More → Account & sync → Join a team, and paste this whole message.\n`
    + `Invite code: ${inv.code} (works once, until ${when(inv.expires_at)})\n${inviteLine(inv.code)}`;
  // Reads an invite out of whatever was pasted: the app's line (server + code), or just a code typed in.
  G.parseInvite = text => {
    const t = String(text || ''), m = /garuda-invite:([A-Za-z0-9_-]+)/.exec(t);
    if (m) { try { const o = JSON.parse(unb64u(m[1])); if (o && o.c) return { code: String(o.c), server: o.u && o.k ? { url: String(o.u), key: String(o.k) } : null }; } catch (e) { /* fall through */ } }
    const c = /\b([2-9A-HJ-NP-Z]{4})-?([2-9A-HJ-NP-Z]{4})-?([2-9A-HJ-NP-Z]{4})\b/i.exec(t);
    return c ? { code: (c[1] + '-' + c[2] + '-' + c[3]).toUpperCase(), server: null } : null;
  };
  const qr = text => { try { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createDataURL(5, 4); } catch (e) { return ''; } };
  async function share(text) {
    const N = G.native();
    try { if (N && N.Share) { await N.Share.share({ title: 'Invite', text, dialogTitle: 'Send the invite' }); return; } } catch (e) { /* next */ }
    try { if (navigator.share) { await navigator.share({ text }); return; } } catch (e) { /* next */ }
    const b = G.fbLast();
    try { await navigator.clipboard.writeText(text); if (b) G.fb(b, 'words', 'Copied ✓'); } catch (e) { if (b) G.fb(b, 'fail', 'Could not copy', { why: 'The invite code is in the box above.' }); else G.warn('Could not share or copy. The invite code is in the box.'); }
  }

  // ---- Team ----
  V.team = {
    title: 'Team', tab: 'more',
    render() {
      if (!G.syncOn()) return G.empty('The team lives on the business’s server. Sign in and start sync first (More → Account & sync).');
      if (!['owner', 'admin'].includes(G.role())) return G.empty('The team is managed by the owner.');
      const t = P().team || {}, mine = G.can('team'), me = P().me || {};
      const members = (t.members || []).slice().sort((a, b) => (a.role === 'owner' ? -1 : b.role === 'owner' ? 1 : 0) || String(a.name).localeCompare(String(b.name)));
      const row = m => `<div class="row"><div class="avatar sm">${m.role === 'owner' ? '👑' : m.role === 'admin' ? '🛠' : m.role === 'office' ? '🗂' : m.role === 'intake' ? '📥' : '🧰'}</div>
        <div class="main"><b>${h(m.name || (m.role === 'owner' ? G.userName('owner') : 'No name yet'))}${m.me ? ' <span class="small muted">(you)</span>' : ''}</b>
        <small>${h(G.ROLE_NAME[m.role] || m.role)}${m.role !== 'owner' ? ' · ' + h(ROLE_HELP[m.role] || '') : ''}</small></div>
        ${mine ? `<div class="right"><button class="btn alt sm" data-act="tmEdit" data-id="${h(m.user_id)}">${m.role === 'owner' ? 'Rename' : 'Change'}</button></div>` : ''}</div>`;
      const invites = (t.invites || []).map(i => `<div class="row"><div class="avatar sm">✉️</div><div class="main"><b>${h(i.name)}</b><small>${h(G.ROLE_NAME[i.role] || i.role)} · invite open until ${h(when(i.expires_at))}</small></div>
        ${mine ? `<div class="right"><button class="btn alt sm" data-act="tmCancel" data-id="${h(i.id)}">Cancel</button></div>` : ''}</div>`).join('');
      const past = (t.past || []).map(x => `<div class="row"><div class="main"><b>${h(x.name || 'No name')}</b><small>${h(G.ROLE_NAME[x.role] || x.role || '')} · removed ${h(when(x.removed_at))}</small></div></div>`).join('');
      return `${mine ? '<button class="btn block big-btn" data-act="tmInvite">＋ Invite someone</button>' : '<p class="small muted pad-l">Only the owner invites, changes or removes people.</p>'}
        <div class="section-h"><h2>People</h2></div><div class="list" id="tmMembers">${members.map(row).join('') || '<p class="small muted pad-l">Loading…</p>'}</div>
        ${invites ? `<div class="section-h"><h2>Invites not used yet</h2></div><div class="list" id="tmInvites">${invites}</div>` : ''}
        ${past ? `<div class="section-h"><h2>Removed</h2></div><div class="list" id="tmPast">${past}</div><p class="small muted pad-l">Their name stays on what they did.</p>` : ''}
        <p class="small muted pad-l">${t.at ? 'Checked with the server ' + h(when(t.at)) : ''}${me.name ? ' · you are ' + h(me.name) : ''}</p>`;
    },
    // Asks the server again when its copy is older than half a minute (not at every render: that would never stop).
    // A try that failed (no signal, the server down) is not made again for half a minute either.
    after() { const t = P().team; if (t && Date.now() - (t.at || 0) < 30000) return; if (Date.now() - (V.team._triedAt || 0) < 30000) return;
      if (G.syncOn() && !V.team._loading) { V.team._loading = true; V.team._triedAt = Date.now(); G.teamRefresh().then(ok => { V.team._loading = false; if (ok && location.hash.startsWith('#/team')) G.render(); }).catch(() => { V.team._loading = false; }); } }
  };
  const done = async (r, msg) => { if (!r.ok) { G.warn(r.error); return false; } await G.teamRefresh(); if (msg) G.toast(msg); G.render(); return true; };
  // The team's changes are in the locked space (security package): unlocked first, then the server's fresh code (021).
  G.act('tmInvite', async () => {
    if (!G.can('team')) return;
    G.openSheet(`<h2>Invite someone</h2><form>${G.fld('Their name', 'name', '', 'text', 'required maxlength="60" autocomplete="off"')}
      ${G.sel('Role', 'role', 'crew', [['crew', 'Crew'], ['office', 'Office'], ['admin', 'Admin'], ['intake', 'Lead feed']])}
      <ul class="small muted role-lines" id="roleLines"><li><b>Crew</b> (the usual choice): their own visits — no prices, no invoices.</li>
        <li><b>Office</b>: customers, schedule, quotes, invoices, payments, expenses, reports, timesheets. Sets up two-factor.</li>
        <li><b>Admin</b>: everything except the team and Remove for good. Sets up two-factor.</li>
        <li><b>Lead feed</b>: a login for whatever lands your enquiries as leads — it sees nothing, and stays a lead feed.</li></ul>
      <div class="actions sticky-actions"><button type="button" class="btn alt" data-act="close">Cancel</button><button class="btn">Make invite</button></div></form>`,
    once(async fd => {
      const r = await call('create_invite', { name: String(fd.get('name') || '').trim(), role: fd.get('role') });
      if (!r.ok) { G.warn(r.error); return false; }
      const inv = r.data, text = G.inviteText(inv), img = qr(inviteLine(inv.code));
      await G.teamRefresh();
      G.openSheet(`<h2>Invite for ${h(inv.name)}</h2>
        <p class="small">Give ${h(inv.name)} this code. It works once, until ${h(when(inv.expires_at))}. <b>It is shown only now</b> — the server keeps only a scrambled copy.</p>
        <p class="big-line center mono" id="tmCode">${h(inv.code)}</p>
        ${img ? `<p class="center"><img class="qr" id="tmQr" alt="Invite to scan" src="${img}"></p><p class="small muted center">Their phone's camera can read this; they paste what it shows into Join a team.</p>` : ''}
        <textarea class="mono small" id="tmText" readonly rows="5">${h(text)}</textarea>
        <div class="actions sticky-actions"><button type="button" class="btn alt" data-act="close">Done</button><button type="button" class="btn" id="tmShare">Send the invite</button></div>`);
      const b = document.getElementById('tmShare'); if (b) b.onclick = () => share(text);
      G.render(); return false;
    }));
  });
  G.act('tmEdit', async d => {
    const m = ((P().team || {}).members || []).find(x => x.user_id === d.id); if (!m || !G.can('team')) return;
    const owner = m.role === 'owner';
    G.openSheet(`<h2>${h(m.name || 'Team member')}</h2><form>${G.fld('Name', 'name', m.name || '', 'text', 'maxlength="60" autocomplete="off"')}
      ${owner ? '<p class="small muted">The owner’s role does not change.</p>' : m.role === 'intake' ? '<p class="small muted">A lead feed stays a lead feed (remove it and invite again to change).</p>' : G.sel('Role', 'role', m.role, [['admin', 'Admin'], ['office', 'Office'], ['crew', 'Crew']])}
      <div class="actions sticky-actions"><button type="button" class="btn alt" data-act="close">Cancel</button><button class="btn">Save</button></div></form>
      ${owner || m.me ? '' : `<button type="button" class="btn red block mt" id="tmRemove">Remove ${h(m.name || 'this person')} from the team</button><p class="small muted">From their next request they reach nothing; their phone erases the business’s data the next time it connects.</p>`}`,
    once(async fd => {
      const name = String(fd.get('name') || '').trim(), role = owner || m.role === 'intake' ? null : fd.get('role');
      // Item 57 (7 Dec): moving someone down (admin → office → crew) asks first; they lose what the new role does not open.
      const RANK = { crew: 1, office: 2, admin: 3, owner: 4 };
      if (role && role !== m.role && (RANK[role] || 0) < (RANK[m.role] || 0)
        && !(await G.confirm(`Change ${m.name || 'this person'} from ${G.ROLE_NAME[m.role] || m.role} to ${G.ROLE_NAME[role] || role}? From their next request they lose what ${G.ROLE_NAME[role] || role} does not open.`, 'Change role'))) return false;
      // Item 57 leftover (owner, 8 Dec): moving someone up asks first too, with one line on what the new role opens.
      const OPENS = { 'crew>office': 'Office will see money and customers.', 'crew>admin': 'Admin will see money and customers, and can change the business settings, import and open Deleted items.',
        'office>admin': 'Admin can also change the business settings, import and open Deleted items.' };
      if (role && role !== m.role && (RANK[role] || 0) > (RANK[m.role] || 0)
        && !(await G.confirm(`Change ${m.name || 'this person'} from ${G.ROLE_NAME[m.role] || m.role} to ${G.ROLE_NAME[role] || role}? ${OPENS[m.role + '>' + role] || ''}`.trim(), 'Change role'))) return false;
      return done(await call('set_member', { member: m.user_id, role: role && role !== m.role ? role : null, name: name !== (m.name || '') ? name : null }), 'Saved');
    }));
    const rm = document.getElementById('tmRemove');
    if (rm) rm.onclick = once(async () => {
      if (!(await G.confirm(`Remove ${m.name || 'this person'} from the team? From their next request they reach nothing.`, 'Remove'))) return;
      if (await done(await call('remove_member', { member: m.user_id }), `${m.name || 'They'} removed`)) G.closeSheet();
    });
  });
  G.act('tmCancel', once(async d => { if (!G.can('team') || !(await G.confirm('Cancel this invite? The code stops working.', 'Cancel invite', false))) return; await done(await call('cancel_invite', { invite: d.id }), 'Invite cancelled'); }));

  // ---- Join a team ----
  V.join = {
    title: 'Join a team', tab: 'more',
    render() {
      return `<div class="card"><h3>Join a team</h3>
        <p class="small muted">The owner sends you an invite. Paste the whole message here (or just the code, if this phone is already connected to the business’s server). Then choose your own password.</p>
        <form id="jnForm">${G.area('Invite', 'invite', '', 'rows="4" required autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste the invite"')}
        ${G.fld('Your email', 'email', '', 'email', 'required autocomplete="username"')}
        ${G.fld('Choose a password', 'password', '', 'password', 'required minlength="8" autocomplete="new-password"')}
        ${G.fld('The same password again', 'password2', '', 'password', 'required minlength="8" autocomplete="new-password"')}
        <button class="btn block">Join</button></form>
        <p class="small muted">Already have an account (invited back)? Use your usual email and password here too.</p></div>
        ${G.gateOn() ? '<a class="btn alt block" href="#/">Back to sign in</a>' : ''}`;
    },
    after(root) {
      const f = root.querySelector('#jnForm'); if (!f) return;
      f.onsubmit = async e => { e.preventDefault(); if (busy) return; busy = true; try { await join(new FormData(f)); } finally { busy = false; } };
    }
  };
  async function join(fd) {
    const inv = G.parseInvite(fd.get('invite')), email = String(fd.get('email') || '').trim(), pw = String(fd.get('password') || '');
    if (!inv) { G.warn('No invite code found in what was pasted. It looks like XXXX-XXXX-XXXX.'); return; }
    if (pw !== String(fd.get('password2') || '')) { G.warn('The two passwords are not the same.'); return; }
    if (G.syncOn()) { G.warn('This phone already syncs with a business. Sign out first (More → Account & sync).'); return; }
    if (inv.server) {
      const s = inv.server; if (!/^https:\/\/[a-z0-9.-]+$/i.test(s.url) || /^sb_secret_/i.test(s.key)) { G.warn('That invite does not hold a usable server address.'); return; }
      if (P().server && (P().server.url !== s.url || P().server.key !== s.key) && !(await G.confirm('The invite is for another server than the one this phone is connected to. Use the invite’s server?', 'Use it', false))) return;
      P().server = { url: s.url, key: s.key }; G.save();
    } else if (!P().server) { G.warn('Paste the whole invite message (it holds the server’s address), not only the code.'); return; }
    const c = cli();
    let r = await c.signUp(email, pw, inv.code), joined = !!r.ok;
    if (!r.ok && /already has an account/.test(r.error || '')) r = await c.signIn(email, pw);   // invited back: their own account
    if (!r.ok) { G.warn(r.error); return; }
    const s = r.session, red = await c.rpc(s, 'redeem_invite', { code: inv.code });
    if (!red.ok) { G.warn(red.error); return; }
    if (!red.data || !red.data.ok) { G.warn((red.data && red.data.why ? 'The invite did not work: ' + red.data.why : 'The invite did not work.') + (joined ? ' Your account was made; ask the owner for a new invite and use Join again with the same email and password.' : '')); return; }
    G.toast(`Welcome to ${red.data.membership.business_name || 'the team'}`);
    await G.afterPassword(s);   // login-first: the business's books come down and open (what this phone held is replaced)
    if (location.hash === '#/join') location.hash = '#/';
  }

  // ---- the team's deletes, for the owner (owner's decision: an in-app list, not a phone notification) ----
  const teamDeletes = () => { const mine = G.userId(); return (G.all('deleted') || []).filter(e => e.by && e.by !== mine && e.by !== 'server').sort((a, b) => (b.at || 0) - (a.at || 0)); };
  G.teamDeletesNew = () => { if (!G.isOwner() || !G.syncOn()) return 0; const seen = +P().seenTeamDeletes || 0; return teamDeletes().filter(e => (+e.at || 0) > seen).length; };
  V.teamdeletes = {
    title: 'Deleted by the team', tab: 'more',
    render() {
      if (!G.isOwner()) return G.empty('This list is for the owner.');
      const seen = +P().seenTeamDeletes || 0, list = teamDeletes();
      return `<p class="small muted pad-l">What admin and office deleted, newest first. To put something back, open Deleted items.</p>
        <div class="list" id="tdList">${list.map(e => `<div class="row"><div class="main"><b>${(+e.at || 0) > seen ? '🆕 ' : ''}${h(e.label || e.kind || 'Deleted')}</b>
          <small>${h(G.userName(e.by))} · ${h(when(e.at))}${e.amount ? ' · ' + h(G.money(e.amount)) : ''}${e.undoneAt ? ' · undone' : e.restoredAt ? ' · put back' : ''}</small></div></div>`).join('') || '<p class="small muted pad-l">Nothing deleted by the team.</p>'}</div>
        <a class="btn alt block mt" href="#/deleted">Open Deleted items</a>`;
    },
    after() { const list = teamDeletes(); if (list.length) { const top = +list[0].at || 0; if (top > (+P().seenTeamDeletes || 0)) { P().seenTeamDeletes = top; G.save(); } } }
  };
})(window.G);

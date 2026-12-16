/* Sync engine (sync step 2, build 3, 25 Nov 2026). One business, many phones, through the server's push, pull
   and issue_number. Order of one sync: (1) numbers for documents waiting "Ready to issue", (2) pull what changed
   since the cursor (other phones, the server's own reversals) and take it in without re-stamping, (3) push what
   changed on this phone (records stamped at save time + delete markers), (4) pull again, and fetch back any row
   the server kept or refused that lies behind the cursor. The server decides conflicts: newest save wins per
   record; money is add-only (payments' fixed fields, one-way void/released, allocations only added; a payment
   is deleted only together with every allocation the server holds for it, owner's rule 25 Nov 2026); a payment
   used twice is reversed by the server. Phone settings never travel (only the business settings row). The app
   never waits for sync: with no signal it keeps working and tries again later. */
(function (G) {
  'use strict';
  const P = () => G.phone();
  const SY = () => P().sync || (P().sync = { on: false, seq: 0, dirty: {} });
  const cli = () => GAuth.client(P().server || {});
  G.syncOn = () => { const s = P().sync, a = P().auth; return !!(s && s.on && s.business && P().server && a && a.access && !a.pending); };
  const DATA_COLS = ['customers', 'properties', 'services', 'quotes', 'jobs', 'visits', 'invoices', 'payments', 'expenses', 'notes', 'timesheets', 'pastInvoices'];
  G.hasBusinessData = () => DATA_COLS.some(c => G.all(c).length);
  const businessSettings = () => JSON.parse(JSON.stringify(G.db().settings));   // forwarding phone keys are not enumerable: never included
  let running = null, timer = null, due = 0;
  // A sync asked for sooner is never put off by a later, slower ask (item 46: a new invoice's "sync in 1.5 s" for its number
  // was pushed back to 20 s by the save that followed it, so the open invoice showed "Ready to issue" until then).
  G.syncSoon = ms => { if (!G.syncOn()) return; const at = Date.now() + (ms || 20000); if (timer && due <= at) return;
    clearTimeout(timer); due = at; timer = setTimeout(() => { timer = null; due = 0; G.syncNow().catch(() => {}); }, ms || 20000); };
  G.syncNow = () => { if (running) return running; running = run().finally(() => { running = null; }); return running; };

  // ---- The account rule (owner's decision 8 Dec 2026, built on his go of 14 Dec): a person's own settings ----
  // Kept on the server for the person signed in (023: person_settings, only they read and write it), so they are the same on
  // their phone and on the web, and come back after the web's tab is closed. This device keeps its last copy (it works
  // offline as before); each setting carries the time of the save that changed it, and the later change wins, setting by
  // setting. Text size is two settings, one for phones and one for the web. The business's yard is a business setting
  // (S.yard); the home address is the person's own. Never here: the device's locks (PIN, fingerprint, trust, the backup
  // password), its connection and sync bookkeeping, facts and caches about it (Google's road table among them).
  // Each of Display's ticks is a setting of its own ("show.todayNext", on the server "showTodayNext"; replay Day 20, 15 Dec):
  // a tick changed on one device and another tick changed on another no longer overwrite each other. The single "show"
  // kept by v49–v51 is read only for a tick the server holds no setting of its own for yet.
  const SHOWS = Object.keys(G.SHOW || {});
  const PERSON = ['fsScale', ...SHOWS.map(c => 'show.' + c), 'monthViewStyle', 'routeMapOpen', 'addrLookup', 'arrivalNudge', 'notifyMorning', 'notifyTime',
    'notifyOverdue', 'notifyQuotes', 'notifyReminders', 'routeStart', 'routeEnd', 'avoidTolls', 'home', 'seenTeamDeletes', 'timer'];
  G.PERSON_KEYS = PERSON;
  const PERSON_EVERY = 120000;   // with nothing to send, the server's copy is read at most every 2 minutes (the web syncs every ~10 s)
  const tick = k => k.startsWith('show.') ? k.slice(5) : '';
  const srvKey = k => tick(k) ? 'show' + tick(k)[0].toUpperCase() + tick(k).slice(1) : (k === 'fsScale' && G.WEB ? 'fsScaleWeb' : k);
  const pGet = k => { const c = tick(k), v = c ? (P().show || {})[c] : k === 'home' ? (P().places || {}).home : P()[k]; return v === undefined ? null : v; };
  const pSet = (k, v) => { const d = P(), c = tick(k);
    if (c) { const o = Object.assign({}, d.show || {}); if (v === null) delete o[c]; else o[c] = v; d.show = o; }
    else if (k === 'home') d.places = Object.assign({}, d.places || {}, { home: v }); else if (v === null) delete d[k]; else d[k] = v; };
  const js = v => JSON.stringify(v === undefined ? null : v);
  const PS = () => P().person || (P().person = { at: {}, seen: {}, pending: {} });
  // A save that changed one of them: it is stamped with that time and waits to go up. Answers whether one did.
  function personScan() {
    const ps = PS(), now = Date.now(); let n = 0;
    if ('show' in ps.seen || 'show' in ps.at || 'show' in ps.pending) {   // bookkeeping from v49–v51 ("show" whole): one per tick, the same time
      const at = +ps.at.show || 0, was = !!ps.pending.show;
      SHOWS.forEach(c => { const k = 'show.' + c; ps.seen[k] = js(pGet(k)); if (at && !(+ps.at[k] > at)) ps.at[k] = at; if (was) ps.pending[k] = 1; });
      delete ps.seen.show; delete ps.at.show; delete ps.pending.show; }
    PERSON.forEach(k => { const j = js(pGet(k)); if (!(k in ps.seen)) { ps.seen[k] = j; return; } if (ps.seen[k] !== j) { ps.seen[k] = j; ps.at[k] = now; ps.pending[k] = 1; n++; } });
    return n;
  }
  // stamped as the save is written, the same moment as the records changed with it; and sent within a couple of seconds,
  // not at the next sync (replay Day 20: a Display tick changed just before the web's tab was closed was lost)
  G.onFlush.push(() => { if (personScan() && G.syncSoon) G.syncSoon(1500); });
  G.personWaiting = () => Object.keys(PS().pending);   // for the screens and the tests
  // changes of the person's own settings not sent yet, for the warning when the web's tab is closed or the person signs out
  // (none counted when this server cannot keep them, before 023: they could never be sent)
  G.personUnsent = () => PS().error ? 0 : Object.keys(PS().pending).length;
  // The server's copy: a setting newer than this device's, and not changed here since, is taken. A setting the server does
  // not have yet is offered by a phone that held it before this build (as the oldest of all, so any real change elsewhere
  // wins); the web, and a phone someone else signed in on, start from the server's copy.
  function personTake(data) {
    const ps = PS(); let changed = false;
    const old = data.show && typeof data.show === 'object' && data.show.v && typeof data.show.v === 'object' ? data.show : null;   // v49–v51's single "show"
    PERSON.forEach(k => { let x = data[srvKey(k)];
      if ((!x || typeof x !== 'object') && tick(k) && old) x = { v: tick(k) in old.v ? old.v[tick(k)] : null, at: old.at };
      if (!x || typeof x !== 'object') { if (!G.WEB && !ps.noOffer && !(k in ps.at) && pGet(k) != null) { ps.at[k] = 1; ps.pending[k] = 1; } return; }
      const at = +x.at || 0; if (at <= (+ps.at[k] || 0)) return;   // not newer than this device's (a change here waiting to go up is newer)
      ps.at[k] = at; if (js(x.v) !== ps.seen[k]) { pSet(k, x.v); ps.seen[k] = js(pGet(k)); changed = true; } });
    if (changed) { G.fixSettings(G.db().settings); PERSON.forEach(k => { ps.seen[k] = js(pGet(k)); }); G.save(); if (G.applyScale) G.applyScale(); }
    return changed;
  }
  G.personTake = personTake;   // for the tests
  async function personSync(c, a) {
    const ps = PS(), uid = (a && a.userId) || '';
    if (ps.user && uid && ps.user !== uid) { P().person = { at: {}, seen: {}, pending: {}, user: uid, noOffer: true }; return personSync(c, a); }   // another person on this device
    if (uid) ps.user = uid;
    // the business's yard was this device's until 14 Dec: it becomes the business's (those who may change business settings).
    // The device's own copy goes only when it was moved, or matches the business's; otherwise it stays (the fallback while the
    // business has none; when the two differ, the Start/End sheet says so once) — never deleted in silence (audit, 15 Dec).
    const pl = P().places; if (pl && pl.yard) { const S = G.db().settings;
      if (!S.yard && G.can('settings')) { S.yard = pl.yard; delete pl.yard; G.save(); }
      else if (S.yard && G.sameAddr && G.sameAddr(S.yard, pl.yard)) { delete pl.yard; G.save(); } }
    personScan();
    for (let round = 0; round < 2; round++) {
      const keys = Object.keys(ps.pending).slice(0, 40);   // the server takes at most 40 in one call; the rest in the next round
      if (!keys.length && ps.gotAt && Date.now() - ps.gotAt < PERSON_EVERY) return;
      let r; const sentAt = {};
      if (keys.length) { const ch = {}; keys.forEach(k => { sentAt[k] = +ps.at[k] || 1; ch[srvKey(k)] = { v: pGet(k), at: sentAt[k] }; });
        r = await c.rpc(a, 'person_settings_put', { p_changes: ch }); }
      else r = await c.rpc(a, 'person_settings_get', {});
      // an older server (before 023) or no signal: nothing else is held up; tried again at the next sync
      if (!r || !r.ok || !r.data || typeof r.data !== 'object') { ps.error = (r && r.error) || 'not answered'; return; }
      keys.forEach(k => { if (+ps.at[k] === sentAt[k]) delete ps.pending[k]; });
      delete ps.error; ps.gotAt = Date.now();
      personTake(r.data);
      if (!Object.keys(ps.pending).length) return;   // a phone's own settings offered just now go up in the same sync
    }
  }
  G.personSync = personSync;
  // Have this person's own settings been read from the server yet (replay Day 13: right after a reload the web showed the
  // default start and end for a moment, and a route optimized for Home looked changed)? Without sync, or once read, or when
  // the server cannot answer (before 023), yes.
  G.personSettled = () => !(G.syncOn && G.syncOn()) || !!PS().gotAt || !!PS().error;

  // ---- Step 3 build 8: the person on this phone ----
  // Their membership (app id, name, role) is kept on the phone (G.phone().me) for the "by" stamps and what the screens show;
  // the server checks every request anyway. Read again at every sync: a removal or a role change shows here first.
  G.setMe = (m, a) => { P().me = { id: m.app_user_id || 'owner', name: m.name || '', role: m.role || 'owner', business: m.business_id, user: (a && a.userId) || '', since: m.role_since || '' }; };
  async function checkMember(c, a, sy) {
    const r = await c.memberships(a); if (!r.ok) return fail(sy, r);
    const list = Array.isArray(r.data) ? r.data : []; a.memberships = list;
    const m = list.find(x => x.business_id === sy.business);
    if (!m) {
      const rm = await c.rpc(a, 'my_removals', {});
      const gone = rm.ok && Array.isArray(rm.data) ? rm.data.find(x => x.business_id === sy.business) : null;
      if (gone) { await G.removedFromTeam(gone); return { ok: false, removed: true, error: 'You were removed from the business.' }; }
      return fail(sy, { error: 'This account is not a member of the business on the server any more.' });
    }
    if (m.needs_two_factor && a.aal !== 'aal2') return fail(sy, { error: 'Two-factor sign-in needed (More → Account & sync).' });
    const me = P().me, was = me && me.business === m.business_id ? me : null;
    G.setMe(m, a);
    // Another person signed in on this phone, or this person's role changed: the phone takes the server's copy again, as
    // that role receives it (after this sync has sent what was waiting).
    if (was && (was.user !== a.userId || was.since !== (m.role_since || ''))) sy.redownload = was.user !== a.userId ? 'person' : 'role';
    // Build 10: a crew phone holds trimmed copies (no prices, no invoices): they must never go up through push as whole records.
    if (was && was.role === 'crew' && m.role !== 'crew') sy.fromCrew = true;
    return null;
  }
  // The owner removed this person: the phone stops syncing and erases what it holds of the business (records and photos;
  // its own settings, PIN and server address stay), and says so.
  G.removedFromTeam = async x => {
    await G.replaceAll({ version: 3, settings: {} });
    const a = P().auth; P().auth = a ? { email: a.email } : null;
    P().sync = { on: false, seq: 0, dirty: {}, removed: { at: Date.now(), business: x.business_name || '', removedAt: x.removed_at || '' } };
    P().me = null; P().team = null; P().photoSync = null;
    G.save(); await G.flush(); await G.photosErase().catch(() => {});   // build 10: photos taken since this start too
    setTimeout(() => G.warn(`You were removed from ${x.business_name || 'the business'}. This phone’s copy of its customers, work and money has been erased, and it no longer syncs.`), 300);
    try { G.bgRender(); } catch (e) { /* not on screen */ }
  };
  const teamAge = 3600e3;
  // Answers whether the team list is fresh from the server (false when the server could not be reached or refused).
  async function teamNames(c, a, b, force) {
    const t = P().team; if (!force && t && t.business === b && Date.now() - (t.at || 0) < teamAge) return true;
    const r = await c.rpc(a, 'team', { business: b }); if (r.ok && r.data) { P().team = Object.assign(r.data, { business: b, at: Date.now() }); G.save(); return true; }
    return false;
  }
  // (Web stage W6: it said "true" even when the server was not reached, and the Team screen, redrawing on "true", asked
  // again at once — a loop with no signal that froze the screen.)
  G.teamRefresh = async () => { const a = P().auth, sy = P().sync; if (!G.syncOn()) return false; return teamNames(cli(), a, sy.business, true); };
  // Build 10: what is held from the crew for the owner and admin (014), read at every sync; nobody else has the list.
  async function heldRefresh(c, a, b) {
    if (!['owner', 'admin'].includes(G.role())) { if (P().held) { P().held = null; G.save(); } return; }
    const r = await c.rpc(a, 'held_list', { business: b });
    if (r.ok && Array.isArray(r.data)) { P().held = { business: b, at: Date.now(), items: r.data }; G.save(); }
  }
  G.heldRefresh = async () => { if (!G.syncOn()) return false; await heldRefresh(cli(), P().auth, P().sync.business); return true; };
  G.heldCount = () => { const x = P().held, sy = P().sync; return x && sy && x.business === sy.business && ['owner', 'admin'].includes(G.role()) ? (x.items || []).length : 0; };
  // Accept or Discard one held item (the server applies an Accept stamped as the crew member); then a sync brings it in.
  G.heldDecide = async (id, accept) => { const a = P().auth, sy = P().sync; if (!G.syncOn()) return { ok: false, error: 'Sync is off' };
    const r = await cli().rpc(a, accept ? 'held_accept' : 'held_discard', { business: sy.business, held: id });
    if (r.ok) { const x = P().held; if (x) x.items = (x.items || []).filter(i => i.id !== id); G.save(); G.syncNow().catch(() => {}); }
    return r; };

  // ---- Build 10 fix (015): a visit as a patch (owner, admin, office) ----
  // Only the fields that differ from the copy it was changed from (sync.visitBase, kept by core.js), with those fields'
  // values in that copy, and the fields removed; the server applies it field by field (a field someone else changed since:
  // the newer change wins; photos, ticks and the crew list as sets). Null: nothing to send. The fields go in `fields`, not
  // `data`: a server without 015 rejects the row ("data must be an object") and writes nothing; this phone then sends its
  // visits whole to that server for a day (sync.noPatches) and tries again after.
  const SKIP = new Set(['id', 'updatedAt', 'updatedBy']);
  const has = (o, f) => Object.prototype.hasOwnProperty.call(o, f) && o[f] !== undefined;
  function visitPatch(rec, b) {
    const data = { id: rec.id }, base = {}, unset = [];
    new Set(Object.keys(rec).concat(Object.keys(b))).forEach(f => { if (SKIP.has(f)) return;
      const inR = has(rec, f), inB = has(b, f);
      if (!inR && !inB) return;
      if (inR && inB && G.canon(rec[f]) === G.canon(b[f])) return;
      if (inR) data[f] = JSON.parse(JSON.stringify(rec[f])); else unset.push(f);
      if (inB) base[f] = JSON.parse(JSON.stringify(b[f])); });
    if (Object.keys(data).length === 1 && !unset.length) return null;
    const at = Math.round(+rec.updatedAt || Date.now());
    data.updatedAt = at; data.updatedBy = rec.updatedBy || '';
    return Object.assign({ col: 'visits', id: rec.id, patch: true, fields: data, base, updated_at: at, updated_by: rec.updatedBy || '' }, unset.length ? { unset } : {});
  }
  // A number from the server for each document waiting "Ready to issue" (numberPending), asked with the document's id (018):
  // the server gives the same number for the same document, from any phone, every time — so a document another phone numbered
  // too (or a reply lost on the way) never takes a second number. Build 9 (build 8 live round, t4): a number is a change, so it
  // is saved here — the caller's flush then stamps the numbered records before their rows are built.
  async function numberWaiting(c, a, b) { let n = 0;
    for (const col of ['invoices', 'quotes', 'jobs']) for (const d of G.all(col).filter(x => x.numberPending && !x.num)) {
      let r = await c.rpc(a, 'issue_number', { business: b, kind: col, doc: String(d.id) });
      // a server without 018 has no such form (404): the id-less one, as before 018 — sync keeps working until it is migrated
      if (!r.ok && r.status === 404) r = await c.rpc(a, 'issue_number', { business: b, kind: col });
      if (!r.ok) return r;
      d.num = +r.data; delete d.numberPending; d.numberedAt = Date.now(); n++;
    }
    if (n) G.save();
    return { ok: true, n }; }
  const dropBase = k => { const sy = P().sync; if (sy && sy.visitBase && k.startsWith('visits\u0000')) delete sy.visitBase[k.slice(7)]; };
  G.visitPatch = visitPatch;   // for the tests

  const fail = (sy, r) => { sy.lastError = r.status === 0 ? 'No signal' : (r.error || 'Sync failed'); sy.lastErrorAt = Date.now(); G.save(); return { ok: false, error: sy.lastError }; };
  async function run() {
    if (!G.syncOn()) return { ok: false, error: 'Sync is off' };
    const sy = SY(); sy.lastTry = Date.now();
    if (G.refreshSignIn) await G.refreshSignIn();
    const a = P().auth; if (!a || !a.access || a.expired) return fail(sy, { error: 'Sign in again (More → Account & sync)' });
    const c = cli(), b = sy.business;
    const stop = await checkMember(c, a, sy); if (stop) return stop;
    await G.flush();
    try { await personSync(c, a); } catch (e) { PS().error = String(e && e.message || e); }   // the person's own settings (023): never holds the books up
    // Build 10: crew sync through crew_push and crew_view (below), never push / pull.
    if (G.role() === 'crew') return crewRun(c, a, sy);
    if (sy.fromCrew) {   // was crew until now: what waited was made on trimmed copies and is not sent; the server's copy, as this role sees it
      const lost = Object.keys(sy.dirty || {}).filter(k => !k.startsWith('settings\u0000')).length;
      sy.dirty = {}; delete sy.fromCrew; delete sy.redownload; await redownload(c, a, sy);
      sy.lastOk = Date.now(); sy.lastError = ''; sy.lastPushed = 0;
      setTimeout(() => G.warn(`Your role is now ${G.ROLE_NAME[G.role()] || G.role()}. This phone took the business’s data again, as your role sees it.${lost ? ` ${lost} change${lost > 1 ? 's' : ''} made as crew and not sent yet ${lost > 1 ? 'were' : 'was'} not sent.` : ''}`), 300);
      await teamNames(c, a, sy.business, false); await heldRefresh(c, a, sy.business);
      G.save(); G.bgRender(); G.photoSyncSoon(500); return { ok: true, pushed: 0, pulled: sy.lastPulled };
    }
    // (1) numbers from the server for documents ready to issue
    const n1 = await numberWaiting(c, a, b); if (!n1.ok) return fail(sy, n1);
    await G.flush();
    // (2) pull first: the server's own allocations (reversals) of a payment deleted here must go with its delete
    const pullAll = async () => { let n = 0, more = true;
      while (more) { const r = await c.rpc(a, 'pull', { business: b, after_seq: +sy.seq || 0, max: 500 }); if (!r.ok) return r;
        (r.data.rows || []).forEach(x => { if (x.col === 'settings' && +x.seq > (+sy.settingsSeq || 0)) sy.settingsSeq = +x.seq; });   // build 8: where the settings row is
        await G.flush(); n += G.applyRemote(r.data.rows || []); sy.seq = +r.data.last || sy.seq; more = !!r.data.more; }
      return { ok: true, n }; };
    let pl = await pullAll(); if (!pl.ok) return fail(sy, pl);
    let pulled = pl.n;
    // Build 8: this phone's waiting changes to records of a customer removed for good are emptied before they go.
    if (G.scrubErasedChanges(Object.keys(sy.dirty || {}))) { G.save(); await G.flush(); }
    const delPays = new Set(Object.keys(sy.dirty || {}).filter(k => k.startsWith('payments\u0000') && !G.get('payments', k.slice(9))).map(k => k.slice(9)));
    if (delPays.size && G.all('allocations').some(x => delPays.has(x.paymentId))) { G.remove('allocations', x => delPays.has(x.paymentId)); await G.save(); await G.flush(); }
    // (3) push — numbers first for documents made "Ready to issue" while this sync pulled (018, the build 10 live round's
    // race: such a document went up without a number), so none goes up without one; the flush stamps them
    const n3 = await numberWaiting(c, a, b); if (!n3.ok) return fail(sy, n3);
    if (n3.n) await G.flush();
    const before = +sy.seq || 0, back = [], reversed = [], refusedNow = [], dropped = [];
    const dirty = sy.dirty || (sy.dirty = {});
    // Build 8: office does not change the business settings (the server refuses them). A change made here anyway (a value
    // written outside the Settings screens) is not sent; the server's copy is fetched back instead.
    if (!G.can('settings') && dirty['settings\u0000business']) { delete dirty['settings\u0000business']; if (+sy.settingsSeq > 0) back.push(+sy.settingsSeq); }
    const rowOf = k => { const i = k.indexOf('\u0000'), col = k.slice(0, i), id = k.slice(i + 1);
      if (col === 'settings') return { col, id: 'business', data: businessSettings(), updated_at: Math.round(+G.db().settings.updatedAt || Date.now()), updated_by: G.db().settings.updatedBy || '' };
      const rec = G.get(col, id);
      if (rec && col === 'visits' && (sy.visitBase || {})[id] && !(Date.now() - (+sy.noPatches || 0) < 86400000)) return visitPatch(rec, sy.visitBase[id]);   // build 10 fix (015)
      if (rec) return { col, id, data: JSON.parse(JSON.stringify(rec)), updated_at: Math.round(+rec.updatedAt || Date.now()), updated_by: rec.updatedBy || '' };
      const t = G.all('tombstones').find(x => x.col === col && x.rid === id);
      return t ? Object.assign({ col, id, deleted: true, data: {}, updated_at: Math.round(+t.at || Date.now()), updated_by: t.by || '', pid: col === 'payments' ? id : t.pid }, t.forGood ? { for_good: true } : {}) : null; };   // build 8: Remove for good's deletes say so
    const keys = Object.keys(dirty), rows = [], sent = {};
    keys.forEach(k => { const r = rowOf(k); if (!r) { delete dirty[k]; dropBase(k); return; } const pid = r.pid; delete r.pid; sent[k] = JSON.stringify(r); rows.push(pid ? Object.assign(r, { _pid: pid }) : r); });
    // A payment deleted with its allocations goes in one push (the server accepts them only together); every
    // other row in pushes of at most 900 (the server takes 1000).
    const moneyDel = r => r.deleted && (r.col === 'payments' || r.col === 'allocations');
    const groups = new Map(); rows.filter(moneyDel).forEach(r => { const g = r._pid || r.id; groups.set(g, (groups.get(g) || []).concat(r)); });
    // Build 10 fix 3 (017): the business settings row goes first, so the server sees a removal for good (its list of
    // erasures) before any visit of that customer — however many pushes this sync takes.
    const units = rows.filter(r => r.col === 'settings').map(r => [r]).concat([...groups.values()], rows.filter(r => !moneyDel(r) && r.col !== 'settings').map(r => [r])), chunks = [];
    units.forEach(u => { const last = chunks[chunks.length - 1]; if (last && last.length + u.length <= 900) last.push(...u); else chunks.push(u.slice()); });
    chunks.forEach(ch => ch.forEach(r => delete r._pid));
    let pushed = 0, again = false, npBack = false;
    for (const ch of chunks) {
      const r = await c.rpc(a, 'push', { business: b, rows: ch }); if (!r.ok) return fail(sy, r);
      (r.data.results || []).forEach(x => { const k = x.col + '\u0000' + x.id;
        // a server without 015 takes no patch (and wrote nothing): the visit goes whole next time
        if (x.result === 'rejected' && /^visits\u0000/.test(k) && /data must be an object/.test(x.why || '') && JSON.parse(sent[k] || '{}').patch) { sy.noPatches = Date.now(); again = true; return; }
        // build 10 fix 3 (017): a visit sent whole only because a server once took no patches, refused as a whole copy by a
        // server that takes them: patches again, and the change (still waiting, with its base) goes as one, soon — every such
        // visit of this sync (npBack: the fail-safe was on when they were sent)
        if (x.result === 'refused' && /^visits\u0000/.test(k) && (sy.noPatches || npBack) && /field by field/.test(x.why || '') && !JSON.parse(sent[k] || '{}').patch && (sy.visitBase || {})[x.id]) { delete sy.noPatches; npBack = true; again = true; return; }
        // leads (019): a server without 019 does not know the two collections yet — the lead stays waiting, sent again next time
        if (x.result === 'rejected' && /^lead(s|Events)\u0000/.test(k) && /unknown collection/.test(x.why || '')) { sy.leadsWait = Date.now(); return; }
        if (x.result === 'rejected') { (sy.rejected || (sy.rejected = {}))[k] = x.why || 'refused'; delete dirty[k]; dropBase(k); return; }
        if (/^lead/.test(k)) delete sy.leadsWait;   // the server takes leads
        const now = rowOf(k); if (now) delete now.pid; if (now && JSON.stringify(now) === sent[k]) { delete dirty[k]; dropBase(k); }   // changed again meanwhile: sent next time
        if (x.result === 'refused') { refusedNow.push(x); delete dirty[k];   // a rule: the server copy stands and comes back here
          if (!(+x.seq > 0) && G.forget(x.col, x.id)) dropped.push(x); }      // rule 4 (build 8): the server holds none, so neither does this phone
        if ((x.result === 'kept' || x.result === 'refused') && +x.seq > 0 && +x.seq <= before) back.push(+x.seq); pushed++; });
      (r.data.reversed || []).forEach(x => reversed.push(x));
    }
    // (4) pull again (what this push changed, the server's reversals)
    pl = await pullAll(); if (!pl.ok) return fail(sy, pl); pulled += pl.n;
    // The server kept or refused something we sent, and its copy is behind our cursor: fetch it.
    for (const s of [...new Set(back)]) { const r = await c.rpc(a, 'pull', { business: b, after_seq: s - 1, max: 1 }); if (r.ok) { await G.flush(); pulled += G.applyRemote((r.data.rows || []).filter(x => +x.seq === s)); } }
    if (refusedNow.length) {
      refusedNow.forEach(x => { (sy.refused || (sy.refused = {}))[x.col + '\u0000' + x.id] = { why: x.why || '', at: Date.now() }; });   // the server's reason, for support
      if (dropped.length) await G.save();
      setTimeout(() => G.warn(G.refusedText(refusedNow, dropped)), 900); }
    if (reversed.length) setTimeout(() => G.warn(`A payment was used on two phones. ${G.money(reversed.reduce((t, x) => t + Math.abs(+x.amount || 0), 0))} was taken back off invoice ${[...new Set(reversed.map(x => G.docNo(G.get('invoices', x.invoiceId))))].join(', ')}, which owes it again.`), 300);
    sy.lastOk = Date.now(); sy.lastError = ''; sy.lastPushed = pushed; sy.lastPulled = pulled;
    // Build 8: another person on this phone, or a new role — the server's copy again, as this role receives it.
    if (sy.redownload) { const why = sy.redownload; await redownload(c, a, sy); pulled = sy.lastPulled;
      setTimeout(() => G.warn(why === 'role' ? `Your role is now ${G.ROLE_NAME[G.role()] || G.role()}. This phone took the business’s data again, as your role sees it.` : why === 'restore' ? 'This phone now holds the business’s books as the server has them.' : 'This phone took the business’s data again for the person now signed in.'), 300); }
    await teamNames(c, a, b, false);
    await heldRefresh(c, a, b);
    G.save(); G.bgRender();
    if (pulled && G.cleanPhotos) G.cleanPhotos().catch(() => {});   // photos that records from the server no longer point to (a deleted photo, Remove for good)
    G.photoSyncSoon(500);   // photos after the records, in the background (build 5)
    if (again) G.syncSoon(1500);   // build 10 fix: visits a server without 015 refused as patches go whole, soon
    return { ok: true, pushed, pulled };
  }

  // Restore with sync on (owner's decision, 2 Dec 2026): no backup file — the phone sends what waits here first, then takes the
  // business's books again from the server (a sync with the download asked for). Needs a signal; without one nothing changes.
  G.downloadAgain = async () => {
    if (!G.syncOn()) return { ok: false, error: 'Sync is off on this phone.' };
    if (navigator.onLine === false) return { ok: false, error: 'This needs a signal. Nothing was changed.' };
    const sy = P().sync; sy.redownload = 'restore'; G.save(); await G.flush();
    const r = await G.syncNow();
    if (!r || !r.ok) { if (sy.redownload === 'restore') delete sy.redownload; G.save(); return { ok: false, error: (r && r.error) || 'The server could not be reached. Nothing was changed.' }; }
    return { ok: true };
  };
  // The phone's business data replaced by the server's, as this person's role receives it (phone settings, PIN, sign-in and
  // the photos store stay; photos nothing points to are cleaned up after).
  async function redownload(c, a, sy) {
    await G.replaceAll({ version: 3, settings: {} }); sy.seq = 0; sy.dirty = {}; sy.settingsSeq = 0; delete sy.redownload;
    delete sy.crewBase; delete sy.crewHave; delete sy.visitBase; G.save();   // build 10: a crew phone's copies are replaced too; no patch waits
    let more = true, n = 0;
    if (G.role() === 'crew') { const r = await crewView(c, a, sy, true); if (!r.ok) { sy.redownload = 'retry'; return false; } n = r.n; }
    else while (more) { const r = await c.rpc(a, 'pull', { business: sy.business, after_seq: +sy.seq || 0, max: 500 }); if (!r.ok) { sy.redownload = 'retry'; return false; }
      (r.data.rows || []).forEach(x => { if (x.col === 'settings' && +x.seq > (+sy.settingsSeq || 0)) sy.settingsSeq = +x.seq; });
      await G.flush(); n += G.applyRemote(r.data.rows || []); sy.seq = +r.data.last || sy.seq; more = !!r.data.more; }
    sy.dirty = {}; sy.lastPulled = n; P().team = null; G.save(); await G.flush();
    if (G.cleanPhotos) await G.cleanPhotos().catch(() => {});
    return true;
  }

  // ---- Step 3 build 10: crew mode ----
  // A crew phone holds only the crew member's trimmed view (migration 013/014: their visits from 14 days back to 90 ahead,
  // what those need, field by field; no prices or money in any form). One sync: (1) what changed here goes up through
  // crew_push — a visit as a patch of only the fields crew may change that differ from the server's copy this phone last
  // took (so an office change it has not seen is never written over), and their own time entries; nothing else is sent;
  // (2) the view through crew_view, saying what this phone holds: the rows it lacks or holds in another version come back,
  // and whatever the view no longer lists leaves the phone (no delete markers, nothing to send). The server decides; a
  // change for a visit that has left their view is held for the owner (014) and leaves the phone too.
  const CREW_COLS = ['customers', 'properties', 'jobs', 'visits', 'timesheets'];
  const CREW_VISIT = ['status', 'completedAt', 'doneAt', 'checks', 'notes', 'photos', 'signatureId'];
  const crewNorm = (f, v) => f === 'checks' || f === 'photos' ? (Array.isArray(v) ? v : []) : f === 'doneAt' ? (v == null ? null : v) : (v == null ? '' : v);
  const crewPick = d => { const o = {}; CREW_VISIT.forEach(f => { if (d && f in d) o[f] = JSON.parse(JSON.stringify(d[f])); }); return o; };
  // The row crew_push gets for one waiting change (null: nothing to send).
  function crewRow(sy, k) {
    const i = k.indexOf('\u0000'), col = k.slice(0, i), id = k.slice(i + 1);
    if (col === 'visits') {
      const v = G.get('visits', id); if (!v) return null;   // crew delete no visit
      const b = (sy.crewBase || {})[id] || {}, data = { id };
      CREW_VISIT.forEach(f => { if (G.canon(crewNorm(f, v[f])) !== G.canon(crewNorm(f, b[f]))) data[f] = crewNorm(f, v[f]); });
      if (Object.keys(data).length === 1) return null;
      data.updatedAt = Math.round(+v.updatedAt || Date.now()); data.updatedBy = v.updatedBy || G.userId();
      return { col, id, data, updated_at: data.updatedAt, updated_by: data.updatedBy };
    }
    if (col === 'timesheets') {
      const t = G.get('timesheets', id);
      if (t) return { col, id, data: JSON.parse(JSON.stringify(t)), updated_at: Math.round(+t.updatedAt || Date.now()), updated_by: t.updatedBy || '' };
      const tb = G.all('tombstones').find(x => x.col === col && x.rid === id);
      return tb ? { col, id, deleted: true, data: {}, updated_at: Math.round(+tb.at || Date.now()), updated_by: tb.by || '' } : null;
    }
    return null;
  }
  async function crewRun(c, a, sy) {
    const b = sy.business, dirty = sy.dirty || (sy.dirty = {}), have = sy.crewHave || (sy.crewHave = {});
    // (1) push
    const rows = [], sent = {}; let other = 0;
    Object.keys(dirty).forEach(k => { const r = crewRow(sy, k);
      if (!r) { const col = k.slice(0, k.indexOf('\u0000')); if (!['settings', 'visits', 'timesheets'].includes(col)) { other++; delete have[col + ':' + k.slice(k.indexOf('\u0000') + 1)]; } delete dirty[k]; return; }
      sent[k] = JSON.stringify(r); rows.push(r); });
    const heldNow = [], refusedNow = [], held = sy.heldPhotos || (sy.heldPhotos = {});
    let pushed = 0;
    for (let i = 0; i < rows.length; i += 900) {
      const ch = rows.slice(i, i + 900), r = await c.rpc(a, 'crew_push', { business: b, rows: ch }); if (!r.ok) return fail(sy, r);
      (r.data.results || []).forEach(x => { const k = x.col + '\u0000' + x.id, mine = ch.find(y => y.col === x.col && y.id === x.id);
        delete have[x.col + ':' + x.id];   // the view brings the server's copy back (merged, trimmed), or lets it go
        if (x.result === 'rejected') { (sy.rejected || (sy.rejected = {}))[k] = x.why || 'refused'; delete dirty[k]; return; }
        const now = crewRow(sy, k); if (!now || JSON.stringify(now) === sent[k]) delete dirty[k];   // changed again meanwhile: sent next time
        if (x.result === 'held') { heldNow.push(x);   // its photos stay on this phone until they are up (the owner sees them with the change)
          if (mine && mine.data) { (mine.data.photos || []).forEach(p => { if (p && p.id) held[p.id] = Date.now(); }); if (mine.data.signatureId) held[mine.data.signatureId] = Date.now(); } }
        if (x.result === 'refused') refusedNow.push(x);
        if (x.col === 'timesheets' && mine && mine.deleted && x.result !== 'refused') dropTomb(x.col, x.id);   // sent: the marker is not needed here
        pushed++; });
    }
    // (2) the view
    const v = await crewView(c, a, sy, false); if (!v.ok) return fail(sy, v);
    const dropped = refusedNow.filter(x => !G.get(x.col, x.id));
    if (heldNow.length) setTimeout(() => G.warn(`${heldNow.length === 1 ? 'One change' : heldNow.length + ' changes'} went to the owner to check: the visit is no longer one of yours (given to someone else, or out of your days). Nothing is lost; the owner accepts or discards ${heldNow.length === 1 ? 'it' : 'them'}.`), 600);
    if (refusedNow.length) { refusedNow.forEach(x => { (sy.refused || (sy.refused = {}))[x.col + '\u0000' + x.id] = { why: x.why || '', at: Date.now() }; });
      setTimeout(() => G.warn(G.refusedText(refusedNow, dropped)), 900); }
    if (other) setTimeout(() => G.warn(`${other} change${other > 1 ? 's' : ''} made here to other records ${other > 1 ? 'were' : 'was'} not sent: crew change only their visits and their own time. The server’s copy is back.`), 1200);
    sy.lastOk = Date.now(); sy.lastError = ''; sy.lastPushed = pushed; sy.lastPulled = v.n;
    if (sy.redownload) { const why = sy.redownload; await redownload(c, a, sy);
      setTimeout(() => G.warn(why === 'role' ? `Your role is now ${G.ROLE_NAME[G.role()] || G.role()}. This phone took the business’s data again, as your role sees it.` : why === 'restore' ? 'This phone now holds the business’s books as the server has them.' : 'This phone took the business’s data again for the person now signed in.'), 300); }
    await teamNames(c, a, b, false);
    G.save(); G.bgRender();
    if (G.cleanPhotos) G.cleanPhotos().catch(() => {});
    G.photoSyncSoon(500);
    return { ok: true, pushed, pulled: sy.lastPulled };
  }
  const dropTomb = (col, rid) => { const t = G.all('tombstones').find(x => x.col === col && x.rid === rid); if (t) G.remove('tombstones', x => x === t); };
  // The view: rows this phone lacks or holds in another version replace its copies (a change made here meanwhile and newer
  // stays, and goes next time); what the view does not list leaves the phone. full: an empty phone (nothing held).
  async function crewView(c, a, sy, full) {
    const have = full ? (sy.crewHave = {}) : (sy.crewHave || (sy.crewHave = {})), base = full ? (sy.crewBase = {}) : (sy.crewBase || (sy.crewBase = {}));
    const dirty = sy.dirty || (sy.dirty = {}), ask = {};
    if (!full) { CREW_COLS.forEach(col => G.all(col).forEach(x => { const k = col + ':' + x.id; if (have[k] != null && !dirty[col + '\u0000' + x.id]) ask[k] = have[k]; }));
      if (have['settings:business'] != null) ask['settings:business'] = have['settings:business']; }
    const r = await c.rpc(a, 'crew_view', { business: sy.business, have: ask }); if (!r.ok) return r;
    const d = r.data || {}, list = new Set(d.ids || []), rows = (d.rows || []).filter(x => x && (x.col === 'settings' || CREW_COLS.includes(x.col)));
    await G.flush();
    const take = rows.filter(x => { if (x.col === 'settings') return true; const l = G.get(x.col, x.id);
      return !(dirty[x.col + '\u0000' + x.id] && l && (+l.updatedAt || 0) > (+x.updated_at || 0)); });
    const n = G.applyRemote(take.map(x => ({ col: x.col, id: x.id, data: x.data, updated_at: x.updated_at })));
    take.forEach(x => { have[x.col + ':' + x.id] = +x.updated_at || 0; if (x.col === 'visits') base[x.id] = crewPick(x.data); });
    rows.filter(x => !take.includes(x)).forEach(x => { have[x.col + ':' + x.id] = +x.updated_at || 0; });
    let gone = 0;
    CREW_COLS.forEach(col => G.all(col).slice().forEach(x => { const k = col + ':' + x.id; if (!list.has(k) && !dirty[col + '\u0000' + x.id] && G.forget(col, x.id)) gone++; }));
    Object.keys(have).forEach(k => { if (!list.has(k)) delete have[k]; });
    Object.keys(base).forEach(id => { if (!list.has('visits:' + id)) delete base[id]; });
    sy.crewWindow = { from: d.from || '', to: d.to || '', at: Date.now() };
    if (n || gone) G.save();
    await G.flush();
    return { ok: true, n: n + gone };
  }
  // What the server would not take, in words (build 8: the server's own reasons; a payment delete as before).
  const COLNAME = { customers: 'customer', properties: 'property', services: 'service', quotes: 'quote', jobs: 'job', visits: 'visit', invoices: 'invoice', payments: 'payment',
    expenses: 'expense', notes: 'note', timesheets: 'timesheet', pastInvoices: 'past invoice', pastImports: 'import', refunds: 'refund', deleted: 'Deleted items entry', allocations: 'payment use', settings: 'business settings' };
  G.refusedText = (list, dropped) => {
    const pays = list.filter(x => x.col === 'payments' && /allocation/.test(x.why || ''));
    if (pays.length && pays.length === list.length) return `${pays.length === 1 ? 'A payment' : pays.length + ' payments'} deleted here ${pays.length === 1 ? 'is' : 'are'} back: the server holds money on invoices for ${pays.length === 1 ? 'it' : 'them'} that this phone had not seen. Check and delete again if still wrong.`;
    const whys = [...new Set(list.map(x => `${COLNAME[x.col] || x.col}: ${String(x.why || 'a rule on the server').replace(/^fresh code needed: /, '')}`))];
    return `The server did not take ${list.length} change${list.length > 1 ? 's' : ''} (${whys.slice(0, 3).join('; ')}${whys.length > 3 ? '; …' : ''}).`
      + (dropped.length ? ` ${dropped.length === 1 ? 'One new record was' : dropped.length + ' new records were'} taken off this phone, as the server does not hold ${dropped.length === 1 ? 'it' : 'them'}.` : '')
      + (dropped.length < list.length ? ' The server’s copy is back on this phone.' : '');
  };

  // Starting sync on this phone (login-first, stage L1, owner's rule 3 Dec 2026): sign-in starts from the business on the
  // server. Whatever the server holds for this login is what this phone holds: anything the phone held from outside a login
  // is replaced, with no merging and no question (an empty server: a new business, the phone starts empty too). Nothing on
  // the phone changes until the server has answered, so with no signal the phone is left as it was and this is tried again
  // by itself (on opening, on coming back, when the signal returns). A crew login takes only its own visits (crew_view), as
  // before. The first upload (phone books → an empty server, build 4) is parked: kept, no longer offered.
  const firstMember = a => (a.memberships || []).find(x => !x.needs_two_factor || a.aal === 'aal2');
  let starting = null;
  G.syncStart = () => { if (!starting) starting = start().finally(() => { starting = null; }); return starting; };
  async function start() {
    const a = P().auth; if (!a || !a.access || a.pending) return { ok: false, error: 'Sign in first.' };
    const m = firstMember(a);
    if (!m) return { ok: false, why: 'nomember', error: 'This account is not linked to a business on the server yet.' };
    if (G.syncOn() && P().sync.business === m.business_id) return G.syncNow();
    const r = await cli().memberships(a); if (!r.ok) return { ok: false, why: 'unreachable', error: r.status === 0 ? 'No signal. The business’s books come down when there is signal.' : r.error };
    if (Array.isArray(r.data)) { a.memberships = r.data; if (!r.data.some(x => x.business_id === m.business_id)) return { ok: false, why: 'nomember', error: 'This account is not a member of the business on the server any more.' }; }
    // The server answered: what this phone held goes (records and photos, the logo too), then the server's copy comes down.
    await G.replaceAll({ version: 3, settings: {} });
    P().sync = { on: true, business: m.business_id, businessName: m.business_name || '', seq: 0, dirty: {}, startedAt: Date.now() };
    P().firstUpload = null; P().photoSync = null; P().team = null; P().held = null;
    G.setMe(m, a);
    G.save(); await G.flush(); await G.photosErase().catch(() => {}); await G.photoDel('logo').catch(() => {});
    return G.syncNow();
  }
  // Signed in with the books not started yet (no signal at sign-in, or a phone from before login-first): tried again by itself.
  G.signedIn = () => { const a = P().auth; return !!(P().server && a && a.access && !a.pending); };
  // The sign-in page shows until a sign-in is remembered, and also for an account in no business yet (it says so there).
  G.gateOn = () => { if (G.WEB) return false; if (!G.signedIn()) return true; const ms = P().auth.memberships; return Array.isArray(ms) && !ms.length; };
  G.startPending = () => G.signedIn() && !G.syncOn() && !!firstMember(P().auth);
  G.startLater = ms => { if (G.WEB || !G.startPending()) return; clearTimeout(G._startTimer); G._startTimer = setTimeout(() => { if (G.startPending()) G.syncStart().then(r => { if (r && r.ok) G.render(); }).catch(() => {}); }, ms || 3000); };

  // ---- Step 2 build 4: the first upload (owner's decision 25 Nov 2026) ----
  // The phone's books become the server's starting books: (1) checks that change nothing (signed in, signal, the
  // server empty or holding only this phone's unfinished upload, nothing the server's money rules would change);
  // (2) an encrypted backup, read back and opened again with the password, as the safety net; (3) every record
  // and the business settings pushed (900 rows or ~1 MB a push); (4) the server's number counters brought up to
  // this phone's next numbers; (5) everything read back from the server and compared with this phone: every
  // record field by field and every figure (G.figures, worked out on the server's copy with the app's own code);
  // (6) sync turns on only if all of it matches. Anything else: sync stays off, this phone is unchanged, and the
  // owner sees what differs. Delete markers are not sent: other phones start empty and download.
  const UPLOAD_COLS = ['customers', 'properties', 'services', 'quotes', 'jobs', 'visits', 'invoices', 'expenses', 'notes', 'timesheets', 'pastInvoices', 'pastImports', 'refunds', 'deleted', 'payments', 'allocations',
    'leads', 'leadEvents'];   // leads (019): a first upload onto a server without 019 names them as not taken
  const FIG_LABEL = k => { const [w, id] = k.split(' '), x = id && G.get(w + 's', id);
    return w === 'invoice' && x ? 'Invoice ' + G.docNo(x) + ' · ' + G.customer(x.customerId).name : w === 'quote' && x ? 'Quote ' + G.docNo(x) : w === 'customer' && x ? x.name : w === 'payment' && x ? 'Payment ' + G.money(x.amount) + ' · ' + G.customer(x.customerId).name + ' · ' + G.fmtDateY(x.date) : k; };
  G.uploadState = null;
  const step = (n, text) => { G.uploadState = { n, text, at: Date.now() }; try { G.render(); } catch (e) { /* not on screen */ } };
  G.firstUpload = async () => {
    if (G.uploadBusy) return { ok: false, error: 'The first upload is already running.' };
    G.uploadBusy = true;
    try { return await upload(); } catch (e) { return { ok: false, error: 'The first upload stopped: ' + (e && e.message || e) + '. Sync is still off; nothing on this phone changed. Try again.' }; }
    finally { G.uploadBusy = false; G.uploadState = null; try { G.render(); } catch (e) { /* ignore */ } }
  };
  async function upload() {
    // (1) checks
    step(1, 'Checking…');
    if (G.syncOn()) return { ok: false, error: 'Sync is already on.' };
    if (G.refreshSignIn) await G.refreshSignIn();
    const a = P().auth; if (!a || !a.access || a.pending || a.expired) return { ok: false, error: 'Sign in first.' };
    const m = firstMember(a); if (!m) return { ok: false, error: 'This account is not linked to a business on the server yet.' };
    if (m.role !== 'owner') return { ok: false, error: 'Only the owner uploads a phone’s books as the server’s starting books.' };
    if (!G.hasBusinessData()) return { ok: false, error: 'This phone holds no business data to upload.' };
    const c = cli(), b = m.business_id;
    let fu = P().firstUpload; if (fu && (fu.business !== b || fu.done)) fu = null;
    const probe = await c.rpc(a, 'pull', { business: b, after_seq: 0, max: 1 }); if (!probe.ok) return { ok: false, error: probe.status === 0 ? 'No signal. The first upload needs signal from start to end.' : probe.error };
    if (!(probe.data.rows || []).length) fu = null;   // an empty server (a new business, or emptied after a try): start over
    if ((probe.data.rows || []).length && !fu) return { ok: false, why: 'both', error: 'The server already holds business data, so this phone’s books cannot be its starting books (two sets of books are never mixed). The server’s books are the ones this phone takes when it signs in.' };
    await G.flush();
    const bad = [];
    G.all('payments').forEach(p => { const over = G.r2(G.allocated(p.id) - (p.voided ? 0 : +p.amount || 0)); if (over > 0.004) bad.push(`Payment ${G.money(p.amount)} · ${G.customer(p.customerId).name} · ${G.fmtDateY(p.date)} is used ${G.money(over)} past its amount`); });
    UPLOAD_COLS.forEach(col => { const ids = new Set(); G.all(col).forEach(x => { const id = String(x.id || ''); if (!id || id.length > 200) bad.push(`A record in ${col} has no usable id`); else if (ids.has(id)) bad.push(`Two records in ${col} share the id ${id}`); ids.add(id); }); });
    // 018: the server keeps one number per document, unique per kind — a second document with a number another holds is refused
    ['invoices', 'quotes', 'jobs'].forEach(col => { const seen = new Set(); G.all(col).forEach(x => { const n = +x.num || 0; if (n < 1) return;
      if (seen.has(n)) bad.push(`Two ${col} share the number #${n}`); seen.add(n); }); });
    const extra = Object.keys(G.db()).filter(k => Array.isArray(G.db()[k]) && k !== 'tombstones' && !UPLOAD_COLS.includes(k));
    if (extra.length) bad.push('Records the upload does not know: ' + extra.join(', '));
    if (bad.length) return { ok: false, why: 'check', error: 'Not uploaded: the server would not hold these the same way. ' + bad.slice(0, 5).join('; ') + (bad.length > 5 ? ` (and ${bad.length - 5} more)` : '') + '. Nothing was sent.', problems: bad };
    // (2) the safety net: an encrypted backup, read back and opened again
    const pass = P().backupPass;
    if (!pass) return { ok: false, why: 'needPass', error: 'Set a backup password first: the first upload starts with an encrypted backup.' };
    step(2, 'Saving an encrypted backup…');
    const plain = await G.exportData(false), locked = await G.encrypt(plain, pass);
    if (await G.decrypt(locked, pass) !== plain) return { ok: false, error: 'The backup could not be opened again with your backup password. Nothing was sent.' };
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, ''), name = `garuda-crm-before-first-upload-${stamp}-locked.json`;
    let where = '';
    const N = G.native();
    if (N && N.Filesystem) {
      for (const dir of ['DOCUMENTS', 'DATA']) { try { await N.Filesystem.writeFile({ path: 'GarudaCRM/' + name, data: locked, directory: dir, encoding: 'utf8', recursive: true });
        const back = await N.Filesystem.readFile({ path: 'GarudaCRM/' + name, directory: dir, encoding: 'utf8' });
        if (back && back.data === locked) { where = dir === 'DOCUMENTS' ? 'Documents/GarudaCRM' : 'app storage'; break; } } catch (e) { /* next place */ } }
      if (!where) return { ok: false, error: 'The backup could not be saved and read back on this phone. Nothing was sent.' };
    } else { await G.saveFile(name, locked, 'application/json'); where = 'Downloads'; }   // the web build: a download
    fu = P().firstUpload = Object.assign(fu || { business: b, startedAt: Date.now(), counters: {} }, { backup: { at: Date.now(), name, where, bytes: locked.length } });
    G.save(); await G.flush();
    // (3) every record and the business settings
    step(3, 'Uploading…');
    const rows = [];
    UPLOAD_COLS.forEach(col => G.all(col).forEach(x => rows.push({ col, id: String(x.id), data: JSON.parse(JSON.stringify(x)), updated_at: Math.round(+x.updatedAt || +x.createdAt || 1), updated_by: x.updatedBy || x.by || '' })));
    const S = G.db().settings;
    rows.push({ col: 'settings', id: 'business', data: businessSettings(), updated_at: Math.round(+S.updatedAt || Date.now()), updated_by: S.updatedBy || '' });
    const chunks = []; let cur = [], size = 0;
    rows.forEach(r => { const n = JSON.stringify(r).length; if (cur.length && (cur.length >= 900 || size + n > 1000000)) { chunks.push(cur); cur = []; size = 0; } cur.push(r); size += n; });
    if (cur.length) chunks.push(cur);
    const notTaken = [], reversed = [];
    for (let i = 0; i < chunks.length; i++) {
      step(3, `Uploading… ${Math.round(100 * i / chunks.length)}%`);
      const r = await c.rpc(a, 'push', { business: b, rows: chunks[i] });
      if (!r.ok) return { ok: false, error: (r.status === 0 ? 'The signal dropped during the upload.' : 'The server stopped the upload: ' + r.error) + ' Sync is still off; nothing on this phone changed. Continue the first upload when there is signal.' };
      (r.data.results || []).forEach(x => { if (x.result === 'rejected' || x.result === 'refused') notTaken.push(`${x.col} ${x.id}: ${x.why || x.result}`); });
      (r.data.reversed || []).forEach(x => reversed.push(x));
    }
    fu.uploadedAt = Date.now(); fu.rows = rows.length; G.save();
    if (notTaken.length || reversed.length) { fu.lastCheck = { at: Date.now(), notTaken: notTaken.slice(0, 50), reversed: reversed.length };
      G.save(); return { ok: false, why: 'mismatch', error: `The server did not take ${notTaken.length ? notTaken.length + ' record' + (notTaken.length > 1 ? 's' : '') + ' as sent' : ''}${notTaken.length && reversed.length ? ' and ' : ''}${reversed.length ? 'took back money used twice' : ''}. Sync stays off. Nothing on this phone changed; the backup is in ${where}.`, notTaken, reversed }; }
    // (4) the server's next numbers: never below this phone's (numbers skipped or deleted here stay unused)
    step(4, 'Setting the next numbers…');
    for (const kind of ['invoices', 'quotes', 'jobs']) {
      const key = G.NUMBER_KEY[kind], used = G.all(kind).reduce((mx, x) => Math.max(mx, +x.num || 0), 0), want = Math.max(+S[key] || 0, used + 1) - 1;
      let got = +fu.counters[kind] || used, n = 0;
      while (got < want) { if (++n > 2000) return { ok: false, error: `The next ${kind.slice(0, -1)} number (${want + 1}) is too far above the highest one in use (${used}) to set from the phone. Sync stays off.` };
        const r = await c.rpc(a, 'issue_number', { business: b, kind }); if (!r.ok) return { ok: false, error: (r.status === 0 ? 'The signal dropped.' : r.error) + ' Sync is still off. Continue the first upload when there is signal.' };
        got = +r.data; fu.counters[kind] = got; }
      fu.counters[kind] = Math.max(got, used);
    }
    G.save();
    // (5) read everything back and compare
    step(5, 'Comparing every figure…');
    const all = []; let seq = 0, more = true;
    while (more) { const r = await c.rpc(a, 'pull', { business: b, after_seq: seq, max: 1000 }); if (!r.ok) return { ok: false, error: (r.status === 0 ? 'The signal dropped while reading back.' : r.error) + ' Sync is still off. Continue the first upload when there is signal.' };
      (r.data.rows || []).forEach(x => all.push(x)); seq = +r.data.last || seq; more = !!r.data.more && (r.data.rows || []).length > 0; }
    await G.flush();
    const live = new Map(); let srvSettings = null;
    all.forEach(x => { if (x.col === 'settings') { if (!x.deleted) srvSettings = x.data; return; } const k = x.col + '\u0000' + x.id; if (x.deleted) live.delete(k); else live.set(k, x); });
    const diffs = [], diff = (what, phone, server) => { diffs.push({ what, phone, server }); };
    let records = 0;
    UPLOAD_COLS.forEach(col => G.all(col).forEach(x => { records++; const k = col + '\u0000' + x.id, sv = live.get(k);
      if (!sv) diff(`${col} ${x.id}`, 'on this phone', 'missing on the server');
      else if (G.canon(sv.data) !== G.canon(x)) diff(`${col} ${x.id}`, 'this phone’s copy', 'a different copy on the server');
      live.delete(k); }));
    live.forEach((x, k) => diff(`${x.col} ${x.id}`, 'not on this phone', 'on the server'));
    if (!srvSettings || G.canon(srvSettings) !== G.canon(businessSettings())) diff('business settings', 'this phone’s', srvSettings ? 'different on the server' : 'missing on the server');
    const mine = G.figures(), theirs = G.withData(G.booksFrom(all.filter(x => x.col !== 'settings'), srvSettings || {}), G.figures);
    const keys = new Set(Object.keys(mine).concat(Object.keys(theirs)));
    keys.forEach(k => { if (mine[k] !== theirs[k]) diff(FIG_LABEL(k), mine[k] == null ? '—' : String(mine[k]), theirs[k] == null ? '—' : String(theirs[k])); });
    fu.lastCheck = { at: Date.now(), records, figures: keys.size, differences: diffs.length, first: diffs.slice(0, 20) };
    if (diffs.length) { G.save(); return { ok: false, why: 'mismatch', error: `${diffs.length} difference${diffs.length > 1 ? 's' : ''} between this phone and the server, so sync stays off. Nothing on this phone changed; the backup is in ${where}.`, diffs, records, figures: keys.size }; }
    // (6) all the same: sync on, from the cursor just read
    fu.done = Date.now(); fu.records = records; fu.figures = keys.size;
    P().sync = { on: true, business: b, businessName: m.business_name || '', seq, dirty: {}, startedAt: Date.now(), firstUploadAt: fu.done };
    G.setMe(m, a);
    G.save(); await G.flush();
    step(6, 'Sync on');
    const first = await G.syncNow();
    return { ok: true, records, figures: keys.size, where, backup: name, first };
  }
  // ---- Step 2 build 5: photos (owner's plan 25 Nov 2026) ----
  // Photos stay out of the records (a record holds only the photo's id). With sync on they go to the server's private
  // bucket as '<business id>/<photo id>' (migration 006: only signed-in members of that business reach them). Here:
  // - uploads run in the background after each records sync, never before it and never holding it up: every photo a
  //   record points to that the server does not have yet from this phone — which is also the backfill of photos taken
  //   before sync was on (the first upload left them behind on purpose) — at most 20 a round, the rest next round;
  // - a phone that does not hold a photo fetches it when a screen or a PDF needs it, and keeps working without it
  //   (a grey card "Photo on the server · shows with signal");
  // - a photo deleted on this phone, or erased by Remove for good, is deleted on the server too (queued until signal);
  // - the logo is a business setting: each new logo is a new file 'logo-<rev>' (settings.logoRev travels with the
  //   business settings), fetched by the other phones.
  // A photo is never changed once taken, so there is nothing to merge: a file "already there" counts as uploaded.
  const PH = () => { const x = P().photoSync || (P().photoSync = {}); ['up', 'del', 'bad'].forEach(k => { if (!x[k]) x[k] = {}; }); return x; };
  const fileName = id => SY().business + '/' + id;
  const OK_NAME = /^[A-Za-z0-9_-]{1,120}$/;
  const tried = new Map();   // photo name → when the server last said it does not have it (this start)
  G.photosGone = ids => { const ph = PH(); (ids || []).forEach(id => { if (!id || id === 'logo') return; G.photoDel(id).catch(() => {}); if (G.syncOn() || ph.up[id]) ph.del[id] = Date.now(); delete ph.up[id]; }); G.save(); G.photoSyncSoon(1500); };
  G.logoSet = has => { const S = G.db().settings, ph = PH(), old = S.logoRev;
    if (old && (G.syncOn() || ph.up['logo-' + old])) ph.del['logo-' + old] = Date.now();
    if (old) delete ph.up['logo-' + old];
    S.logoRev = has ? G.uid() : ''; ph.logoHave = S.logoRev; G.photoSyncSoon(1500); };
  const inflight = new Map();   // the same photo asked for twice at once (two screens) is fetched once
  G.photoFetch = id => { if (!inflight.has(id)) inflight.set(id, fetchOne(id).finally(() => inflight.delete(id))); return inflight.get(id); };
  async function fetchOne(id) {
    if (!G.syncOn() || !id) return null;
    const S = G.db().settings, logo = id === 'logo', name = logo ? (S.hasLogo && S.logoRev ? 'logo-' + S.logoRev : '') : id;
    if (!name || !OK_NAME.test(name) || PH().del[name] || (tried.has(name) && Date.now() - tried.get(name) < 60000)) return null;
    const a = P().auth; if (!a || !a.access || a.expired) return null;
    const r = await cli().getFile(a, 'photos', fileName(name));
    if (!r.ok || !r.blob) { if (r.missing) tried.set(name, Date.now()); return null; }   // not uploaded yet: ask again in a minute; no signal: next time it is shown
    if (!logo && !G.photoRefs().has(id)) return null;   // erased or deleted meanwhile: not kept
    await G.photoPut(id, r.blob, true); PH().up[name] = 1; if (logo) { PH().logoHave = S.logoRev; G.logoChanged && G.logoChanged(); }
    G.save(); return r.blob; }
  let photoRunning = null, photoTimer = null;
  G.photoSyncSoon = ms => { if (!G.syncOn()) return; clearTimeout(photoTimer); photoTimer = setTimeout(() => { G.photoSyncNow().catch(() => {}); }, ms || 1000); };
  G.photoSyncNow = () => { if (photoRunning) return photoRunning; photoRunning = photoRound().finally(() => { photoRunning = null; }); return photoRunning; };
  // What is still to upload from this phone (records point to it, this phone holds it, the server does not have it).
  G.photosWaiting = async () => { if (!G.syncOn()) return 0; const ph = PH(), keys = new Set(await G.photoKeys()), refs = G.photoRefs(); let n = 0;
    refs.forEach(id => { if (keys.has(id) && !ph.up[id] && !ph.bad[id] && !ph.del[id]) n++; }); const S = G.db().settings; if (S.hasLogo && keys.has('logo') && !(S.logoRev && ph.up['logo-' + S.logoRev])) n++; return n; };
  async function photoRound() {
    if (!G.syncOn()) return { ok: false };
    const a = P().auth; if (!a || !a.access || a.expired) return { ok: false };
    const c = cli(), ph = PH(), S = G.db().settings, out = { up: 0, del: 0, fetched: 0, bad: 0, left: 0 };
    const crew = G.role() === 'crew', held = (P().sync || {}).heldPhotos || {};   // build 10: crew delete nothing on the server and have no logo
    let todo = [];
    const waiting = () => { ph.waiting = todo.filter(([, n]) => !ph.up[n] && !ph.bad[n]).length; };
    const stop = r => { waiting(); ph.lastError = r.status === 0 ? 'No signal' : (r.error || 'Photo upload failed'); ph.lastErrorAt = Date.now(); G.save(); return Object.assign(out, { ok: false, error: ph.lastError }); };
    // (1) deletes waiting (a deleted photo, Remove for good, an old logo)
    if (crew) ph.del = {};
    const dels = Object.keys(ph.del).filter(OK_NAME.test.bind(OK_NAME));
    Object.keys(ph.del).filter(k => !OK_NAME.test(k)).forEach(k => delete ph.del[k]);
    for (let i = 0; i < dels.length; i += 100) { const part = dels.slice(i, i + 100), r = await c.delFiles(a, 'photos', part.map(fileName)); if (!r.ok) return stop(r);
      part.forEach(k => { delete ph.del[k]; delete ph.up[k]; }); out.del += part.length; }
    // (2) the logo: a phone with a logo from before sync gives it a revision; the others fetch a new one; a removed one goes
    const keys = new Set(await G.photoKeys());
    if (!crew && S.hasLogo && keys.has('logo') && !S.logoRev) { S.logoRev = G.uid(); ph.logoHave = S.logoRev; G.save(); }
    if (crew) { /* no logo */ } else if (S.hasLogo && S.logoRev && ph.logoHave !== S.logoRev) { if (await G.photoFetch('logo')) out.fetched++; }
    else if (!S.hasLogo && keys.has('logo') && ph.logoHave) { await G.photoDel('logo'); ph.logoHave = ''; G.logoChanged && G.logoChanged(); }
    const t0 = Date.now();
    if (!crew && S.hasLogo && S.logoRev && ph.logoHave === S.logoRev && keys.has('logo') && !ph.up['logo-' + S.logoRev]) todo.push(['logo', 'logo-' + S.logoRev]);
    // Crew: only photos the server already knows (named by its copy of their visit, or by a change held for the owner): the
    // storage rule takes no other file, so one taken since the last records sync waits for the next round.
    // A held change names all its visit's photos: those already up, or not on this phone, are let go at once (else kept for good).
    Object.keys(held).forEach(id => { if (ph.up[id] || !keys.has(id)) delete held[id]; });
    const known = crew ? new Set(Object.keys(held)) : null;
    if (crew) Object.values((P().sync || {}).crewBase || {}).forEach(v => { (v.photos || []).forEach(p => p && p.id && known.add(p.id)); if (v.signatureId) known.add(v.signatureId); });
    G.photoRefs().forEach(id => { if (keys.has(id) && !ph.up[id] && !ph.del[id] && !ph.bad[id] && (!crew || known.has(id))) todo.push([id, id]); });
    // (3) uploads: at most 20 (or about a minute) a round; the next round carries on
    for (const [local, name] of todo) {
      if (out.up >= 20 || Date.now() - t0 > 60000) { out.left++; continue; }
      if (!OK_NAME.test(name)) { ph.bad[name] = 'a name the server does not take'; out.bad++; continue; }
      const blob = await G.photoGet(local); if (!blob) { delete held[name]; continue; }
      const r = await c.putFile(a, 'photos', fileName(name), blob);
      if (r.ok) { ph.up[name] = 1; out.up++; delete held[name]; continue; }
      if (r.status === 0 || r.status === 401 || (r.status === 403 && !crew) || r.status >= 500) return stop(r);
      // e.g. too big or not an image: kept on this phone, told on Account. Crew: a file their visits no longer name (the server's rule)
      ph.bad[name] = r.error || ('refused ' + r.status); out.bad++; delete held[name];
    }
    waiting(); ph.lastOk = Date.now(); ph.lastError = ''; G.save(); try { G.bgRender(); } catch (e) { /* not on screen */ }
    if (out.left && out.up) G.photoSyncSoon(3000);
    return Object.assign(out, { ok: true });
  }

  G.syncStop = () => { const sy = SY(); sy.on = false; G.save(); };

  // Status line for More and the Account screen.
  G.syncLine = () => { const sy = P().sync; if (!sy || !sy.on) return ''; const t = x => new Date(x).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' });
    if (sy.lastError && (!sy.lastOk || sy.lastErrorAt > sy.lastOk)) return `Not synced${sy.lastOk ? ' since ' + t(sy.lastOk) : ''} · ${sy.lastError}`;
    return sy.lastOk ? 'Synced ' + (Date.now() - sy.lastOk < 86400000 ? t(sy.lastOk) : new Date(sy.lastOk).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })) : 'Sync starting…'; };
  G.syncWaiting = () => Object.keys((P().sync || {}).dirty || {}).length;

  // When it runs by itself: on opening, on coming back, every 5 minutes while open, ~20 s after changes here.
  G.onSave.push(() => { if (G.syncOn() && G.syncWaiting()) G.syncSoon(20000); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { G.syncSoon(1500); G.startLater(1500); } });
  window.addEventListener('online', () => G.startLater(1000));
  setInterval(() => { if (!document.hidden && G.syncOn()) G.syncNow().catch(() => {}); else if (!document.hidden) G.startLater(10); }, 5 * 60000);
  G.syncOnStart = () => { if (G.syncOn()) G.syncSoon(3000); else G.startLater(3000); };
})(window.G);

/* Garuda CRM — core: storage, data model, recurring engine and all money math.
   Everything is stored on this device in IndexedDB. Nothing is sent anywhere. */
window.G = window.G || {};
(function (G) {
  'use strict';

  // ---------- small helpers ----------
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const pad = n => String(n).padStart(2, '0');
  const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const today = () => iso(new Date());
  const parse = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  const addMonths = (s, n) => { const d = parse(s), day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return iso(d); };
  const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
  const dow = s => parse(s).getDay();
  const r2 = n => Math.round((+n || 0) * 100) / 100;
  const money = n => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(+n || 0);
  // Compact money for tight spots (aging boxes, the day card): $950 · $4,210 · $14.5k · -$80
  const moneyShort = n => (n < 0 ? '-' : '') + (Math.abs(n) >= 10000 ? '$' + (Math.round(Math.abs(n) / 100) / 10).toLocaleString('en-CA') + 'k' : '$' + Math.round(Math.abs(n)).toLocaleString('en-CA'));
  const fmtDate = s => s ? parse(s).toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric' }) : '';
  const fmtDateY = s => s ? parse(s).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
  const fmtShort = s => s ? parse(s).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' }) : '';
  const fmtTime = t => { if (!t) return ''; const [H, M] = t.split(':').map(Number); return ((H + 11) % 12 + 1) + ':' + pad(M) + (H < 12 ? ' AM' : ' PM'); };
  const h = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const initials = n => (n || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
  Object.assign(G, { uid, pad, iso, today, parse, addDays, addMonths, daysBetween, dow, r2, money, moneyShort, fmtDate, fmtDateY, fmtShort, fmtTime, h, initials });
  // Item 54 (7 Dec): a count with its word — "1 visit", "2 visits" (never "1 visits").
  G.nOf = (n, one, many) => `${n} ${+n === 1 ? one : (many || one + 's')}`;

  // ---------- reference lists ----------
  const COLLECTIONS = ['customers', 'properties', 'services', 'quotes', 'jobs', 'visits', 'invoices', 'payments', 'expenses', 'notes', 'timesheets', 'pastInvoices', 'pastImports', 'refunds', 'deleted', 'tombstones', 'allocations', 'leads', 'leadEvents'];   // leads: 019 (js/leads.js)
  // Sync groundwork, build 1 (24 Nov 2026). Every record carries createdAt/by (made) and updatedAt/updatedBy
  // (last changed, stamped at save time for every record that changed — no screen has to remember). A
  // delete leaves a tombstone { col, rid, at, by } so a deleted record cannot come back from another copy.
  // Records may also carry the fields an import keys on (source, sourceKey, sourceHash: where it came from,
  // its key there, a fingerprint of the row last imported) — written by the importer (step 2), kept by all.
  G.SOURCE_FIELDS = ['source', 'sourceKey', 'sourceHash'];
  const NO_STAMP = new Set(['tombstones']);
  let A = null;   // allocation look-ups (build 2), rebuilt on next use after any change to payments or allocations
  // ---------- settings split (sync groundwork build 4, 24 Nov 2026) ----------
  // This phone's own settings live in their own record ('device' in the phone's storage): never in the
  // business data, never in a backup, never synced, and a Restore never replaces them. Business settings
  // (name, tax, terms, numbering, price list…) stay in db.settings and go everywhere. So existing code keeps
  // reading S.fsScale or G.show(), each phone key on db.settings is a forwarding property (not enumerable,
  // so never written out) to the phone record; new code can use G.phone(). PIN and backup password were
  // already phone-only (5.0.23); this adds display, maps, notifications, backup schedule, timer, Route
  // start/end and places, and who uses this phone.
  const PHONE_KEYS = ['backupPass', 'pinHash', 'pinLen', 'pinFails', 'pinLockUntil',
    'fsScale', 'show', 'monthViewStyle', 'routeMapOpen', 'addrLookup', 'arrivalNudge', 'arrivalOk',
    'notifyMorning', 'notifyTime', 'notifyOverdue', 'notifyQuotes', 'notifyReminders', 'autoBackup', 'lastAutoBackup', 'lastBackupWhere',
    'timer', 'me', 'routeStart', 'routeEnd', 'places',
    'server', 'auth', 'sync',
    'team', 'seenTeamDeletes', 'bizLat', 'bizLng', 'bizAt',
    'avoidTolls', 'road', 'person'];   // pre-replay build: the Route's "Avoid toll roads" switch, and each day's road table from Google (kept on this phone only)   // build 8: the team's names from the server, the owner's last look at the team's deletes, the business's map position (each phone looks it up); server + auth: this phone's server address, publishable key and sign-in (step 2 build 2); sync: its sync state (on, pull cursor, what changed here, last synced)
  G.PHONE_KEYS = PHONE_KEYS;
  // The marks the one-time upgrades leave in the business settings (each upgrade runs while its mark is missing). A copy of
  // the settings from the server never removes one (applyRemote). A new one-time upgrade adds its mark here.
  const UPGRADE_MARKS = ['inactiveSwept', 'phonesFixed', 'creditAskSince', 'hstOff20', 'tax7Dec', 'tomb24', 'jobDisc22', 'money24', 'depLink24', 'overpaid22'];
  G.UPGRADE_MARKS = UPGRADE_MARKS;
  const blankPhone = () => ({ pinHash: '', fsScale: 1, show: {}, addrLookup: true, notifyMorning: true, notifyTime: '07:00', notifyOverdue: true,
    notifyQuotes: true, notifyReminders: true, autoBackup: true, lastAutoBackup: '', lastBackupWhere: '' });
  let dev = blankPhone();
  G.phone = () => dev;
  // adopt: the first start after the update takes the phone's values out of the old shared settings; a
  // Restore (adopt false) drops whatever phone values an older backup carries.
  function bindPhone(S, adopt) {
    PHONE_KEYS.forEach(k => {
      const d = Object.getOwnPropertyDescriptor(S, k);
      if (d && 'value' in d) { if (adopt && d.value !== undefined) dev[k] = d.value; delete S[k]; }
      if (!d || 'value' in d) Object.defineProperty(S, k, { get: () => dev[k], set: v => { dev[k] = v; }, enumerable: false, configurable: true });
    });
    G.fixSettings(S);
  }
  G.EXPENSE_CATS = ['Fuel', 'Equipment', 'Repairs & maintenance', 'Materials & supplies', 'Dump fees', 'Vehicle', 'Insurance', 'Phone & internet', 'Advertising', 'Subcontractors', 'Wages', 'Office', 'Other'];
  G.PAY_METHODS = ['e-Transfer', 'Cash', 'Cheque', 'Credit card', 'Debit', 'PayPal', 'Other'];
  // The methods this business takes (Settings → "Payment methods you take", owner 5–7 Dec): only these are offered when a
  // payment is recorded. None chosen yet (books from before, a new business) = every method.
  G.payMethods = () => { const S = (G.db && G.db().settings) || {}, mine = Array.isArray(S.payMethods) ? G.PAY_METHODS.filter(m => S.payMethods.includes(m)) : [];
    return mine.length ? mine : G.PAY_METHODS.slice(); };
  G.LEAD_SOURCES = ['', 'Website', 'Google', 'Facebook', 'Instagram', 'Referral', 'Door hanger / flyer', 'Lawn sign', 'Repeat customer', 'Other'];
  G.PROPERTY_TYPES = ['Single family', 'Semi-detached', 'Townhouse', 'Condo', 'Multi-family', 'Commercial', 'Other'];
  G.TERMS = [['receipt', 'Due upon receipt', 0], ['net7', 'Net 7', 7], ['net14', 'Net 14', 14], ['net15', 'Net 15', 15], ['net30', 'Net 30', 30], ['net45', 'Net 45', 45], ['net60', 'Net 60', 60]];
  G.termDays = t => (G.TERMS.find(x => x[0] === t) || G.TERMS[0])[2];
  G.termLabel = t => (G.TERMS.find(x => x[0] === t) || G.TERMS[0])[1];
  G.DELIVERY = [['', 'Not set'], ['paper', 'Paper'], ['email', 'Email'], ['text', 'Text'], ['other', 'Other']];
  G.WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  // Generic software: the app ships with NO services and NO prices — users create their own.
  const SEED_SERVICES = [];
  const seedServices = () => SEED_SERVICES.map(([name, price, unit, category], i) => ({ id: uid(), name, price, unit, category, type: 'service', cost: 0, desc: '', taxable: true, sort: i }));
  // The first versions shipped a generic list; swap it for Garuda's list if it was never edited.

  function blankSettings() {
    return {
      // Generic software: a fresh install has no business details, no tax and no footer text.
      // Everything here comes from what the user types in Settings.
      bizName: '', owner: '', phone: '', email: '', address: '', website: '',
      taxLabel: 'HST', taxRate: 0, taxNo: '', nextQuote: 1001, nextInvoice: 1001, nextJob: 1, payTerm: 'net15',
      terms: '',
      quoteTerms: 'This quote is valid for 30 days.', quoteValidDays: 30,
      invoiceLines: 'per_visit', autoApplyCredit: false, hasLogo: false,
      reviewLink: '', reviewText: 'Hi [first_name], thank you for choosing [business]! If you were happy with our work, a quick Google review would mean a lot: [review_link]',
      reminderText: 'Hi [first_name], this is [business] — a friendly reminder that invoice #[invoice_number] for [balance] is due. You can pay by e-Transfer to [email]. Thank you!',
      onMyWayText: 'Hi [first_name], this is [business]. We are on our way to [address] and will arrive shortly.',
    };
  }
  function blank() {
    const d = { version: 3, settings: blankSettings() };
    COLLECTIONS.forEach(k => { d[k] = []; });
    d.services = seedServices();
    return d;
  }

  // Never allow a blank tax name or rate (a blank one made totals show "$0.00" with no label).
  // What each screen shows. Everything is on unless the owner turns it off in Settings → Display.
  G.SHOW = {
    todayActivity: ['Activity · live', 1], todayLeads: ['Leads', 1],   // Sunday pack: every Today card has its tick (Activity is on the web only)
    todayStrip: ['Week strip', 1], todayNums: ["Today's numbers", 1], todayNext: ['Next up card', 1], todayTodo: ['Needs attention', 1],
    todayJobs: ["Today's jobs", 1], todayBilling: ['To invoice', 1], todayOwing: ['Who owes me', 1], todayTomorrow: ['Tomorrow', 1], todayMonth: ['This month', 1],
    rowAddress: ['Address', 1], rowJob: ['Job title', 1], rowTime: ['Time', 1], rowTags: ['Status tags', 1],
    custUpcoming: ['Upcoming visits', 1], custDetails: ['Details table', 1],   // the stats block and Unpaid invoices left the customer page (owner, 7 Dec)
    routeMap: ['Map', 1]
  };
  G.show = k => { const v = ((db.settings || {}).show || {})[k]; return v == null ? !!(G.SHOW[k] || [])[1] : !!v; };
  // "123 Main St, Springfield, ON, A1A 1A1" → "123 Main St, Springfield"
  G.shortAddr = a => String(a || '').split(',').map(x => x.trim())
    .filter(x => x && !/^[a-z]{2}$/i.test(x) && !/^[a-z]\d[a-z]\s*\d[a-z]\d$/i.test(x) && !/^(ontario|canada)$/i.test(x))
    .slice(0, 2).join(', ');

  G.fixSettings = S => {
    delete S.mapTiles; delete S.mapBig;   // the old map's leftovers, unused (dropped with the account rule, 14 Dec)
    if (S.taxRate === '' || S.taxRate == null || isNaN(+S.taxRate)) S.taxRate = 0;
    if (!Array.isArray(S.customFields)) S.customFields = [];
    if (S.labourRate == null) S.labourRate = 0;
    if (!S.show || typeof S.show !== 'object') S.show = {};
    S.fsScale = Math.min(1, Math.max(0.85, +S.fsScale || 1));
    // Month view: 'agenda' (day numbers + counts, the day's list below) or 'dense' (names in every day).
    if (!['agenda', 'dense'].includes(S.monthViewStyle)) S.monthViewStyle = 'agenda';
    // Credit is money: from 19 Nov it is applied only when the owner taps "Apply" on the invoice.
    if (!S.creditAskSince) { S.autoApplyCredit = false; S.creditAskSince = '2026-11-19'; }
    delete S.freeInvoiceNums;   // gap-filling of invoice numbers ended 22 Nov 2026
  };

  let db = null;
  G.db = () => db;

  // ---------- IndexedDB ----------
  let idb;
  // The web version (G.WEB, set by its entry page before this file): the same stores, kept in memory only, so nothing is
  // written to the computer; the device record goes through the web layer's hook (G.webDevice: the server address in the
  // browser, the session in the tab). The app on a phone never sets G.WEB.
  const mem = {};
  const memStore = (name) => { const m = mem[name] || (mem[name] = new Map()), dv = name === 'kv' && G.webDevice;
    return { get: k => ({ result: dv && k === 'device' ? dv.get() : m.get(k) }), put: (v, k) => { if (dv && k === 'device') dv.put(v); else m.set(k, v); return { result: k }; },
      delete: k => { m.delete(k); return {}; }, getAllKeys: () => ({ result: [...m.keys()] }), getAll: () => ({ result: [...m.values()] }), clear: () => { m.clear(); return {}; } }; };
  function openIDB() {
    if (G.WEB) { idb = 'memory'; return Promise.resolve(); }
    return new Promise((res, rej) => {
      const r = indexedDB.open('garuda-crm', 3);
      r.onupgradeneeded = () => {
        const d = r.result;
        ['kv', 'photos', 'tiles', 'addrs'].forEach(n => { if (!d.objectStoreNames.contains(n)) d.createObjectStore(n); });
      };
      r.onsuccess = () => { idb = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  }
  function tx(store, mode, fn) {
    if (G.WEB) return new Promise(res => { const req = fn(memStore(store)); res(req && req.result); });
    return new Promise((res, rej) => {
      const t = idb.transaction(store, mode), s = t.objectStore(store);
      const req = fn(s);
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
    });
  }
  const freshPhotos = new Set();   // put since this start: a record may not point to it yet (cleanPhotos leaves it)
  G.photoPut = (id, blob, fromServer) => { if (!fromServer) freshPhotos.add(id); return tx('photos', 'readwrite', s => s.put(blob, id)); };   // fromServer: a copy fetched by sync, which records decide about
  G.photoGet = id => tx('photos', 'readonly', s => s.get(id));
  G.photoDel = id => tx('photos', 'readwrite', s => s.delete(id));
  G.photoKeys = () => tx('photos', 'readonly', s => s.getAllKeys());
  // Build 10: every photo on this phone except the logo, taken since this start too (a removal from the team erases them all).
  G.photosErase = async () => { freshPhotos.clear(); for (const k of await G.photoKeys()) if (k !== 'logo') await G.photoDel(k); };
  // Map squares, kept so a route seen once still draws with no signal.
  G.tilePut = (id, rec) => tx('tiles', 'readwrite', s => s.put(rec, id));
  G.tileGet = id => tx('tiles', 'readonly', s => s.get(id));
  G.tileDel = id => tx('tiles', 'readwrite', s => s.delete(id));
  G.tileAll = () => tx('tiles', 'readonly', s => s.getAll());
  G.tileClear = () => tx('tiles', 'readwrite', s => s.clear());
  // Address list for offline suggestions (public reference data loaded from a file, see map.js).
  // Device-only like the map squares: not business data, not in backups, can be loaded again.
  G.addrGet = id => tx('addrs', 'readonly', s => s.get(id));
  G.addrClear = () => tx('addrs', 'readwrite', s => s.clear());
  G.addrPutAll = rows => tx('addrs', 'readwrite', s => { s.clear(); rows.forEach(([k, v]) => s.put(v, k)); });

  // ---------- migrations ----------
  // v1: first web version (localStorage). v2: IndexedDB. v3: the current model.
  function migrateV1(old) {
    const d = { version: 2, settings: Object.assign({}, old.settings || {}) };
    COLLECTIONS.forEach(k => { d[k] = []; });
    if (Array.isArray(old.services) && old.services.length) d.services = old.services.map(s => Object.assign({ unit: 'job', taxable: true }, s));
    const propOf = {};
    (old.clients || []).forEach(c => {
      d.customers.push({ id: c.id, name: c.name, company: '', phone: c.phone || '', phone2: '', email: c.email || '', billingAddress: c.address || '', notes: c.notes || '', tags: c.tags || [], source: '', created: c.created || today() });
      if (c.address) { const p = { id: uid(), customerId: c.id, address: c.address, notes: '', created: c.created || today() }; d.properties.push(p); propOf[c.id] = p.id; }
    });
    (old.requests || []).forEach(r => d.notes.push({ id: r.id, customerId: r.clientId, date: r.created || today(), text: 'Request: ' + [r.service, r.details].filter(Boolean).join(' — ') }));
    (old.quotes || []).forEach(q => d.quotes.push({ id: q.id, num: q.num, customerId: q.clientId, propertyId: propOf[q.clientId] || '', title: q.title, items: q.items, discount: 0, notes: q.notes || '', status: q.status, created: q.created, jobId: q.jobId || '' }));
    let n = 1;
    (old.jobs || []).forEach(j => d.jobs.push({ id: j.id, num: n++, customerId: j.clientId, propertyId: propOf[j.clientId] || '', title: j.title, items: j.items, billing: 'per_visit', recurrence: j.recurrence || 'none', notes: j.notes || '', status: j.status, created: j.created, checklist: [] }));
    d.settings.nextJob = n;
    (old.visits || []).forEach(v => d.visits.push({ id: v.id, jobId: v.jobId, date: v.date, time: v.time || '', status: v.status, notes: v.notes || '', invoiceId: v.invoiceId || '', photoIds: [], checks: [] }));
    (old.invoices || []).forEach(i => {
      d.invoices.push({ id: i.id, num: i.num, customerId: i.clientId, jobIds: i.jobId ? [i.jobId] : [], items: i.items, discount: 0, issued: i.issued, due: i.due, status: i.status === 'draft' || i.status === 'void' ? i.status : 'open', notes: i.notes || '' });
      (i.payments || []).forEach(p => d.payments.push({ id: p.id, customerId: i.clientId, invoiceId: i.id, date: p.date, amount: p.amount, method: p.method, ref: '', note: '' }));
    });
    return d;
  }
  function migrateV2toV3(d) {
    // Recurring jobs: old fixed-count schedules become rules that end on the last planned visit.
    const every = { weekly: 1, biweekly: 2, every3w: 3 };
    d.jobs.forEach(j => {
      if (j.rule) return;
      const vs = d.visits.filter(v => v.jobId === j.id).sort((a, b) => a.date.localeCompare(b.date));
      const first = vs[0], last = vs[vs.length - 1], start = first ? first.date : (j.created || today());
      const rec = j.recurrence || 'none';
      j.rule = rec === 'none' ? { freq: 'none', every: 1, days: [], start, end: '', time: first ? first.time : '' }
        : rec === 'monthly' ? { freq: 'monthly', every: 1, days: [], start, end: last ? last.date : '', time: first ? first.time : '' }
          : { freq: 'weekly', every: every[rec] || 1, days: [dow(start)], start, end: last ? last.date : '', time: first ? first.time : '' };
      j.genThrough = last ? last.date : start;
      j.priority = j.priority || 'normal';
      delete j.recurrence;
    });
    d.visits.forEach(v => {
      if (!v.photos) v.photos = (v.photoIds || []).map(id => ({ id, tag: 'general' }));
      delete v.photoIds;
      if (!v.slot) v.slot = v.date;
    });
    d.customers.forEach(c => { c.payTerm = c.payTerm || ''; c.discountPct = +c.discountPct || 0; });
    d.invoices.forEach(i => { i.discountPct = +i.discountPct || 0; });
    d.quotes.forEach(q => { q.discountPct = +q.discountPct || 0; if (!q.validUntil && q.created) q.validUntil = addDays(q.created, 30); });
    d.expenses.forEach(e => { e.method = e.method || ''; });
    if (d.settings && d.settings.payDays !== undefined && !d.settings.payTerm) {
      const pd = +d.settings.payDays; d.settings.payTerm = pd <= 0 ? 'receipt' : pd <= 7 ? 'net7' : pd <= 15 ? 'net15' : pd <= 30 ? 'net30' : 'net60';
    }
    d.services.forEach((s, i) => { s.type = s.type || 'service'; s.category = s.category || ''; s.cost = +s.cost || 0; if (s.sort == null) s.sort = i; });
    d.version = 3;
    return d;
  }
  function normalize(d) {
    const b = blank();
    if (!d || typeof d !== 'object') return b;
    COLLECTIONS.forEach(k => { if (!Array.isArray(d[k])) d[k] = k === 'services' ? b.services : []; });
    d.settings = Object.assign(blankSettings(), d.settings || {});
    G.fixSettings(d.settings);
    // Some exports mark old customers "[Inactive]" in the name: keep them, but archived (out of pickers and lists).
    if (!d.settings.inactiveSwept) { (d.customers || []).forEach(c => { if (/\[\s*inactive\s*\]/i.test(c.name || '')) c.archived = true; }); d.settings.inactiveSwept = true; }
    if ((d.version || 2) < 3) migrateV2toV3(d);
    // Phone numbers to "+1" + 10 digits (text). Numbers that do not fit are left exactly as they were.
    if (!d.settings.phonesFixed) { (d.customers || []).forEach(c => { ['phone', 'phone2'].forEach(k => { if (c[k] != null && c[k] !== '') c[k] = G.phoneClean(c[k]); }); }); d.settings.phonesFixed = true; }
    COLLECTIONS.forEach(k => { if (!Array.isArray(d[k])) d[k] = []; });
    return d;
  }

  G.load = async function () {
    await openIDB();
    let d = await tx('kv', 'readonly', s => s.get('db'));
    const savedPhone = await tx('kv', 'readonly', s => s.get('device'));
    dev = Object.assign(blankPhone(), savedPhone || {});
    delete dev.mapTiles; delete dev.mapBig;   // leftovers of the old map, unused (dropped with the account rule, 14 Dec)
    if (!d) {
      let v1 = null;
      try { v1 = JSON.parse(localStorage.getItem('garudaCRM.v1')); } catch (e) { /* none */ }
      d = v1 && v1.settings ? migrateV1(v1) : blank();
    }
    db = normalize(d); bindPhone(db.settings, !savedPhone);
    rebuildIndex(); upgrades(); markSeen();
    G.topUpAll();
    await flush();
    // Replay Day 4 (owner, 10 Dec): the Optimize mark on a visit is a short fingerprint, never the start and end places'
    // coordinates (the owner's home among them). A mark written by web version 47 is turned into its fingerprint once,
    // saved and sent (crew phones send only their own fields: the office's or owner's device does it).
    // The save is the internal one (flush): the load has just saved, so G.flush() would find nothing waiting and write
    // nothing (Cosmo's audit of 11 Dec) — flush() stamps the changed records, stores them and marks them to be sent.
    if (G.role() !== 'crew' && db.visits.some(v => typeof v.optWith === 'string' && v.optWith.includes('|'))) {
      db.visits.forEach(v => { if (typeof v.optWith === 'string' && v.optWith.includes('|')) v.optWith = G.optMark(v.optWith); });
      await flush(); }
    // A payment allocated past its amount (two phones used the same credit) is fixed on load; tell the owner. Saved the same
    // way (flush), so the taking-back is stored and sent, and the owner is told once, not at every opening (11 Dec).
    const fx = G.fixOverAllocation();
    if (fx.length) { await flush(); setTimeout(() => G.warn && G.warn(`A payment was used twice (on two phones). ${G.money(fx.reduce((t, x) => t + x.amount, 0))} was taken back off invoice #${fx.map(x => (G.get('invoices', x.invoiceId) || {}).num).join(', #')}, which owes it again.`), 1500); }
  };
  function upgrades() {
    // 20 Nov: tax off by default; documents keep the rate they were made with. (Here, not only in G.load,
    // so a database started by "Erase all data" gets the flag too — B1.)
    if (!db.settings.hstOff20) {
      const was = +db.settings.taxRate || 0;
      ['invoices', 'quotes', 'jobs'].forEach(col => db[col].forEach(x => { if (x.taxRate == null) x.taxRate = was; }));
      db.settings.taxRate = 0; db.settings.hstOff20 = '2026-11-20';
    }
    // The tax model of 7 Dec 2026 (owner): a switch and a rate, no dates. A change waiting for a later "Charge from" day
    // keeps today's rate in force: a rate before it above 0 becomes the rate; none before it leaves the switch off with
    // the new rate kept for when it is turned on. The start day, the rate before and the Tax change list go.
    if (!db.settings.tax7Dec) {
      const S0 = db.settings;
      if (S0.taxFrom && S0.taxFrom > today() && +S0.taxBefore !== +S0.taxRate) { if (+S0.taxBefore > 0) S0.taxRate = +S0.taxBefore; else S0.taxOff = true; }
      delete S0.taxFrom; delete S0.taxBefore; delete S0.taxChange;
      S0.tax7Dec = '2026-12-07';
    }
    // Change stamps (build 1): a record from before has its last change = when it was made. Every load, as
    // an older backup or a Restore can bring unstamped records back.
    COLLECTIONS.forEach(k => { if (NO_STAMP.has(k)) return; db[k].forEach(x => { if (!x.updatedAt) x.updatedAt = x.createdAt || x.at || 0; if (!x.updatedBy) x.updatedBy = x.by || 'owner'; }); });
    // Delete markers for what was deleted before 24 Nov: every item in the Deleted items log not put back.
    if (!db.settings.tomb24) {
      const have = new Set(db.tombstones.map(t => t.col + ':' + t.rid));
      db.deleted.forEach(e => { if (e.restoredAt) return; Object.keys(e.items || {}).forEach(col => (e.items[col] || []).forEach(o => {
        if (!o || !o.id || have.has(col + ':' + o.id) || (db[col] || []).some(x => x.id === o.id)) return;
        db.tombstones.push({ id: uid(), col, rid: o.id, at: e.at || 0, by: e.by || 'owner' }); have.add(col + ':' + o.id); })); });
      db.settings.tomb24 = '2026-11-24';
    }
    const S = db.settings;
    // Jobs carry no tax rate (22 Nov 2026); older data stamped one on them. Every time, as an older
    // backup can bring stamped jobs back.
    db.jobs.forEach(j => { delete j.taxRate; });
    // 10. Until 22 Nov an invoice from a job used the customer's % and ignored the job's own %.
    // Give every job the discount its invoices actually used, so nothing changes for the customer;
    // a job made from a quote gets the quote's own discount back (no double discount).
    if (!S.jobDisc22) {
      db.jobs.forEach(j => {
        if (+j.discountPct) return;
        const q = j.quoteId && db.quotes.find(x => x.id === j.quoteId);
        const c = db.customers.find(x => x.id === j.customerId) || {};
        if (q && +q.discountPct && Math.abs((+j.discount || 0) - G.calc(q.items, q.discount, q.discountPct, q.discMode, 0).disc) < 0.005) {
          j.discount = +q.discount || 0; j.discountPct = +q.discountPct;
        } else if (+c.discountPct) j.discountPct = +c.discountPct;
      });
      S.jobDisc22 = '2026-11-22';
    }
    // Build 2 (24 Nov 2026): payments + allocations. Older data is converted once, after the 24 Nov repair
    // of deposit links (which reads the old shape).
    if (!S.money24) {
      if (!S.depLink24) { G.repairDepositLinks(); S.depLink24 = '2026-11-24'; }
      convertPayments(); S.money24 = '2026-11-24';
    }
    // 13. Money above an invoice's total (older data) becomes customer credit, so "Paid" is never capped.
    if (!S.overpaid22) { db.invoices.forEach(i => G.settleOverpaid(i)); S.overpaid22 = '2026-11-22'; }
    // 24 Nov: until now a split payment lost the quote it was a deposit for. Give it back, once.
    if (!S.depLink24) { G.repairDepositLinks(); S.depLink24 = '2026-11-24'; }
  }
  // (1) Pieces split off by an invoice edited below what was paid ("Overpayment on #N (invoice changed)")
  // have no link back: matched with the deposit still on invoice #N by date and method, only where the
  // match is one-to-one both ways (a whole payment moved to credit carries the same note, so two
  // candidates for one deposit are left alone). (2) Pieces of credit used on an invoice link back
  // ("from"): follow the links to the payment that has the quote. Returns how many were repaired.
  // Build 2: the old shape → payments + allocations, once. Pieces split off one payment (joined by their
  // "from" links, same customer, quote, opening and released marks) fold back into that one payment; every
  // piece that sat on an invoice becomes an allocation of its amount, of the kind the old rules gave it, at
  // the time it was applied. Pieces with no link (older "Overpayment on #N (invoice changed)" splits, an
  // overpayment recorded as its own payment) stay payments of their own: no figure changes either way.
  function convertPayments() {
    const P = db.payments; if (!P.some(p => LEGACY.some(k => k in p))) return 0;
    const byId = new Map(P.map(p => [p.id, p]));
    const same = (a, b) => a.customerId === b.customerId && (a.quoteId || '') === (b.quoteId || '') && !!a.opening === !!b.opening && !!a.released === !!b.released;
    const rootOf = p => { let o = p, k = 0; while (o.from && byId.has(o.from) && same(byId.get(o.from), p) && k++ < 50) o = byId.get(o.from); return o; };
    const groups = new Map(); P.forEach(p => push(groups, rootOf(p).id, p));
    const pays = [], allocs = [];
    groups.forEach((list, rootId) => {
      const root = byId.get(rootId), pay = Object.assign({}, root, { amount: r2(list.reduce((t, x) => t + (+x.amount || 0), 0)) });
      LEGACY.forEach(k => { delete pay[k]; });
      list.forEach(m => { if (!m.invoiceId) return;
        const at = m.appliedAt || m.createdAt || 0;
        allocs.push({ id: uid(), paymentId: pay.id, customerId: pay.customerId, invoiceId: m.invoiceId, amount: r2(+m.amount || 0), kind: oldKind(m), at,
          createdAt: m.createdAt || at, by: m.by || 'owner', updatedAt: m.updatedAt || m.createdAt || at, updatedBy: m.updatedBy || m.by || 'owner', piece: m.id }); });
      pays.push(pay);
    });
    db.payments = pays; db.allocations = db.allocations.concat(allocs); rebuildIndex();
    return allocs.length;
  }
  G.repairDepositLinks = () => {
    let n = 0; const P = db.payments, byId = new Map(P.map(p => [p.id, p]));
    const piece = /^Overpayment on #(\d+) \(invoice changed\)$/;
    const loose = P.filter(p => !p.quoteId && piece.test(p.note || ''));
    const depsFor = x => { const num = +piece.exec(x.note)[1], inv = db.invoices.find(i => +i.num === num && i.customerId === x.customerId);
      return inv ? P.filter(d => d.invoiceId === inv.id && d.quoteId && d.deposit && d.date === x.date && d.method === x.method) : []; };
    loose.forEach(x => {
      const ds = depsFor(x); if (ds.length !== 1) return;
      const rivals = loose.filter(y => y !== x && y.note === x.note && y.customerId === x.customerId && y.date === x.date && y.method === x.method);
      if (rivals.length) return;
      x.quoteId = ds[0].quoteId; n++;
    });
    P.filter(p => !p.quoteId && p.from).forEach(p => {
      let o = byId.get(p.from), k = 0;
      while (o && !o.quoteId && o.from && k++ < 20) o = byId.get(o.from);
      if (o && o.quoteId) { p.quoteId = o.quoteId; n++; }
    });
    return n;
  };

  let saveTimer = null;
  // How each record looked at the last save, without its own stamps. A record whose look changed (or that is
  // new) gets updatedAt / updatedBy now. Upgrades and a Restore are not stamped (markSeen after them).
  let seen = new Map();
  const look = x => { const o = Object.assign({}, x); delete o.updatedAt; delete o.updatedBy; return JSON.stringify(o); };
  // Step 2 build 3: with sync on, every record stamped here (and the business settings) is also noted as
  // changed on this phone (dev.sync.dirty), which is what the next sync sends. Records a sync brings in are
  // taken in with markSeen(false), so they are never stamped or sent back as this phone's changes.
  // Rows from the server (sync build 3) taken in as they are: a newer local change not yet sent is kept (it is
  // sent next and the server decides); a delete removes the record and leaves a marker; nothing is stamped.
  // Item 10 of the 67-item check (7 Dec): a record from the server is put into the one already here, in place, never as
  // a new object. A screen or a question that holds a record ("Cancel this job?") then still holds the record in the books
  // when a sync lands while it waits — before, the change went onto a copy no longer in the books and was lost.
  const putInPlace = (col, i, rec) => { const cur = db[col][i];
    if (!cur || typeof cur !== 'object') { db[col][i] = rec; return; }
    Object.keys(cur).forEach(k => { if (!(k in rec)) delete cur[k]; }); Object.assign(cur, rec); };
  G.applyRemote = rows => {
    const dirty = (dev.sync && dev.sync.dirty) || {}; let n = 0;
    (rows || []).forEach(r => {
      const col = r.col, k = col + '\u0000' + r.id, at = +r.updated_at || 0;
      if (col === 'tombstones') return;
      if (col === 'settings') {
        if (r.deleted || !r.data) return;
        if (dirty[k] && (+db.settings.updatedAt || 0) > at) return;   // a newer change here, not sent yet, still wins
        // The server's business settings replace this device's in full (the owner's decision of 8 Dec): a key its copy does
        // not have is removed here too — three switches are turned by removing a key (the tax back on, every payment method,
        // the Maps back on), and key by key they stayed as they were on a device that had them. Kept: this phone's own keys
        // (PHONE_KEYS: not business settings) and the marks of the one-time upgrades (UPGRADE_MARKS: removed, an upgrade would
        // run again at the next start). A default missing from the copy (an older app's) is filled in, as at load.
        Object.keys(db.settings).forEach(x => { if (!(x in r.data) && !PHONE_KEYS.includes(x) && !UPGRADE_MARKS.includes(x)) delete db.settings[x]; });
        Object.keys(r.data).forEach(x => { if (!PHONE_KEYS.includes(x)) db.settings[x] = r.data[x]; });
        const B = blankSettings(); Object.keys(B).forEach(x => { if (!(x in db.settings) && !PHONE_KEYS.includes(x)) db.settings[x] = B[x]; });
        if (!Array.isArray(db.settings.customFields)) db.settings.customFields = [];
        delete dirty[k]; n++; return;
      }
      if (!Array.isArray(db[col])) return;
      const i = db[col].findIndex(x => x.id === r.id), local = i >= 0 ? db[col][i] : null;
      if (dirty[k]) { const mine = local ? +local.updatedAt || 0 : +((db.tombstones.find(t => t.col === col && t.rid === r.id) || {}).at) || 0; if (mine > at) return; }
      // Build 10 fix (015): a newer server copy of a visit with a change waiting here takes that change on top of it, field by
      // field, as the server would — so an older change to a field nobody else touched is not lost before it is sent.
      if (col === 'visits' && dirty[k] && local && !r.deleted && r.data && dev.sync && (dev.sync.visitBase || {})[r.id] && G.rebaseVisit(local, dev.sync.visitBase[r.id], r.data, i)) { n++; return; }
      if (r.deleted) {
        if (i >= 0) db[col].splice(i, 1);
        if (!db.tombstones.some(t => t.col === col && t.rid === r.id)) db.tombstones.push({ id: uid(), col, rid: r.id, at: at || Date.now(), by: r.updated_by || '' });
      } else {
        db.tombstones = db.tombstones.filter(t => !(t.col === col && t.rid === r.id));
        const rec = JSON.parse(JSON.stringify(r.data)); if (i >= 0) putInPlace(col, i, rec); else db[col].push(rec);
      }
      delete dirty[k]; n++;
      if (col === 'visits' && dev.sync && dev.sync.visitBase) delete dev.sync.visitBase[r.id];   // the server's copy: nothing waits on it
    });
    if (n) { rebuildIndex(); markSeen(false); }
    return n;
  };
  // The phone's waiting change to a visit (what differs from base, the copy it was made from) put on top of the server's
  // newer copy: a field the server still holds as base had it takes the phone's value; a field the server changed too keeps
  // the server's (newer); photos, ticks and the crew list as sets. The server's copy becomes the new base. Returns true when
  // it handled the row (the change still waits, or nothing of it is left).
  const SETF = { photos: true, checks: false, crew: false };
  const hasF = (o, f) => !!o && Object.prototype.hasOwnProperty.call(o, f) && o[f] !== undefined;
  G.setMerge = (cur, base, inc, byId) => { const key = e => byId ? (e && e.id != null ? String(e.id) : null) : JSON.stringify(e), arr = a => Array.isArray(a) ? a : [];
    const kb = new Set(arr(base).map(key)), ki = new Set(arr(inc).map(key).filter(x => x != null)), gone = new Set([...kb].filter(x => !ki.has(x)));
    const kc = new Set(arr(cur).map(key).filter(x => x != null)), out = arr(cur).filter(e => { const x = key(e); return x == null || !gone.has(x); }), seen = new Set();
    arr(inc).forEach(e => { const x = key(e); if (x == null || kb.has(x) || kc.has(x) || seen.has(x)) return; seen.add(x); out.push(e); });
    return out; };
  G.rebaseVisit = (local, base, srv, i) => {
    const s = JSON.parse(JSON.stringify(srv)), out = JSON.parse(JSON.stringify(s)); let left = 0;
    new Set(Object.keys(local).concat(Object.keys(base))).forEach(f => {
      if (f === 'id' || f === 'updatedAt' || f === 'updatedBy' || f === 'by') return;
      const same = (a, b, x) => hasF(a, x) === hasF(b, x) && (!hasF(a, x) || G.canon(a[x]) === G.canon(b[x]));
      if (same(local, base, f)) return;                               // not changed here
      if (f in SETF && hasF(local, f)) { const v = G.setMerge(s[f], base[f], local[f], SETF[f]);   // (a set removed whole, e.g. the crew list: below)
        if (G.canon(v) !== G.canon(Array.isArray(s[f]) ? s[f] : []) || (f === 'crew' && !hasF(s, f))) { out[f] = v; left++; } return; }
      if (!same(s, base, f)) return;                                  // changed on the server too: the server's (newer) stands
      if (hasF(local, f)) out[f] = JSON.parse(JSON.stringify(local[f])); else delete out[f];
      left++; });
    if (left) { out.updatedAt = local.updatedAt; out.updatedBy = local.updatedBy; dev.sync.visitBase[local.id] = s; }
    else { delete dev.sync.dirty['visits\u0000' + local.id]; delete dev.sync.visitBase[local.id]; }
    db.tombstones = db.tombstones.filter(t => !(t.col === 'visits' && t.rid === local.id));
    putInPlace('visits', i, out); return true; };
  G.dirtyMark = (col, id) => { const sy = dev.sync; if (sy && sy.on) (sy.dirty || (sy.dirty = {}))[col + '\u0000' + id] = 1; };
  let seenSettings = '';
  const settingsLook = () => { const o = Object.assign({}, db.settings); delete o.updatedAt; delete o.updatedBy; return JSON.stringify(o); };
  // Build 10 fix (015): a visit is sent as a patch against the copy it was changed from. That copy (the visit as last saved
  // here before its first change waiting to be sent — the server's, as last taken) is kept as its base (dev.sync.visitBase)
  // until the change is sent; a crew phone has its own (sync.crewBase).
  function markSeen(stamp) {
    const next = new Map(), now = Date.now(), who = stamp ? G.userId() : '', sy = dev.sync;
    const keepBase = !!(stamp && sy && sy.on && G.role() !== 'crew');
    COLLECTIONS.forEach(k => { if (NO_STAMP.has(k)) return; db[k].forEach(x => { const key = k + ':' + x.id, l = look(x);
      if (stamp && seen.get(key) !== l) {
        if (keepBase && k === 'visits' && seen.has(key) && !(sy.dirty || {})['visits\u0000' + x.id]) (sy.visitBase || (sy.visitBase = {}))[x.id] = JSON.parse(seen.get(key));
        x.updatedAt = now; x.updatedBy = who; G.dirtyMark(k, x.id); }
      next.set(key, l); }); });
    seen = next;
    const sl = settingsLook(); if (stamp && sl !== seenSettings) { db.settings.updatedAt = now; db.settings.updatedBy = who; G.dirtyMark('settings', 'business'); } seenSettings = sl;
  }
  G.markSeen = markSeen;
  G.onFlush = [];   // runs as each save is written, with the records' stamps (the person's own settings are stamped there: sync.js)
  function flush() { clearTimeout(saveTimer); saveTimer = null; markSeen(true); G.onFlush.forEach(f => { try { f(); } catch (e) { /* ignore */ } }); return tx('kv', 'readwrite', s => { s.put(dev, 'device'); return s.put(db, 'db'); }); }
  G.onSave = [];
  G.save = function () {
    rebuildIndex();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { flush().catch(e => G.toast && G.warn('Save failed: ' + e.message)); G.onSave.forEach(f => { try { f(); } catch (e) { /* ignore */ } }); }, 150);
  };
  G.flush = () => saveTimer ? flush() : Promise.resolve();
  G.replaceAll = async d => { db = normalize(d); bindPhone(db.settings, false); rebuildIndex(); upgrades(); markSeen(); G.topUpAll(); await flush(); };
  // B1 (24 Nov): the blank database gets every one-time upgrade marked done (they are for older data), so
  // nothing entered after "Erase all data" is changed by them at the next start.
  G.resetAll = async () => { dev = blankPhone(); db = normalize(blank()); bindPhone(db.settings, false); rebuildIndex(); upgrades(); markSeen(); await flush(); await tx('photos', 'readwrite', s => s.clear()); await G.tileClear(); await G.addrClear(); if (G.addrDrop) G.addrDrop(); };

  // Undo: snapshot before a risky change, restore on "Undo".
  // A copy of all business data, for tests and tools only. The app's Undo no longer uses it (build 4):
  // putting a whole copy back would wipe other people's changes once data is shared.
  G.snapshot = () => JSON.stringify(db);
  G.restore = async snap => { db = JSON.parse(snap); bindPhone(db.settings, false); rebuildIndex(); await flush(); };

  // ---------- Undo for one change (sync groundwork build 4) ----------
  // An action that may need undoing records only what it changed: each record's look before and after (a
  // record it made has no "before", one it removed has no "after"). Undo puts exactly those records back —
  // and stops, saying who, if any of them was changed since (by this phone or, after sync, by anyone), so it
  // never overwrites someone else's work. Kept in the Deleted items log, where Undo sits next to Restore.
  const UNDO_SKIP = new Set(['tombstones', 'deleted']);
  const lookAll = () => { const m = new Map(); COLLECTIONS.forEach(k => { if (!UNDO_SKIP.has(k)) db[k].forEach(x => m.set(k + '\u0000' + x.id, look(x))); }); return m; };
  // Finishes straight away for an action that does (so the log is written before the caller goes on).
  G.recordChange = (meta, fn) => {
    const before = lookAll();
    const done = () => { const after = lookAll(), change = [];
      after.forEach((l, key) => { const b = before.get(key); if (b !== l) { const [col, id] = key.split('\u0000'); change.push({ col, id, before: b ? JSON.parse(b) : null, after: JSON.parse(l) }); } });
      before.forEach((b, key) => { if (!after.has(key)) { const [col, id] = key.split('\u0000'); change.push({ col, id, before: JSON.parse(b), after: null }); } });
      if (change.length) db.deleted.push({ id: uid(), at: Date.now(), date: today(), by: G.userId(), kind: meta.kind || '', label: meta.label || '', amount: +meta.amount || 0, restore: false, items: {}, change }); };
    const res = fn();
    if (res && typeof res.then === 'function') return res.then(r => { done(); return r; });
    done(); return res;
  };
  // "Changed since?" compares what a record holds, not how its text is written: once a change's entry has been through the
  // server (sync), its records come back with their fields in another order (the owner's fix of 8 Dec — before, Undo then
  // said "changed since" when nothing had changed).
  const sameAs = (cur, after) => { const o = Object.assign({}, cur); delete o.updatedAt; delete o.updatedBy; return G.canon(o) === G.canon(after); };
  G.undoChange = id => {
    const e = db.deleted.find(x => x.id === id); if (!e || !e.change || e.undoneAt) return { ok: false, n: 0 };
    for (const c of e.change) {
      const cur = G.get(c.col, c.id);
      const moved = c.after ? !cur || !sameAs(cur, c.after) : !!cur;
      if (moved) return { ok: false, n: 0, col: c.col, who: cur ? G.userName(cur.updatedBy) : '', at: cur ? cur.updatedAt : 0 };
    }
    e.change.slice().reverse().forEach(c => {
      if (!c.before) { G.remove(c.col, x => x.id === c.id); return; }
      const cur = G.get(c.col, c.id), was = JSON.parse(JSON.stringify(c.before));
      if (cur) { Object.keys(cur).forEach(k => { if (k !== 'updatedAt' && k !== 'updatedBy') delete cur[k]; }); Object.assign(cur, was); }
      else G.add(c.col, was);
    });
    e.undoneAt = Date.now(); e.undoneBy = G.userId(); rebuildIndex();
    return { ok: true, n: e.change.length };
  };

  // Remove photos no record points to any more (after deletes that were not undone).
  // Every photo a record points to: visit photos and signatures, expense receipts, property photos (sync build 5
  // uploads exactly these).
  G.photoRefs = () => { const used = new Set();
    db.visits.forEach(v => { (v.photos || []).forEach(p => used.add(p.id)); if (v.signatureId) used.add(v.signatureId); });
    db.expenses.forEach(e => { if (e.photoId) used.add(e.photoId); });
    db.properties.forEach(p => (p.photos || []).forEach(x => used.add(x.id)));
    (db.leadEvents || []).forEach(e => (e.photos || []).forEach(x => x && x.id && used.add(x.id)));   // leads (019): their pictures
    Object.keys((dev.sync && dev.sync.heldPhotos) || {}).forEach(id => used.add(id));   // build 10: a crew change held for the owner: its photos until they are up
    return used; };
  G.cleanPhotos = async function () {
    const used = G.photoRefs(); used.add('logo');
    for (const k of await G.photoKeys()) if (!used.has(k) && !freshPhotos.has(k)) await G.photoDel(k);
  };

  // ---------- lookups ----------
  let index = {};
  function rebuildIndex() {
    A = null;   // allocation look-ups are rebuilt on next use
    index = {};
    COLLECTIONS.forEach(k => { const m = new Map(); db[k].forEach(x => m.set(x.id, x)); index[k] = m; });
  }
  G.get = (col, id) => (id && index[col] && index[col].get(id)) || null;
  // Step 2 build 4 (first upload): the app's own figures, and the same figures worked out on another copy of the
  // books (the server's copy, read back). withData swaps the books for the length of one synchronous call:
  // nothing can save, sync or draw in between, and this phone's books are back before it returns.
  G.booksFrom = (rows, settings) => {
    const d = { version: db.version || 3, settings: Object.assign(blankSettings(), JSON.parse(JSON.stringify(settings || {}))) };
    COLLECTIONS.forEach(k => { d[k] = []; }); bindPhone(d.settings, false);
    (rows || []).forEach(r => { if (!r.deleted && r.data && Array.isArray(d[r.col]) && r.col !== 'tombstones') d[r.col].push(JSON.parse(JSON.stringify(r.data))); });
    return d; };
  G.withData = (d, fn) => { const keep = db; db = d; rebuildIndex(); try { return fn(); } finally { db = keep; rebuildIndex(); } };
  // Every figure the owner sees, by record: invoices (number, total, paid, refunded, balance, status), quotes
  // (number, total, deposit, status), customers (balance, credit, deposits held, lifetime paid), payments (amount,
  // used, left, void), expenses, refunds, the totals, the record counts and the business settings.
  G.figures = () => {
    const f = {}, m = x => r2(+x || 0).toFixed(2), tot = { invoiced: 0, paid: 0, owing: 0, credit: 0, received: 0, expenses: 0, refunds: 0 };
    COLLECTIONS.forEach(k => { if (k !== 'tombstones') f['count · ' + k] = db[k].length; });
    db.invoices.forEach(i => { const t = G.calcDoc(i), b = G.balanceOf(i); f['invoice ' + i.id] = [i.num || '-', m(t.total), m(G.paidOn(i)), m(G.refundsOn(i.id)), m(b), G.invStatus(i)].join(' · ');
      if (i.status !== 'void') { tot.invoiced += +t.total || 0; tot.owing += +b || 0; } });
    db.quotes.forEach(q => { f['quote ' + q.id] = [q.num || '-', m(G.calcDoc(q).total), m(G.depositPaid(q)), G.quoteStatus(q)].join(' · '); });
    db.customers.forEach(c => { const cr = G.customerCredit(c.id); tot.credit += +cr || 0;
      f['customer ' + c.id] = [m(G.customerBalance(c.id)), m(cr), m(G.heldDeposits(c.id).reduce((t, p) => t + p.amount, 0)), m(G.customerLifetime(c.id))].join(' · '); });
    db.payments.forEach(p => { f['payment ' + p.id] = [m(p.amount), m(G.allocated(p.id)), m(G.unallocated(p)), p.voided ? 'void' : 'live'].join(' · '); if (!p.voided) tot.received += +p.amount || 0; });
    db.allocations.forEach(a => { tot.paid += +a.amount || 0; });
    db.expenses.forEach(e => { f['expense ' + e.id] = [m(e.amount), m(e.tax)].join(' · '); tot.expenses += +e.amount || 0; });
    (db.refunds || []).forEach(x => { f['refund ' + x.id] = m(x.amount); tot.refunds += +x.amount || 0; });
    Object.keys(tot).forEach(k => { f['total · ' + k] = m(tot[k]); });
    const S = Object.assign({}, db.settings); delete S.updatedAt; delete S.updatedBy;
    f['business settings'] = G.canon(S);
    return f; };
  // JSON with its keys in order: the server stores records as jsonb, which does not keep key order.
  G.canon = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, y) => { o[y] = x[y]; return o; }, {}) : x);
  G.all = col => db[col];
  // Who is using the app (step 3 build 8). Signed in to the business's server: the person's own app id, name and role
  // from their membership (dev.me, kept on this phone, also after signing out — stamps stay theirs). Never signed in:
  // the one user of a phone on its own, the owner. The server writes the real person into every record it takes anyway.
  G.userId = () => (dev.me && dev.me.id) || 'owner';
  G.role = () => (dev.me && dev.me.role) || 'owner';
  G.isOwner = () => G.role() === 'owner';
  // What a role may do on this phone. The server holds the same line (migrations 007–011); this only decides what is shown.
  const CAN = { settings: ['owner', 'admin'], team: ['owner'], forGood: ['owner'], deleted: ['owner', 'admin'], import: ['owner', 'admin'] };
  G.can = what => (CAN[what] || []).includes(G.role());
  G.ROLE_NAME = { owner: 'Owner', admin: 'Admin', office: 'Office', crew: 'Crew', intake: 'Lead feed' };   // intake: 019, lands enquiries only
  // A person's name for a "by" stamp: the team list from the server (people removed keep their name), else the owner's name.
  G.userName = id => { const S = db.settings, t = dev.team || {};
    if (!id || id === 'owner') return (S.owner || '').trim() || 'Owner';
    const u = (t.members || []).concat(t.past || []).find(x => x.app_user_id === id);
    if (u && u.name) return u.name;
    if (dev.me && dev.me.id === id && dev.me.name) return dev.me.name;
    return id === 'server' ? 'the server' : 'a team member'; };
  G.add = (col, obj) => { obj.id = obj.id || uid(); if (!obj.createdAt) obj.createdAt = Date.now(); if (!obj.by && col !== 'deleted') obj.by = G.userId();
    if (!obj.updatedAt) obj.updatedAt = obj.createdAt; if (!obj.updatedBy) obj.updatedBy = obj.by || G.userId();
    let link = null;
    if (col === 'payments' && LEGACY.some(k => k in obj)) {   // old shape (an older caller, a Deleted-items copy)
      if (obj.invoiceId) link = { invoiceId: obj.invoiceId, kind: oldKind(obj), at: obj.appliedAt || obj.createdAt };
      LEGACY.forEach(k => { delete obj[k]; });
    }
    if (col === 'payments' || col === 'allocations') A = null;
    if ((col === 'invoices' || col === 'quotes' || col === 'jobs') && obj.discMode == null) obj.discMode = 'ntFirst';
    // Invoices and quotes take the tax switch's rate when made (7 Dec: the date never decides it); one set to no tax takes
    // none. Jobs keep none: a job is priced at the current rate, so the job page and its invoices agree.
    if ((col === 'invoices' || col === 'quotes') && obj.taxRate == null) obj.taxRate = obj.noTax ? 0 : G.taxNow();
    db[col].push(obj); index[col].set(obj.id, obj);
    if (col !== 'tombstones' && db.tombstones.length && db.tombstones.some(t => t.rid === obj.id && t.col === col)) db.tombstones = db.tombstones.filter(t => !(t.rid === obj.id && t.col === col));
    if (link) G.add('allocations', { paymentId: obj.id, customerId: obj.customerId, invoiceId: link.invoiceId, amount: r2(+obj.amount || 0), kind: link.kind, at: link.at });
    return obj; };
  // The tax model (owner, 7 Dec 2026): a switch and a rate in Settings. Switch on: the rate; off: none (the rate is kept).
  G.taxNow = () => db.settings.taxOff ? 0 : (+db.settings.taxRate || 0);
  G.taxInUse = () => G.taxNow() > 0;
  // A draft takes the switch's rate when it is issued, not when it was started; one set to no tax stays at none.
  G.issueTax = inv => { inv.taxRate = inv.noTax ? 0 : G.taxNow(); };
  let trashCap = null, forGoodNow = false;   // forGoodNow: deletes made by Remove for good (build 8: marked, the server never brings them back)
  // Remove for good's deletes (marked; the server never takes them back). Nests: an inner call leaves the outer one marked.
  G.forGood = fn => { const was = forGoodNow; forGoodNow = true; try { return fn(); } finally { forGoodNow = was; } };
  G.remove = (col, pred) => {
    // Leads (019): a lead and its history are removed only for good (the owner's Remove for good); the server refuses any
    // other delete, so none is made here (an Undo that would remove one leaves it).
    if ((col === 'leads' || col === 'leadEvents') && !forGoodNow) return;
    if (col === 'payments' || col === 'allocations') A = null;
    if (col === 'payments') { const ids = new Set(db.payments.filter(pred).map(p => p.id)); if (ids.size) G.remove('allocations', a => ids.has(a.paymentId)); }
    const keep = [], gone = []; db[col].forEach(x => (pred(x) ? gone : keep).push(x)); db[col] = keep;
    if (index[col]) gone.forEach(x => index[col].delete(x.id));   // a removed record can no longer be looked up
    if (col !== 'tombstones' && gone.length) { const at = Date.now(), by = G.userId(); gone.forEach(x => G.dirtyMark(col, x.id));
      gone.forEach(x => { const t = db.tombstones.find(y => y.col === col && y.rid === x.id);
        if (t) { t.at = at; t.by = by; if (forGoodNow) t.forGood = true; } else { const nt = { id: uid(), col, rid: x.id, at, by }; if (col === 'allocations') nt.pid = x.paymentId;   // sync sends a payment's delete with its allocations' together
          if (forGoodNow) nt.forGood = true;
          db.tombstones.push(nt); if (index.tombstones) index.tombstones.set(nt.id, nt); } }); }
    if (trashCap && gone.length) (trashCap[col] = trashCap[col] || []).push(...gone.map(x => JSON.parse(JSON.stringify(x))));
  };
  // Rule 4 (build 8): a new record the server refused and does not hold leaves this phone too — no delete marker, nothing
  // to send, no Deleted items entry (it never existed for anyone else). Returns whether something was removed.
  G.forget = (col, id) => { if (col === 'tombstones' || !Array.isArray(db[col])) return false;
    const i = db[col].findIndex(x => x.id === id); db.tombstones = db.tombstones.filter(t => !(t.col === col && t.rid === id));
    if (i < 0) return false; db[col].splice(i, 1); if (index[col]) index[col].delete(id); if (col === 'payments' || col === 'allocations') A = null; return true; };
  // Deleted items log (N5): everything a user deletes is kept — what, when, who, the amount — and can be
  // put back. meta: { kind, label, amount, restore: false to show it without a Restore button }.
  G.trashing = async (meta, fn) => {
    const cap = {}; trashCap = cap;
    try { await fn(); } finally { trashCap = null; }
    if (!Object.keys(cap).length) return;
    db.deleted.push({ id: uid(), at: Date.now(), date: today(), by: G.userId(), kind: meta.kind || '', label: meta.label || '', amount: +meta.amount || 0, restore: meta.restore !== false, items: cap });
  };
  G.restoreDeleted = id => {
    const e = (db.deleted || []).find(x => x.id === id); if (!e || e.restoredAt || e.restore === false) return 0;
    let n = 0;
    Object.keys(e.items || {}).forEach(col => { if (!Array.isArray(db[col])) return; e.items[col].forEach(o => {
      if (db[col].some(x => x.id === o.id)) return;
      const x = JSON.parse(JSON.stringify(o));
      [['invoices', 'nextInvoice'], ['quotes', 'nextQuote'], ['jobs', 'nextJob']].forEach(([c, k]) => { if (col === c && x.num && db[c].some(y => +y.num === +x.num)) x.num = G.nextNum(c, k); });
      if (col === 'invoices' && Array.isArray(x.visitIdsAtDelete)) { x.visitIdsAtDelete.forEach(vid => { const v = db.visits.find(y => y.id === vid); if (v && !v.invoiceId) v.invoiceId = x.id; }); delete x.visitIdsAtDelete; }
      if (col === 'payments') G.add('payments', x); else db[col].push(x); n++;
      db.tombstones = db.tombstones.filter(t => !(t.col === col && t.rid === x.id));   // back again: no longer deleted
    }); });
    // A voided payment (build 2) is put back: no longer void, and it pays what it paid before, as far as
    // those invoices are still open (anything left stays as credit).
    // Restoring a voided payment (owner's decision, 25 Nov 2026): the void stays a void; a new payment with
    // the same details (new id) is recorded and pays what the old one paid, as far as those invoices are open.
    if (e.unvoid) { const old = G.get('payments', e.unvoid.paymentId);
      if (old && old.voided) { n++;
        const p = G.add('payments', { customerId: old.customerId, date: old.date, amount: old.amount, method: old.method, ref: old.ref || '', note: old.note || '',
          quoteId: old.quoteId || undefined, opening: old.opening || undefined, restoredFrom: old.id });
        if (!p.quoteId) delete p.quoteId; if (!p.opening) delete p.opening; A = null;
        (e.unvoid.allocs || []).forEach(b => { const inv = G.get('invoices', b.invoiceId); if (!inv || inv.status === 'void') return;
          const x = Math.min(b.amount, G.balanceOf(inv), G.unallocated(p)); if (x > 0.004) allocate(p, inv, x, b.kind); }); } }
    e.restoredAt = Date.now(); e.restoredBy = G.userId(); rebuildIndex(); return n;
  };
  // Inactive = archived, or marked "[Inactive]" in the name (as some exports do).
  G.isInactive = c => !!(c && (c.archived || /\[\s*inactive\s*\]/i.test(c.name || '')));
  G.customer = id => G.get('customers', id) || { id: '', name: '(deleted customer)' };
  G.firstName = c => ((c && c.name) || '').trim().split(/\s+/)[0] || '';
  G.property = id => G.get('properties', id);
  G.propsOf = cid => db.properties.filter(p => p.customerId === cid);
  G.addressOf = (propertyId, customerId) => { const p = G.property(propertyId); if (p) return p.address; const c = G.get('customers', customerId); return c ? c.billingAddress || ((G.propsOf(c.id)[0] || {}).address || '') : ''; };
  G.lastServiced = pid => { const jobIds = new Set(db.jobs.filter(j => j.propertyId === pid).map(j => j.id)); return db.visits.filter(v => jobIds.has(v.jobId) && v.status === 'done').map(v => v.date).sort().pop() || ''; };
  G.fill = (tpl, vars) => String(tpl || '').replace(/\[(\w+)\]/g, (m, k) => vars[k] != null ? vars[k] : m);

  // ---------- money math ----------
  // Discount is a flat amount or a percent, taken off before tax, spread over taxable lines.
  // mode 'ntFirst' (invoice standard): the discount comes off non-taxable lines first, the rest off
  // taxable ones. No mode (documents made before 20 Nov 2026): spread over both, as they were saved.
  // Each line is rounded to the cent before adding up.
  // An invoice edited below what was paid on it: the extra money becomes customer credit (never lost).
  // The extra is taken off the newest money on the invoice first, by reversing allocations; the payments
  // themselves never change, so that money is the customer's credit again (or a held deposit).
  G.settleOverpaid = inv => {
    let over = r2(G.paidOn(inv) - G.calcDoc(inv).total); if (over <= 0 || inv.status === 'void') return 0;
    const moved = over;
    liveAllocs(inv.id).sort((a, b) => (b.at || 0) - (a.at || 0) || (b.createdAt || 0) - (a.createdAt || 0)).forEach(a => {
      if (over <= 0) return;
      const x = Math.min(netOf(a), over); reverse(a, x, 'overpaid'); over = r2(over - x);
    });
    return moved;
  };
  G.calc = function (items, discount, discountPct, mode, taxRate) {
    const pct = taxRate == null ? G.taxNow() : +taxRate, rate = pct / 100;
    let sub = 0, taxable = 0;
    (items || []).forEach(i => { if (i.optional && !i.accepted) return; const t = mode === 'ntFirst' ? r2((+i.qty || 0) * (+i.price || 0)) : (+i.qty || 0) * (+i.price || 0); sub += t; if (i.taxable !== false) taxable += t; });
    sub = r2(sub); taxable = r2(taxable);
    const disc = Math.min(r2((+discount || 0) + sub * (+discountPct || 0) / 100), sub);
    const taxBase = sub <= 0 ? 0 : mode === 'ntFirst' ? taxable - Math.max(0, disc - (sub - taxable)) : taxable - disc * (taxable / sub);
    const tax = r2(Math.max(0, taxBase) * rate);
    return { sub, disc, tax, total: r2(sub - disc + tax), rate: pct };
  };
  // One tax line for invoices, quotes and the screen: "HST (13%)", shown only when there is tax.
  G.taxRow = t => { const amt = t.refund ? t.origTax : t.tax; return amt ? [`${G.taxName()} (${+t.rate}%)`, amt] : null; };
  G.calcDoc = d => {
    const t = G.calc(d.items, d.discount, d.discountPct, d.discMode, d.taxRate);
    const R = d && d.id ? r2((db.refunds || []).filter(x => x.invoiceId === d.id).reduce((s, x) => s + (+x.amount || 0), 0)) : 0;
    if (!R) return t;
    const rt = t.total ? r2(R * t.tax / t.total) : 0, rn = r2(R - rt);
    return Object.assign({}, t, { refund: R, refundTax: rt, refundNet: rn, disc: r2(t.disc + rn), tax: r2(t.tax - rt), total: r2(t.total - R), origTax: t.tax, origTotal: t.total, origDisc: t.disc });
  };
  // Refunds: money paid back to a customer. invoiceId set = refund on that invoice (a credit note);
  // empty = leftover credit paid back.
  G.refundsOn = invId => r2((db.refunds || []).filter(x => x.invoiceId === invId).reduce((s, x) => s + (+x.amount || 0), 0));
  // Payments and refunds together (refunds as negative money in) for money-received totals.
  // A sale: an issued invoice that is not an opening balance (money owed from before the app — N7).
  G.isSale = i => i.status === 'open' && !i.opening;
  // Money received: an opening credit (money the customer had with you before the app) is not received now.
  G.moneyIn = () => db.payments.filter(p => !p.opening && !p.voided).map(p => {
    const inv = (cache().pay.get(p.id) || []).filter(a => !a.reverses && a.kind === 'paid' && netOf(a) > 0.004).map(a => a.invoiceId);
    return Object.assign({}, p, { invoiceId: inv.length === 1 ? inv[0] : '', invoiceIds: inv }); }).concat((db.refunds || []).map(x => ({ id: x.id, customerId: x.customerId, invoiceId: x.invoiceId || '', date: x.date, amount: -(+x.amount || 0), method: x.method, ref: x.ref || '', note: 'Refund' + (x.note ? ' · ' + x.note : ''), refund: true, createdAt: x.createdAt })));
  // Every line must say what it is (a blank line prints as an empty row on the invoice).
  G.itemsProblem = items => items.some(i => !String(i.desc || '').trim()) ? 'Every line needs a service name or description' : '';
  // Payment reminder: count it on the invoice, then open the prefilled text.
  G.reviewSms = cid => { const c = G.customer(cid), S = db.settings; if (!S.reviewLink) return ''; const ph = String(c.phone2 || c.phone || '').replace(/[^\d+]/g, ''); return ph ? 'sms:' + ph + '?body=' + encodeURIComponent(G.fill(S.reviewText, { first_name: G.firstName(c), business: S.bizName, review_link: S.reviewLink })) : ''; };
  G.logReminder = inv => { inv.reminders = (inv.reminders || []).concat(today()); G.save(); };
  // ---------- money: payments + allocations (sync groundwork build 2, 24 Nov 2026) ----------
  // A payment is money received — customer, date, amount, method, reference, note (+ quoteId for a deposit,
  // opening, released, voided). Its amount, date and customer never change. An allocation says how much of
  // one payment goes to one invoice: { paymentId, customerId, invoiceId, amount, kind, at } with kind 'paid'
  // (paid on the invoice), 'credit' (credit used) or 'deposit' (a quote's deposit taken). Taking money off
  // an invoice is a new reversing allocation { amount < 0, reverses: <its id>, why }. Nothing is split or
  // rewritten, so a deposit can never lose its quote and a sync can never overwrite an amount.
  // paymentsFor(invoice) gives one line per allocation still on the invoice, shaped like a payment.
  function push(m, k, v) { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); }
  function cache() {
    if (A) return A; A = { inv: new Map(), pay: new Map(), rev: new Map() };
    db.allocations.forEach(a => { if (a.reverses) push(A.rev, a.reverses, a); else push(A.inv, a.invoiceId, a); push(A.pay, a.paymentId, a); });
    return A;
  }
  const netOf = a => r2((+a.amount || 0) + (cache().rev.get(a.id) || []).reduce((s, x) => s + (+x.amount || 0), 0));
  const liveAllocs = invId => (cache().inv.get(invId) || []).filter(a => netOf(a) > 0.004);
  G.allocNet = netOf;
  G.allocsOf = payId => (cache().pay.get(payId) || []).slice();
  G.allocated = payId => r2((cache().pay.get(payId) || []).reduce((s, a) => s + (+a.amount || 0), 0));
  G.unallocated = p => p && !p.voided ? r2((+p.amount || 0) - G.allocated(p.id)) : 0;
  function allocate(p, inv, amount, kind) {
    return G.add('allocations', { paymentId: p.id, customerId: p.customerId, invoiceId: inv.id, amount: r2(amount), kind, at: Date.now() });
  }
  function reverse(a, amount, why) {
    return G.add('allocations', { paymentId: a.paymentId, customerId: a.customerId, invoiceId: a.invoiceId, amount: -r2(amount), kind: a.kind, reverses: a.id, why, at: Date.now() });
  }
  G.allocate = allocate; G.reverseAlloc = reverse;
  G.paymentsFor = invId => liveAllocs(invId).map(a => { const p = G.get('payments', a.paymentId) || {};
    return { id: a.id, allocId: a.id, paymentId: a.paymentId, customerId: a.customerId, invoiceId: a.invoiceId, amount: netOf(a), kind: a.kind, deposit: a.kind === 'deposit',
      date: p.date || '', method: p.method || '', ref: p.ref || '', note: p.note || '', quoteId: p.quoteId, opening: p.opening, appliedAt: a.kind === 'credit' ? a.at : undefined, createdAt: a.at || a.createdAt || 0, by: a.by }; });
  // The old shape: a payment record linked to an invoice, split into pieces. Converted once (convertPayments),
  // and on the fly by G.add for an older caller or a Deleted-items copy. oldKind keeps exactly the rule the
  // invoice, the PDF and ✕ used, so "Paid", "Credit applied" and "Deposit collected" read the same after.
  const LEGACY = ['invoiceId', 'deposit', 'appliedAt', 'from'];
  const oldCredit = p => p.note === 'From credit' || p.note === 'Credit' || /^Overpayment on (#|invoice dated )/.test(p.note || '') || (!!p.appliedAt && !p.deposit);
  const oldKind = p => p.deposit ? 'deposit' : oldCredit(p) ? 'credit' : 'paid';
  // Money on an invoice that came from the customer's credit. One rule for the invoice screen, PDF and ✕.
  const isCreditPay = p => p.kind ? p.kind === 'credit' : oldCredit(p);
  G.isCreditPay = isCreditPay;
  // Two phones offline can each use the same credit; after a sync a payment can then be allocated past its
  // amount. Rule (plan): allocations count in the order received; the latest ones that overspend a payment
  // are reversed and the owner is told. In step 2 the server enforces it; here the app applies it on load.
  G.fixOverAllocation = () => {
    const fixed = [];
    db.payments.forEach(p => { let over = r2(G.allocated(p.id) - (p.voided ? 0 : +p.amount || 0)); if (over <= 0.004) return;
      (cache().pay.get(p.id) || []).filter(a => !a.reverses && netOf(a) > 0.004).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0) || (b.at || 0) - (a.at || 0)).forEach(a => {
        if (over <= 0.004) return; const x = Math.min(netOf(a), over); reverse(a, x, 'overallocated'); over = r2(over - x);
        fixed.push({ paymentId: p.id, invoiceId: a.invoiceId, amount: r2(x) }); }); });
    return fixed;
  };
  // One void of a payment entered by mistake: everything it paid is taken back off, the payment is kept,
  // marked void with who and when. Listed in Deleted items; Restore applies it again.
  G.voidPayment = (p, why) => {
    const back = (cache().pay.get(p.id) || []).filter(a => !a.reverses && netOf(a) > 0.004).map(a => { const x = netOf(a); reverse(a, x, 'payment void'); return { invoiceId: a.invoiceId, amount: x, kind: a.kind }; });
    p.voided = { at: Date.now(), by: G.userId(), why: why || '' };
    db.deleted.push({ id: uid(), at: Date.now(), date: today(), by: G.userId(), kind: 'Payment', label: `Payment ${G.money(p.amount)} · ${G.customer(p.customerId).name}${back.length ? ' · ' + back.map(b => G.docRef(G.get('invoices', b.invoiceId), 'invoice')).join(', ') : ''}`, amount: +p.amount || 0, restore: true, items: {}, unvoid: { paymentId: p.id, allocs: back } });
    A = null; return back;
  };
  G.creditOn = inv => r2(G.paymentsFor(inv.id).filter(isCreditPay).reduce((s, p) => s + (+p.amount || 0), 0));
  G.paidOn = inv => r2(G.paymentsFor(inv.id).reduce((s, p) => s + (+p.amount || 0), 0) - G.refundsOn(inv.id));
  G.balanceOf = inv => inv.status === 'void' ? 0 : Math.max(0, r2(G.calcDoc(inv).total - G.paidOn(inv)));
  // Stored status: draft | open | void. Shown status is derived so it is never out of date.
  // One colour scale for invoice status everywhere: paid green · not due light orange ·
  // 1–30 days overdue dark orange · 31+ days red · draft / void grey.
  G.invTone = inv => { const s = G.invStatus(inv); if (s === 'paid') return 'paid'; if (s === 'draft' || s === 'void') return 'grey';
    if (s === 'refunded' || s === 'baddebt') return 'grey';
    const d = G.daysOverdue(inv); return d > 30 ? 'late31' : d > 0 ? 'late' : 'due'; };
  G.agingTone = n => ['due', 'late', 'late31', 'late31', 'late31'][n] || 'due';
  G.invStatus = inv => {
    if (inv.status === 'void') return 'void';
    if (inv.status === 'draft') return 'draft';
    if (inv.badDebt && G.balanceOf(inv) > 0) return 'baddebt';
    if (G.refundsOn(inv.id) > 0 && G.calcDoc(inv).total <= 0.005) return 'refunded';
    if (G.balanceOf(inv) <= 0) return 'paid';
    if (inv.due && inv.due < today()) return 'overdue';
    return G.paidOn(inv) > 0 ? 'partial' : 'unpaid';
  };
  G.isOpenInv = inv => ['unpaid', 'partial', 'overdue'].includes(G.invStatus(inv));
  // Average days to pay for one customer — the one rule Aging and Business health both call (the owner's decision of 8 Dec):
  // paid invoices only (an unpaid one has an age, shown on its own line, not days to pay yet); opening balances (money owed
  // from before the app) left out; from the issue date to the last payment, never below 0 (paid ahead counts as 0). asOf
  // (Aging's "as of" date): only payments made by then count — an invoice counts when its last payment was made by that
  // date. null when nothing counts.
  G.daysToPay = (cid, asOf) => {
    const on = asOf || today(), d = [];
    G.all('invoices').forEach(i => {
      if (i.customerId !== cid || i.status !== 'open' || i.opening || G.invStatus(i) !== 'paid') return;
      const last = G.paymentsFor(i.id).map(p => p.date).filter(Boolean).sort().pop();
      if (last && last <= on) d.push(Math.max(0, daysBetween(i.issued, last)));
    });
    return d.length ? Math.round(d.reduce((a, b) => a + b, 0) / d.length) : null;
  };
  // What the customer sees (invoice standard). Internal codes stay the same.
  // Owner, 7 Dec (labels, point 10): "Unpaid" and "Overdue" everywhere; a part-paid invoice reads "Partly paid".
  G.STATUS_LABEL = { draft: 'Draft', unpaid: 'Unpaid', partial: 'Partly paid', overdue: 'Overdue', paid: 'Paid', void: 'Voided', baddebt: 'Bad debt', refunded: 'Refunded' };
  G.invLabel = inv => G.STATUS_LABEL[G.invStatus(inv)] || G.invStatus(inv);
  G.taxName = () => String(db.settings.taxLabel || '').trim() || 'Tax';
  // Owner, 7 Dec (point 8): the Subtotal line only when it differs from the Total — a tax, discount, deposit or refund
  // line — unless Settings → Invoice look → "Always show Subtotal" is on.
  G.showSubtotal = (doc, t, more) => !!(G.docSettings(doc).alwaysSubtotal || (t.refund ? t.origDisc : t.disc) || G.taxRow(t) || t.refund || more);
  // Owner, 7 Dec (points 6 and 11): what an invoice was for — the service names from its lines, without repeats, and every
  // visit date with the month as a word, the month written once per run ("Lawn cut · May 3, 10, 17, Jun 1").
  G.serviceDays = dates => { let mo = ''; return dates.map(d => { const s = d.slice(0, 7) === mo ? String(+d.slice(8)) : fmtShort(d); mo = d.slice(0, 7); return s; }).join(', '); };
  G.invServices = inv => {
    const items = (inv.items || []).filter(x => !(x.optional && !x.accepted));
    const names = [...new Set(items.map(x => String(x.desc || '').replace(/ — \d+ visits? \(.*\)$/, '').trim()).filter(Boolean))];
    const ds = new Set(items.map(x => x.date).filter(Boolean));
    items.forEach(x => (x.visitIds || []).forEach(id => { const v = G.get('visits', id); if (v && v.date) ds.add(v.date); }));
    db.visits.forEach(v => { if (v.invoiceId === inv.id && v.date) ds.add(v.date); });
    return [names.join(', '), G.serviceDays([...ds].sort())].filter(Boolean).join(' · ');
  };
  G.VOID_REASONS = ['Duplicate invoice', 'Created in error', 'Client request', 'Other'];
  // Invoice document settings (the PDF the customer sees). Changes apply to PDFs made from now on:
  // an invoice keeps the settings it was first sent with (inv.docSnap), so a sent PDF never changes.
  G.DOC_DEFAULTS = { layout: 'basic', style: 'clean', headerColor: '#1f5e2a', logoSize: 'm', footerSize: 8,
    showPhone: true, showEmail: true, showWebsite: true, showQty: true, showUnitPrice: true, showLineTotal: true,
    showPaidDate: true, accountBalance: false, lateStamp: false, paymentStub: false, alwaysSubtotal: false };
  G.CLIENT_VIEW_KEYS = ['showQty', 'showUnitPrice', 'showLineTotal', 'lateStamp', 'accountBalance'];
  G.docSettings = inv => {
    const S = db.settings, base = Object.assign({}, G.DOC_DEFAULTS, S.doc || {}, { terms: S.terms });
    const d = Object.assign(base, (inv && inv.docSnap) || {});
    if (inv && inv.disclaimer != null && inv.disclaimer !== '') d.terms = inv.disclaimer;
    if (inv && inv.clientView) G.CLIENT_VIEW_KEYS.forEach(k => { if (inv.clientView[k] != null) d[k] = !!inv.clientView[k]; });
    return d;
  };
  // Freeze the look on first send, so later changes to the settings do not alter what was sent.
  G.freezeDoc = inv => { if (inv && !inv.docSnap) { const S = db.settings; inv.docSnap = Object.assign({}, G.DOC_DEFAULTS, S.doc || {}, { terms: S.terms }); } };
  // A sent invoice's figures (the owner's decision of 8 Dec): at first send the inputs — lines, discount, rate — and the
  // total are stamped on the invoice (inv.sentFig). Editing it after that is a visible revision (G.reviseIfSent): the same
  // number, marked Revised with the date (inv.revisedAt), the figures as sent kept in its history (inv.revisions), and back
  // to "not sent yet" until it is sent again (which stamps the new figures). "Mark as not sent" releases the stamp.
  const FIG = ['items', 'discount', 'discountPct', 'discMode', 'taxRate', 'noTax'];
  const figOf = inv => { const f = JSON.parse(JSON.stringify(FIG.reduce((o, k) => { if (inv[k] != null) o[k] = inv[k]; return o; }, {})));
    f.total = G.calc(inv.items, inv.discount, inv.discountPct, inv.discMode, inv.taxRate).total; return f; };
  G.stampSent = inv => { if (inv && !inv.sentFig) inv.sentFig = figOf(inv); };
  G.unstampSent = inv => { if (inv) delete inv.sentFig; };
  // "No tax" unticked: the rate the invoice was stamped with (as sent, or as last sent before a revision) — not today's.
  // null when it was never sent with tax (the caller then takes today's rate).
  G.stampedRate = inv => { const f = [inv.sentFig].concat((inv.revisions || []).slice().reverse()).find(x => x && !x.noTax); return f ? +f.taxRate || 0 : null; };
  // What the customer's copy shows, to tell a real change from a save with nothing changed (a line as it prints).
  const shownOf = inv => {
    const no = v => (v == null || v === '' || v === false || v === 0 ? null : v);
    const line = i => ({ desc: String(i.desc || '').trim(), qty: +i.qty || 0, price: i.price === '' ? '' : +i.price || 0, taxable: i.taxable !== false,
      counted: !(i.optional && !i.accepted), date: i.date || '' });
    return G.canon({ items: (inv.items || []).map(line), discount: no(+inv.discount || 0), discountPct: no(+inv.discountPct || 0), discMode: no(inv.discMode),
      taxRate: +inv.taxRate || 0, noTax: no(inv.noTax), total: G.calc(inv.items, inv.discount, inv.discountPct, inv.discMode, inv.taxRate).total,
      customerId: inv.customerId, issued: inv.issued || '', due: inv.due || '', payTerm: inv.payTerm || G.custTerm(inv.customerId),
      notes: no(String(inv.notes || '').trim()), disclaimer: no(inv.disclaimer) });
  };
  // After an edit is saved: was this invoice sent, and does its copy now show something else? Then it is a revision.
  G.reviseIfSent = (inv, before) => {
    if (!before || !before.sentAt || shownOf(before) === shownOf(inv)) return false;
    // The history keeps the earlier copy's figures (as sent) and, so every revision shows what changed (8 Dec), its dates,
    // terms, customer, message and disclaimer (the text the copy showed: its own, else the look's terms it was sent with).
    const said = before.disclaimer || (before.docSnap && before.docSnap.terms) || db.settings.terms || '';
    inv.revisions = (before.revisions || []).concat([Object.assign({ at: today(), sentAt: before.sentAt, issued: before.issued || '', due: before.due || '',
      payTerm: before.payTerm || G.custTerm(before.customerId), customerId: before.customerId, notes: String(before.notes || '').trim(), disclaimer: said }, before.sentFig || figOf(before))]);
    inv.revisedAt = today(); inv.sentAt = ''; delete inv.sentFig;
    return true;
  };
  G.nDays = n => `${n} day${+n === 1 ? '' : 's'}`;
  G.daysOverdue = inv => inv.due ? Math.max(0, daysBetween(inv.due, today())) : 0;
  G.customerBalance = cid => r2(db.invoices.filter(i => i.customerId === cid && G.isOpenInv(i)).reduce((s, i) => s + G.balanceOf(i), 0));
  // Credit the customer can use now. Deposits held for a quote are not in it (shown on their own line).
  G.customerCredit = cid => Math.max(0, r2(db.payments.filter(p => p.customerId === cid && !p.voided && !G.isHeld(p)).reduce((s, p) => s + G.unallocated(p), 0)
    - (db.refunds || []).filter(x => x.customerId === cid && !x.invoiceId).reduce((s, x) => s + (+x.amount || 0), 0)));
  G.customerLifetime = cid => r2(db.payments.filter(p => p.customerId === cid && !p.voided).reduce((s, p) => s + (+p.amount || 0), 0) - (db.refunds || []).filter(x => x.customerId === cid).reduce((s, x) => s + (+x.amount || 0), 0));
  G.depositDue = q => !q.deposit || !+q.deposit.value ? 0 : r2(q.deposit.type === 'pct' ? G.calcDoc(q).total * q.deposit.value / 100 : +q.deposit.value);
  G.depositPaid = q => r2(db.payments.filter(p => p.quoteId === q.id && !p.voided).reduce((s, p) => s + (+p.amount || 0), 0));
  // Deposits are held for their quote (owner, 24 Nov 2026): money collected on a quote is not ordinary
  // credit while that quote can still produce an invoice that collects it. Apply credit skips it; the
  // invoice made from the quote (or from a job made from it) takes it as "Deposit collected".
  // Released — it becomes ordinary credit — when the quote is declined or deleted, when the invoice made
  // from it is issued (anything left over is extra money), or when the job made from it is finished or
  // cancelled and none of its visits can still be invoiced. The owner can also release one by hand
  // ("Use as credit", p.released); the quote still shows it as received (depositPaid is unchanged).
  // Worked out from the quote each time, so nothing has to be kept in step.
  G.jobMayBill = j => G.jobInvoices(j.id).some(i => i.status === 'draft') ||
    ((j.billing === 'per_visit' || j.billing === 'monthly') ? G.uninvoicedVisits(j.id).length > 0
      : j.billing === 'fixed' ? (!G.fixedPriceBilled(j) && (j.status === 'completed' || G.jobVisits(j.id).some(v => v.status === 'done')))
        || G.jobVisits(j.id).some(v => v.status === 'done' && !v.invoiceId && (v.extras || []).length)
      : false);
  G.quoteHolds = q => {
    if (!q || q.status === 'declined') return false;
    const job = G.get('jobs', q.jobId) || db.jobs.find(j => j.quoteId === q.id);
    if (job) return job.status === 'active' || G.jobMayBill(job);
    const inv = G.get('invoices', q.invoiceId) || db.invoices.find(i => i.quoteId === q.id);
    if (inv) return inv.status === 'draft';
    return q.status !== 'converted';
  };
  // The part of a deposit not yet on an invoice is what is held.
  G.isHeld = p => !!p.quoteId && !p.released && !p.voided && G.unallocated(p) > 0.004 && G.quoteHolds(G.get('quotes', p.quoteId));
  G.heldDeposits = cid => db.payments.filter(p => p.customerId === cid && G.isHeld(p)).sort((a, b) => a.date.localeCompare(b.date)).map(p => Object.assign({}, p, { amount: G.unallocated(p) }));
  G.quoteStatus = q => (q.status === 'sent' || q.status === 'draft') && q.validUntil && q.validUntil < today() ? 'expired' : q.status;
  G.custTerm = cid => (G.get('customers', cid) || {}).payTerm || db.settings.payTerm;

  // ---------- recurring engine ----------
  // A job has a rule; visits are generated from it up to 90 days ahead. Moving or deleting one
  // visit never affects the others, because generation only ever moves forward (genThrough).
  G.HORIZON = 90;
  G.ruleText = r => {
    if (!r || r.freq === 'none') return 'One-time';
    const n = +r.every || 1;
    let t = r.freq === 'daily' ? (n === 1 ? 'Every day' : `Every ${n} days`)
      : r.freq === 'monthly' ? (n === 1 ? 'Every month' : `Every ${n} months`)
        : (n === 1 ? 'Every week' : `Every ${n} weeks`) + ' on ' + (r.days || []).slice().sort().map(d => G.WEEKDAYS[d]).join(', ');
    if (r.end) t += ' until ' + fmtShort(r.end);
    if (r.paused) t += ' (paused)';
    return t;
  };
  G.slotsBetween = function (r, after, upTo) {
    const out = [];
    if (!r || r.freq === 'none') return out;
    const n = Math.max(1, +r.every || 1), end = r.end && r.end < upTo ? r.end : upTo;
    if (r.freq === 'daily') {
      for (let d = r.start, i = 0; d <= end && i < 2000; d = addDays(d, n), i++) if (d > after) out.push(d);
    } else if (r.freq === 'monthly') {
      for (let k = 0, d = r.start; d <= end && k < 500; k++, d = addMonths(r.start, k * n)) if (d > after) out.push(d);
    } else {
      const days = (r.days && r.days.length ? r.days : [dow(r.start)]).map(Number);
      const weekStart = addDays(r.start, -((dow(r.start) + 6) % 7)); // Monday of the start week
      for (let w = 0; w < 1000; w += n) {
        const ws = addDays(weekStart, w * 7);
        if (ws > end) break;
        days.forEach(dd => { const d = addDays(ws, (dd + 6) % 7); if (d >= r.start && d > after && d <= end) out.push(d); });
      }
      out.sort();
    }
    return out;
  };
  // Build 3: a generated visit's id is made from its job and the date it was generated for (its slot), so two
  // phones that each generate next Tuesday's visit make the same record, which a sync merges instead of
  // doubling. A visit moved to another day keeps its id. A one-off visit added by hand keeps a random id (two
  // on the same day are real); so does a generated one whose id is already taken by another record.
  G.visitId = (jobId, slot) => `v-${jobId}-${String(slot).replace(/-/g, '')}`;
  const genVisit = (j, d, extra) => { const id = G.visitId(j.id, d);
    return G.add('visits', Object.assign(G.get('visits', id) ? {} : { id }, { jobId: j.id, date: d, slot: d, time: '', status: 'scheduled', notes: '', invoiceId: '', photos: [], checks: [] }, extra)); };
  G.topUp = function (j) {
    const r = j.rule;
    if (!r || r.freq === 'none' || j.status !== 'active' || r.paused) return 0;
    const to = addDays(today(), G.HORIZON);
    const after = j.genThrough || addDays(r.start, -1);
    if (after >= to) return 0;
    const have = new Set(db.visits.filter(v => v.jobId === j.id).flatMap(v => [v.slot, v.date]));
    const slots = G.slotsBetween(r, after, to).filter(d => !have.has(d));
    slots.forEach(d => genVisit(j, d, { time: r.time || '' }));
    j.genThrough = r.end && r.end < to ? r.end : to;
    return slots.length;
  };
  G.topUpAll = () => { let n = 0; db.jobs.forEach(j => { n += G.topUp(j); }); if (n) rebuildIndex(); return n; };
  G.futureScheduled = (j, from) => db.visits.filter(v => v.jobId === j.id && v.status === 'scheduled' && v.date >= from);
  G.startJobSchedule = function (j) {
    const r = j.rule;
    if (r.freq === 'none') {
      genVisit(j, r.start, { time: r.time || '' });
      j.genThrough = r.start; return 1;
    }
    j.genThrough = addDays(r.start, -1);
    return G.topUp(j);
  };
  // Change the schedule from a date on: future scheduled visits are rebuilt, history is untouched.
  G.reschedule = function (j, rule, from) {
    G.remove('visits', v => v.jobId === j.id && v.status === 'scheduled' && v.date >= from && !v.invoiceId);
    j.rule = Object.assign({}, rule);
    j.genThrough = addDays(from, -1);
    if (j.rule.freq === 'none') { genVisit(j, from, { time: rule.time || '' }); j.genThrough = from; }
    else G.topUp(j);
  };
  G.pauseJob = function (j) { j.rule.paused = true; j.rule.pausedOn = today(); G.remove('visits', v => v.jobId === j.id && v.status === 'scheduled' && v.date > today() && !v.invoiceId); };
  G.resumeJob = function (j, from) { j.rule.paused = false; delete j.rule.pausedOn; j.genThrough = addDays(from, -1); G.topUp(j); };
  G.endSeries = function (j, lastDate) {
    j.rule.end = lastDate;
    G.remove('visits', v => v.jobId === j.id && v.status === 'scheduled' && v.date > lastDate);
    if (j.genThrough > lastDate) j.genThrough = lastDate;
  };
  // Push the series out by N days from a date (rain week, vacation). Keeps the rhythm going forward.
  G.pushOut = function (j, from, days) {
    const vs = db.visits.filter(v => v.jobId === j.id && v.status === 'scheduled' && v.date >= from);
    vs.forEach(v => { v.date = addDays(v.date, days); v.slot = v.date; });
    if (j.rule && j.rule.freq !== 'none') {
      const first = vs.map(v => v.date).sort()[0];
      if (first) j.rule.start = first;
      if (j.rule.end) j.rule.end = addDays(j.rule.end, days);   // owner, 7 Dec (item 15): the series keeps its length
      if (j.rule.freq === 'weekly' && days % 7) j.rule.days = (j.rule.days || []).map(d => ((d + days) % 7 + 7) % 7);
      j.genThrough = addDays(j.genThrough || from, days);
    }
    return vs.length;
  };

  // ---------- jobs & billing ----------
  G.jobVisits = jid => db.visits.filter(v => v.jobId === jid).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  G.jobInvoices = jid => db.invoices.filter(i => (i.jobIds || []).includes(jid));
  G.uninvoicedVisits = jid => db.visits.filter(v => v.jobId === jid && v.status === 'done' && !v.invoiceId).sort((a, b) => a.date.localeCompare(b.date));
  // Monthly billing: only visits from months that have finished are ready (billed on the 1st).
  G.billableVisits = j => { const vs = G.uninvoicedVisits(j.id); return j.billing === 'monthly' ? vs.filter(v => v.date < today().slice(0, 7) + '-01') : vs; };
  // Has a fixed-price job's price been billed? Lines made since 15 Dec say which part of the job they bill (part: 'price' or
  // 'extra'); an older invoice of the job counts as having billed its price, as before.
  const jobLines = (i, j) => (i.items || []).filter(it => it.jobId === j.id);
  const heldPrice = (i, j) => { const ls = jobLines(i, j); return ls.some(it => it.part) ? ls.some(it => it.part === 'price') : (i.jobIds || []).includes(j.id); };
  // A visit's place in its day's route counts only on the day it was given (replay Day 13: a visit moved to another day
  // carried its old place, made that day look "in order" and pushed the rest under Not in the route). Places given before
  // 15 Dec carry no day: they count unless the visit was moved.
  G.ord = v => v.order != null && (v.orderDay ? v.orderDay === v.date : !v.moved) ? v.order : null;
  G.setOrder = (v, i) => { v.order = i; v.orderDay = v.date; };
  G.fixedPriceBilled = j => G.jobInvoices(j.id).some(i => i.status !== 'void' && heldPrice(i, j));
  G.jobReadyToInvoice = j => j.status !== 'cancelled' && (((j.billing === 'per_visit' || j.billing === 'monthly') && G.billableVisits(j).length > 0) ||
    (j.billing === 'fixed' && ((!G.fixedPriceBilled(j) && (j.status === 'completed' || G.jobVisits(j.id).some(v => v.status === 'done')))
      || G.jobVisits(j.id).some(v => v.status === 'done' && !v.invoiceId && (v.extras || []).length))));
  // range (optional, the bulk page's "More", Sunday pack 14 Dec): only work done from … to … (a visit's date; a fixed-price
  // job by the date of its last finished visit). Each row also says which voided invoices its work was on before (voided):
  // that work is billable again, and the bulk page leaves such a customer unticked until the person ticks them.
  // A row per customer. Work that was on an invoice since voided is billable again, and is told apart visit by visit (audit,
  // 15 Dec): newData is the customer's other work, voidData that work only, part(withNew, withVoided) either or both.
  G.unbilled = function (range) {
    const by = {};
    db.jobs.filter(G.jobReadyToInvoice).forEach(j => { (by[j.customerId] = by[j.customerId] || []).push(j); });
    return Object.entries(by).map(([cid, jobs]) => {
      const data = G.buildInvoiceFromJobs(cid, jobs, range);
      const dates = data.visitIds.map(id => (G.get('visits', id) || {}).date).filter(Boolean).sort();
      const vd = voidedWork(data), some = vd.nums.length > 0;
      const others = { visits: new Set(data.visitIds.filter(id => !vd.visits.has(id))), jobs: new Set(data.items.filter(it => it.part === 'price' && !vd.jobs.has(it.jobId)).map(it => it.jobId)) };
      const part = (withNew, withVoided) => withNew && withVoided ? data : !withNew && !withVoided ? null
        : G.buildInvoiceFromJobs(cid, jobs, range, withNew ? vd : others);
      const newData = some ? part(true, false) : data, voidData = some ? part(false, true) : null;
      const tot = d => d && d.items.length ? G.calcDoc(d).total : 0;
      return { cid, jobs, data, total: tot(data), since: dates[0] || jobs[0].created, voided: vd.nums, voidedCount: vd.visits.size + vd.jobs.size,
        newData, newTotal: tot(newData), voidData, voidTotal: tot(voidData), part };
    }).filter(r => r.data.items.length).sort((a, b) => a.since.localeCompare(b.since));
  };
  // The visits (and fixed-price jobs) of this work that a voided invoice held, and that invoice's numbers.
  function voidedWork(data) {
    const vs = new Set(data.visitIds), js = new Set(data.items.filter(it => it.part === 'price').map(it => it.jobId));
    const held = i => [...(i.visitsAtVoid || []), ...(lineVisits(i.items) || [])];
    const out = { visits: new Set(), jobs: new Set(), nums: [] };
    db.invoices.filter(i => i.status === 'void').forEach(i => { let hit = false;
      held(i).forEach(id => { if (vs.has(id)) { out.visits.add(id); hit = true; } });
      js.forEach(id => { const j = G.get('jobs', id); if (j && heldPrice(i, j)) { out.jobs.add(id); hit = true; } });
      const n = i.num ? String(i.num) : 'draft'; if (hit && !out.nums.includes(n)) out.nums.push(n); });
    return out;
  }
  const inRange = (d, from, to) => (!from || d >= from) && (!to || d <= to);
  G.inRange = inRange;
  G.jobExpenses = (jid, from, to) => r2(db.expenses.filter(e => e.jobId === jid && inRange(e.date, from, to)).reduce((s, e) => s + (+e.amount || 0) - (+e.tax || 0), 0));
  // Net revenue (after discount, before tax) of one invoice that belongs to one job.
  // Lines carry jobId when built from jobs; older invoices are split in proportion to each job's price.
  G.invoiceJobShare = function (inv, jid) {
    const jobs = inv.jobIds || []; if (!jobs.includes(jid)) return 0;
    const t = G.calcDoc(inv), net = t.sub - t.disc; if (!t.sub) return 0;
    const tagged = inv.items.filter(i => i.jobId);
    if (tagged.length) {
      const mine = inv.items.filter(i => i.jobId === jid).reduce((a, i) => a + (+i.qty || 0) * (+i.price || 0), 0);
      return r2(net * mine / t.sub);
    }
    if (jobs.length === 1) return r2(net);
    const weight = id => { const j = G.get('jobs', id); return j ? Math.max(0.01, G.calcDoc(j).sub) : 0.01; };
    const all = jobs.reduce((a, id) => a + weight(id), 0);
    return r2(net * weight(jid) / all);
  };
  G.jobMinutes = (jid, from, to) => db.timesheets.filter(t => t.jobId === jid && (!from || t.date >= from) && (!to || t.date <= to)).reduce((s, t) => s + (+t.minutes || 0), 0);
  G.jobLabour = (jid, from, to) => r2(G.jobMinutes(jid, from, to) / 60 * (+db.settings.labourRate || 0));
  G.fmtHours = m => { m = Math.round(m || 0); return m < 60 ? m + ' min' : Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + pad(m % 60) + 'm' : ''); };
  G.jobInvoiced = (jid, from, to) => r2(G.jobInvoices(jid).filter(i => i.status === 'open' && inRange(i.issued, from, to)).reduce((s, i) => s + G.invoiceJobShare(i, jid), 0));
  // One definition of job profit everywhere: revenue − expenses (before tax) − labour.
  G.jobProfit = (jid, from, to) => { const rev = G.jobInvoiced(jid, from, to), exp = G.jobExpenses(jid, from, to), lab = G.jobLabour(jid, from, to); return { rev, exp, lab, profit: r2(rev - exp - lab), margin: rev ? Math.round((rev - exp - lab) / rev * 100) : null, mins: G.jobMinutes(jid, from, to) }; };
  // What one visit is worth (before tax): the job's price per visit, or, for a fixed-price job,
  // its whole price counted once — on the last completed visit, else the last planned one.
  G.visitValue = function (v) {
    const j = G.get('jobs', v && v.jobId);
    if (!j || j.billing === 'none' || j.status === 'cancelled') return 0;
    const ex = r2((v.extras || []).reduce((s, it) => s + (+it.qty || 1) * (+it.price || 0), 0));
    if (j.billing !== 'fixed') { const t = G.calc(v.items || j.items, j.discount, j.discountPct, j.discMode, 0); return r2(t.sub - t.disc + ex); }
    const t = G.calcDoc(j), n = r2(t.sub - t.disc);
    const vs = G.jobVisits(j.id), fin = vs.filter(x => x.status === 'done');
    const last = fin.length ? fin[fin.length - 1] : vs[vs.length - 1];
    return r2((last && last.id === v.id ? n : 0) + ex);
  };
  // A day's visits (DEFINITIONS.md, "Visits on a day"; owner, 16 Dec: one rule everywhere): every visit but skipped ones, a
  // cancelled job's left out. Today's card and Tomorrow, the week strip, the Schedule (month, week, Route bar) and the web
  // boards all count by G.countsInDay, so their numbers can't drift apart.
  G.countsInDay = v => v.status !== 'skipped' && (G.get('jobs', v.jobId) || {}).status !== 'cancelled';
  G.dayVisits = () => { const m = {}; db.visits.forEach(v => { if (G.countsInDay(v)) (m[v.date] = m[v.date] || []).push(v); }); return m; };
  G.dayVisitCount = (m = G.dayVisits()) => { const n = {}; Object.keys(m).forEach(d => { n[d] = m[d].length; }); return n; };
  // Skipped visits named apart with their number, never in the count (owner, 16 Dec): "3 · 1 skipped"; a day whose every
  // visit is skipped says "all 4 skipped" (the owner's wording), never 0 or "all done" — one visit: "1 skipped".
  // vs: one day's visits (G.visitsOn: a cancelled job's left out).
  G.skippedIn = vs => vs.filter(v => v.status === 'skipped').length;
  G.allSkipped = vs => vs.length > 0 && !vs.some(G.countsInDay);
  G.allSkippedText = (k, cap) => k === 1 ? '1 skipped' : `${cap ? 'All' : 'all'} ${k} skipped`;
  G.dayHead = vs => G.allSkipped(vs) ? G.allSkippedText(G.skippedIn(vs)) : G.dotText([String(vs.filter(G.countsInDay).length), G.skippedIn(vs) ? `${G.skippedIn(vs)} skipped` : '']);
  // A line of parts joined by " · " (empty parts left out). G.dotLine keeps each part whole, so a long line wraps only after a
  // dot, never inside "1 skipped" (owner, 16 Dec: the Route bar at 360 px).
  G.dotText = parts => parts.filter(Boolean).join(' · ');
  G.dotLine = parts => parts.filter(Boolean).map((x, i, a) => `<span class="nw">${h(x)}${i < a.length - 1 ? ' ·' : ''}</span>`).join(' ');
  G.visitsOn = date => db.visits.filter(v => v.date === date && (G.get('jobs', v.jobId) || {}).status !== 'cancelled')
    // Drive order first (stops not given a place yet come after them), then by time.
    .sort((a, b) => (G.ord(a) == null ? 1e9 : G.ord(a)) - (G.ord(b) == null ? 1e9 : G.ord(b)) || (a.time || '99').localeCompare(b.time || '99'));

  // Build one invoice for a customer from everything ready to bill on the given jobs.
  // skip (optional): { visits, jobs } (Sets) left out — the bulk page bills a customer's new work and the work that was on a
  // voided invoice apart.
  G.buildInvoiceFromJobs = function (customerId, jobs, range, skip) {
    const inR = d => !range || inRange(d || '', range.from, range.to), sv = v => !(skip && skip.visits.has(v.id));
    const items = [], visitIds = [], jobIds = [];
    let discount = 0;
    const perVisitLines = db.settings.invoiceLines !== 'combined';
    jobs.forEach(j => {
      const where = (G.property(j.propertyId) || {}).address;
      if (j.billing === 'per_visit' || j.billing === 'monthly') {
        const vs = G.billableVisits(j).filter(v => inR(v.date) && sv(v)); if (!vs.length) return;
        const line = (it, v, desc) => ({ desc: desc || it.desc, qty: +it.qty || 1, price: it.price === '' ? '' : +it.price || 0, taxable: it.taxable !== false, date: v ? v.date : undefined, where, jobId: j.id, serviceId: it.serviceId || '', visitIds: v ? [v.id] : [] });
        // A visit with its own price (N1) is always its own line(s); the rest follow the job's price.
        const plain = perVisitLines ? [] : vs.filter(v => !v.items);
        if (plain.length) {
          const dates = plain.map(v => fmtShort(v.date)).join(', ');
          j.items.forEach((it, n) => items.push({ desc: it.desc + (n === 0 ? ` — ${plain.length} visit${plain.length > 1 ? 's' : ''} (${dates})` : ''), qty: r2((+it.qty || 1) * plain.length), price: it.price === '' ? '' : +it.price || 0, taxable: it.taxable !== false, where, jobId: j.id, serviceId: it.serviceId || '' , visitIds: plain.map(v => v.id) }));
        }
        vs.forEach(v => {
          if (perVisitLines || v.items) (v.items || j.items).forEach(it => items.push(line(it, v)));
          (v.extras || []).forEach(it => items.push(line(it, v)));
          discount += visitDisc(j, v);
          visitIds.push(v.id);
        });
        jobIds.push(j.id);
      } else if (j.billing === 'fixed') {
        // A fixed-price job is billed in pieces: its price once, and each finished visit with its extras (replay Day 13-15,
        // owner 14 Dec). skip.jobs leaves out the price, skip.visits a visit: work a voided invoice held waits on its own,
        // and an extra on a visit finished after that void is new work, billed with the rest.
        const done = G.jobVisits(j.id).filter(v => v.status === 'done' && !v.invoiceId);
        if (range && !inR((done[done.length - 1] || {}).date || (j.completedAt ? String(j.completedAt).slice(0, 10) : ''))) return;
        const mine = done.filter(sv), price = !G.fixedPriceBilled(j) && !(skip && skip.jobs.has(j.id));
        // The fixed price is billed once; extras added on any visit are always billed too, also after
        // the job's own invoice was made (never silently unbilled — CRM study, D4).
        if (price) { j.items.forEach(it => items.push(Object.assign({}, it, { date: (done[done.length - 1] || {}).date || '', where, jobId: j.id, visitIds: mine.map(v => v.id), part: 'price' }))); discount += jobDisc(j); }
        mine.forEach(v => (v.extras || []).forEach(it => items.push({ desc: it.desc, qty: +it.qty || 1, price: +it.price || 0, taxable: it.taxable !== false, date: v.date, where, jobId: j.id, visitIds: [v.id], part: 'extra' })));
        mine.forEach(v => visitIds.push(v.id));
        if (price || mine.length) jobIds.push(j.id);
      }
    });
    // Each job brings its own discount in dollars (the same amount the job page shows, per visit for
    // recurring work). The customer's % is only a starting value on new quotes, jobs and invoices.
    return { customerId, items, visitIds, jobIds, discount: r2(discount), discountPct: 0 };
  };
  const jobDisc = j => G.calc(j.items, j.discount, j.discountPct, j.discMode, 0).disc;
  // The job's discount applies to the visit's own price; extras are charged in full.
  const visitDisc = (j, v) => v.items ? G.calc(v.items, j.discount, j.discountPct, j.discMode, 0).disc : jobDisc(j);
  // What this visit is charged (N1): its own price or the job's, plus its extras. Before tax.
  G.visitLines = v => { const j = G.get('jobs', v.jobId) || { items: [] }; return { base: j.billing === 'fixed' ? [] : (v.items || j.items || []), extras: v.extras || [] }; };
  // Next number for invoices, quotes and jobs: always above the highest number already used, so a
  // number is never handed out twice (also after a restore or import). Gaps are not refilled; the one
  // exception is a deleted draft invoice that held the highest number (see G.deleteInvoice).
  // Sync groundwork build 3 (24 Nov 2026): a number is given when the document is issued, never to a draft.
  // Invoices: on being made final (created final, Finalize, a payment on a draft). Quotes: when they first
  // leave the phone (marked sent / approved / declined, a deposit recorded, the PDF opened to share). Jobs:
  // when made. One seam for all three: in step 2 the number comes from the server's counter here instead
  // (and an invoice waits as "Ready to issue" while there is no signal). Count up from the highest; a gap
  // stays a gap (a deleted draft has no number to give back). Drafts made before 24 Nov keep theirs.
  const NUMBER_KEY = { invoices: 'nextInvoice', quotes: 'nextQuote', jobs: 'nextJob' };
  // Step 2 build 3: with sync on, the number comes from the server's counter: the document is marked
  // "Ready to issue" (numberPending) and the next sync gets its number — at once with signal, later without.
  G.issueNumber = (doc, col) => {
    if (doc && !doc.num) {
      if (G.syncOn && G.syncOn()) { doc.numberPending = col; if (G.syncSoon) G.syncSoon(1500); return 0; }
      doc.num = G.nextNum(col, NUMBER_KEY[col]); doc.numberedAt = Date.now();
    }
    return doc ? doc.num : 0; };
  G.NUMBER_KEY = NUMBER_KEY;
  // With sync on, the next number as this device can see it (Settings' read-only line, owner 10 Dec): past every number on a
  // live document and on one kept in Deleted items. The server gives it (018: past the counter, every live number and every
  // number ever given), so this is what the server will give unless another device has just taken one.
  G.nextNumSeen = col => 1 + Math.max(0, ...db[col].map(x => +x.num || 0), ...(db.deleted || []).flatMap(e => ((e.items || {})[col] || []).map(x => +x.num || 0)));
  // "#1052", or "Draft" while a document has no number yet.
  G.docNo = d => d && d.num ? '#' + d.num : d && d.numberPending ? 'Ready to issue' : 'Draft';
  G.jobNo = j => j && j.num ? '#' + j.num : '#—';   // a job made with sync on and no signal gets its number on the next sync
  // Text saved INTO a record (a payment's note, a refund's note, a Deleted items label) must stay right after a
  // waiting document gets its number, so it never says "Ready to issue" or "Draft": "invoice #1052" once numbered,
  // else "invoice dated Nov 25, 2026" (its issue or creation date). Screens use G.docNo, which follows the number.
  G.docRef = (d, word) => d && d.num ? `${word} #${d.num}` : `${word} dated ${fmtDateY((d && (d.issued || d.created)) || today())}`;
  G.jobRef = j => j && j.num ? 'Job #' + j.num : 'Job';
  // Sort newest number first with drafts (no number) on top.
  G.byNumDesc = (a, b) => (+b.num || Infinity) - (+a.num || Infinity) || (b.createdAt || 0) - (a.createdAt || 0);
  G.nextNum = (col, key) => {
    const S = db.settings, used = db[col].reduce((m, x) => Math.max(m, +x.num || 0), 0);
    if (!(+S[key] > used)) S[key] = used + 1; return S[key]++;
  };
  G.createInvoice = function (data) {
    const S = db.settings, issued = data.issued || today();
    const term = data.payTerm || G.custTerm(data.customerId);
    const inv = G.add('invoices', Object.assign({ discount: 0, discountPct: 0, issued, due: addDays(issued, G.termDays(term)), payTerm: term, status: 'open', notes: '', jobIds: [], created: today() }, data));
    if (inv.status !== 'draft') G.issueNumber(inv, 'invoices');   // a draft has no number until it is issued
    // Defect fix (7 Dec): a visit is linked by its line. A visit whose line was taken off before saving is not billed.
    const billed = lineVisits(inv.items); if (billed) inv.lineLinks = true;   // this invoice's lines say which visits they bill
    (data.visitIds || []).forEach(id => { const v = G.get('visits', id); if (v && (!billed || billed.has(id))) v.invoiceId = inv.id; });
    // Deposit collected on the quote this work came from → "Deposit collected" on this invoice.
    if (inv.status !== 'draft') G.linkDepositsFor(inv);
    delete inv.visitIds;
    if (inv.status === 'open' && S.autoApplyCredit) G.applyCredit(inv);
    return inv;
  };
  // The visits an invoice's lines bill (lines made since 7 Dec carry them); null when none does.
  const lineVisits = items => { if (!(items || []).some(it => Array.isArray(it.visitIds))) return null;
    const set = new Set(); items.forEach(it => (it.visitIds || []).forEach(id => set.add(id))); return set; };
  G.lineVisits = lineVisits;
  // After an invoice's lines are edited: a visit whose line is gone is free again (back in To invoice). Only for an
  // invoice made since the fix (lineLinks); one made before, or typed by hand, keeps its links as they are.
  G.relinkVisits = inv => { if (inv.status === 'void' || !inv.lineLinks) return; const billed = lineVisits(inv.items) || new Set();
    db.visits.forEach(v => { if (v.invoiceId === inv.id && !billed.has(v.id)) v.invoiceId = ''; }); };
  G.voidInvoice = function (inv) {
    inv.status = 'void';
    inv.visitsAtVoid = db.visits.filter(v => v.invoiceId === inv.id).map(v => v.id);   // which work it held (bulk invoicing flags it)
    db.visits.forEach(v => { if (v.invoiceId === inv.id) v.invoiceId = ''; });
    // Money received on a voided invoice becomes customer credit (or a held deposit again): every
    // allocation on it is reversed. Used later as credit it is a new "credit" allocation.
    liveAllocs(inv.id).forEach(a => reverse(a, netOf(a), 'void'));
    (db.refunds || []).forEach(x => { if (x.invoiceId === inv.id) { x.invoiceId = ''; x.note = (x.note ? x.note + ' · ' : '') + `was on void ${G.docRef(inv, 'invoice')}`; } });
  };
  G.deleteInvoice = function (inv) {
    inv.visitIdsAtDelete = db.visits.filter(v => v.invoiceId === inv.id).map(v => v.id);   // so Restore can link them again
    db.visits.forEach(v => { if (v.invoiceId === inv.id) v.invoiceId = ''; });
    G.remove('allocations', a => a.invoiceId === inv.id);   // (a draft holds no money; kept as a guard)
    G.remove('refunds', x => x.invoiceId === inv.id);
    G.remove('invoices', x => x.id === inv.id);   // (build 3: drafts have no number, so none is given back)
  };

  // ---------- phone numbers ----------
  // Stored as text "+1" + 10 digits. Pasted shapes are cleaned: brackets, dashes, spaces, a leading 1,
  // and spreadsheet numbers like "4372315301.0". Anything that still is not 10 digits is kept exactly
  // as typed (never lost, never blocks a save) and flagged with G.phoneOk() === false.
  G.phoneClean = raw => {
    let s = String(raw == null ? '' : raw).trim(); if (!s) return '';
    if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, '');
    if (/^\d(\.\d+)?e\+?\d+$/i.test(s) && isFinite(+s)) s = String(Math.round(+s));
    let d = s.replace(/\D/g, '');
    if (d.length === 11 && d[0] === '1') d = d.slice(1);
    // A real number's area code and exchange never start with 0 or 1 (replay Day 23: "+1 905 555 0123" typed digit by digit
    // was taken as complete at 10 digits — the country code's 1 counted as the number's first digit — and formatted wrong).
    return d.length === 10 && /^[2-9]\d{2}[2-9]/.test(d) ? '+1' + d : s;
  };
  G.phoneOk = p => !p || /^\+1[2-9]\d{2}[2-9]\d{6}$/.test(String(p));   // the same rule as phoneClean (Day 23): a number saved wrong before is flagged
  // The Optimize mark (replay Day 4): a short fingerprint of a text (FNV-1a, 32 bits), telling whether two are the same
  // without keeping either. (G.fingerprint, in history.js, is the importer's own and stays as it is.)
  G.optMark = s => { let x = 0x811c9dc5; for (const ch of String(s)) { x ^= ch.codePointAt(0); x = Math.imul(x, 0x01000193) >>> 0; } return 'o' + x.toString(16).padStart(8, '0'); };
  G.phoneFmt = p => { const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(String(p || '')); return m ? `+1-${m[1]}-${m[2]}-${m[3]}` : String(p || ''); };

  // Next visit of a job: the next scheduled date; if only missed visits are left, the oldest missed
  // one (overdue). null for a job that is not active.
  G.jobNext = j => {
    if (!j || j.status !== 'active') return null;
    const vs = G.jobVisits(j.id).filter(v => v.status === 'scheduled');
    const up = vs.find(v => v.date >= today());
    if (up) return { date: up.date, paused: !!(j.rule && j.rule.paused) };
    if (vs.length) return { date: vs[0].date, overdue: true };
    return { none: true, paused: !!(j.rule && j.rule.paused) };
  };
  G.nextText = n => !n ? '' : n.none ? (n.paused ? 'paused' : 'not scheduled') : (n.overdue ? 'overdue since ' : '') + G.fmtShort(n.date) + (n.paused ? ' (paused)' : '');

  function linkDeposits(inv, qids) {
    let need = G.balanceOf(inv);
    db.payments.filter(p => p.customerId === inv.customerId && p.quoteId && !p.released && !p.voided && qids.has(p.quoteId) && G.unallocated(p) > 0.004)
      .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt || 0) - (b.createdAt || 0)).forEach(p => {
        if (need <= 0) return; const x = Math.min(need, G.unallocated(p)); allocate(p, inv, x, 'deposit'); need = r2(need - x);
      });
  }
  G.linkDepositsFor = inv => { const qids = new Set([inv.quoteId].concat((inv.jobIds || []).map(j => (G.get('jobs', j) || {}).quoteId)).filter(Boolean)); if (qids.size) linkDeposits(inv, qids); };
  // ---------- payments & credit ----------
  // Customer paid $X: one payment; it pays the oldest invoices first, anything extra stays as credit.
  G.applyPayment = function (customerId, amount, date, method, ref) {
    let left = r2(amount); const made = [];
    const open = db.invoices.filter(i => i.customerId === customerId && G.isOpenInv(i)).sort((a, b) => (a.due || a.issued).localeCompare(b.due || b.issued) || a.num - b.num);
    const p = G.add('payments', { customerId, date, amount: left, method, ref: ref || '', note: '' });
    for (const inv of open) {
      if (left <= 0) break;
      const amt = Math.min(left, G.balanceOf(inv)); if (amt <= 0) continue;
      made.push(allocate(p, inv, amt, 'paid')); left = r2(left - amt);
    }
    if (!made.length) p.note = 'Credit';
    return { made, left, payment: p };
  };
  // Payment on one invoice; anything above its balance stays on the payment as credit.
  G.payInvoice = function (inv, amount, date, method, ref) {
    const bal = G.balanceOf(inv), amt = r2(amount), applied = Math.min(amt, bal);
    if (inv.status === 'draft') { inv.status = 'open'; G.issueTax(inv); G.issueNumber(inv, 'invoices'); }
    const p = G.add('payments', { customerId: inv.customerId, date, amount: amt, method, ref: ref || '', note: amt > applied ? `Overpayment on ${inv.num ? '#' + inv.num : G.docRef(inv, 'invoice')}` : '' });
    if (applied > 0) allocate(p, inv, applied, 'paid');
    return r2(amt - applied);
  };
  // Use credit (money not on any invoice, not a held deposit) on an invoice, oldest first.
  G.applyCredit = function (inv) {
    let need = Math.min(G.balanceOf(inv), G.customerCredit(inv.customerId)), used = 0;
    const credits = db.payments.filter(p => p.customerId === inv.customerId && !p.voided && !G.isHeld(p) && G.unallocated(p) > 0.004)
      .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt || 0) - (b.createdAt || 0));
    for (const p of credits) {
      if (need <= 0) break;
      const x = Math.min(need, G.unallocated(p)); allocate(p, inv, x, 'credit'); need = r2(need - x); used += x;
    }
    return r2(used);
  };

  // ---------- deleting ----------
  G.deleteCustomer = function (cid) {
    const jobIds = new Set(db.jobs.filter(j => j.customerId === cid).map(j => j.id));
    G.remove('visits', v => jobIds.has(v.jobId));
    G.remove('timesheets', t => jobIds.has(t.jobId));
    ['jobs', 'quotes', 'invoices', 'payments', 'refunds', 'properties', 'notes'].forEach(k => G.remove(k, x => x.customerId === cid));
    db.expenses.forEach(e => { if (jobIds.has(e.jobId)) e.jobId = ''; if (e.customerId === cid) e.customerId = ''; });
    G.remove('customers', c => c.id === cid);
  };

  // ---------- Remove for good (owner, 24 Nov 2026) ----------
  // A customer who asks to be forgotten. No invoices, payments or refunds: everything about them is erased —
  // records, photos, and their entries in Deleted items (nothing to put back). With money records: the
  // person is erased (name, phone, email, addresses, notes, photos, references) and the invoices, payments
  // and refunds stay under "Removed customer", because tax rules keep business records for 6 years after the
  // end of the tax year. Once that has passed, they are listed as ready to erase (G.erasableRemoved).
  // Each removal is kept as { cid, at, by, full } in settings.erasures (ids only, nothing personal) and is
  // done again after a Restore, so an older backup cannot bring the person back.
  G.hasMoneyRecords = cid => db.invoices.some(i => i.customerId === cid && i.status !== 'draft') || db.payments.some(p => p.customerId === cid) || (db.refunds || []).some(x => x.customerId === cid);
  const scrubLog = (cid, jobIds, name) => {
    const mine = o => o && (o.customerId === cid || o.id === cid || (o.jobId && jobIds.has(o.jobId)));
    // Build 8: this customer's records deleted earlier (ordinary deletes, kept in Deleted items) are now removed for good
    // too, so nobody's phone can bring them back from an older copy of the log.
    if (forGoodNow) db.deleted.forEach(e => Object.keys(e.items || {}).forEach(col => (e.items[col] || []).forEach(o => {
      if (!mine(o) || !o.id || !Array.isArray(db[col]) || G.get(col, o.id)) return;
      let t = db.tombstones.find(y => y.col === col && y.rid === o.id);
      if (!t) { t = { id: uid(), col, rid: o.id }; db.tombstones.push(t); if (index.tombstones) index.tombstones.set(t.id, t); }
      Object.assign(t, { at: Date.now(), by: G.userId(), forGood: true }); G.dirtyMark(col, o.id); })));
    G.remove('deleted', e => Object.keys(e.items || {}).some(col => (e.items[col] || []).some(mine))
      || (e.change || []).some(c => mine(c.before) || mine(c.after)));   // Undo entries (build 4) hold copies too
    if (name && name.length >= 3) db.deleted.forEach(e => { if (e.label && e.label.includes(name)) e.label = e.label.split(name).join('Removed customer'); });
  };
  // What erasing a customer who has money records empties in each kind of record (shared with the clean-up of a stale
  // phone's own changes after a sync, build 8).
  const SCRUB = {
    jobs: j => { j.notes = ''; j.propertyId = ''; delete j.jobInstructions; },
    visits: v => { v.notes = ''; v.photos = []; delete v.signatureId; },
    quotes: q => { q.notes = ''; q.propertyId = ''; (q.items || []).forEach(it => { delete it.where; }); },
    invoices: i => { i.notes = ''; (i.items || []).forEach(it => { delete it.where; }); },
    payments: p => { p.ref = ''; },
    refunds: x => { x.ref = ''; x.note = ''; },
    pastInvoices: p => { p.name = 'Removed customer'; p.address = ''; } };
  const ofErased = (cid, jobIds) => (col, x) => col === 'visits' ? jobIds.has(x.jobId) : x.customerId === cid;
  // After a sync (build 8): changes made on this phone that are still waiting to be sent, to records of a customer the
  // owner removed for good, are emptied the same way before they go — so an out-of-date phone never sends a person's
  // details back. (A record deleted for good the server refuses anyway; its copy then comes back deleted.)
  G.scrubErasedChanges = keys => { const list = db.settings.erasures || []; if (!list.length || !keys.length) return 0; let n = 0;
    list.forEach(e => { const jobIds = new Set(db.jobs.filter(j => j.customerId === e.cid).map(j => j.id)), mine = ofErased(e.cid, jobIds);
      keys.forEach(k => { const i = k.indexOf('\u0000'), col = k.slice(0, i), x = SCRUB[col] && G.get(col, k.slice(i + 1)); if (x && mine(col, x)) { SCRUB[col](x); n++;
        // build 10 fix: a visit's patch base loses the note's text too, so the person's words never travel — the note then
        // counts as changed here and the newer change (this emptying) wins on the server; the base keeps the photo and
        // signature ids (no words) so their removal goes up as a removal
        const b = col === 'visits' && dev.sync && dev.sync.visitBase && dev.sync.visitBase[x.id]; if (b) delete b.notes; } }); });
    return n; };
  G.eraseCustomer = function (cid, opt = {}) {
    forGoodNow = true;
    try { return erase(cid, opt); } finally { forGoodNow = false; }
  };
  function erase(cid, opt) {
    const c = db.customers.find(x => x.id === cid);
    // Leads (019): the person's leads go too, for good (they hold no money); their pictures with them, unless on a property
    if (G.leadRemoveForGood) G.leadsOfCustomer(cid).forEach(lid => { if (G.get('leads', lid)) G.leadRemoveForGood(lid, { at: opt.at, by: opt.by }); });
    const jobIds = new Set(db.jobs.filter(j => j.customerId === cid).map(j => j.id).concat(opt.jobIds || []));
    // Their photos (visits, properties — also the copies kept in Deleted items): erased here and, with sync, on the
    // server too (sync build 5, G.photosGone). A business receipt on an expense is not theirs and stays.
    const cand = new Set(), pv = v => { if (!v) return; (v.photos || []).forEach(p => cand.add(p.id)); if (v.signatureId) cand.add(v.signatureId); };
    const pp = p => { if (p) (p.photos || []).forEach(x => cand.add(x.id)); };
    db.visits.forEach(v => { if (jobIds.has(v.jobId)) pv(v); }); db.properties.forEach(p => { if (p.customerId === cid) pp(p); });
    db.deleted.forEach(e => { Object.values(e.items || {}).forEach(list => (list || []).forEach(o => { if (o && o.jobId && jobIds.has(o.jobId)) pv(o); if (o && o.customerId === cid) pp(o); }));
      (e.change || []).forEach(ch => [ch.before, ch.after].forEach(o => { if (o && o.jobId && jobIds.has(o.jobId)) pv(o); if (o && o.customerId === cid) pp(o); })); });
    const name = c && c.name !== 'Removed customer' ? c.name : '';
    const full = opt.full != null ? opt.full : !G.hasMoneyRecords(cid);
    if (full) {
      G.deleteCustomer(cid);
    } else {
      if (c) { Object.keys(c).forEach(k => { if (!['id', 'createdAt', 'by', 'updatedAt', 'updatedBy', 'created'].includes(k)) delete c[k]; });
        Object.assign(c, { name: 'Removed customer', archived: true, tags: [], removed: { at: (c.removed && c.removed.at) || opt.at || Date.now(), by: (c.removed && c.removed.by) || opt.by || G.userId() } }); }
      G.remove('properties', p => p.customerId === cid);
      G.remove('notes', n => n.customerId === cid);
      const mine = ofErased(cid, jobIds);
      Object.keys(SCRUB).forEach(col => (db[col] || []).forEach(x => { if (mine(col, x)) SCRUB[col](x); }));
    }
    scrubLog(cid, jobIds, name);
    const S = db.settings; S.erasures = (S.erasures || []).filter(e => e.cid !== cid);
    S.erasures.push({ cid, at: opt.at || Date.now(), by: opt.by || G.userId(), full: !!full });
    rebuildIndex();
    const left = G.photoRefs(), gone = [...cand].filter(id => !left.has(id));
    if (gone.length && G.photosGone) G.photosGone(gone);
    return full;
  };
  // Removed customers whose money records are past the 6-year mark: the latest record's tax year + 6 years.
  G.eraseReadyOn = cid => {
    const ds = db.invoices.filter(i => i.customerId === cid).map(i => i.issued || i.created || '')
      .concat(db.payments.filter(p => p.customerId === cid).map(p => p.date), (db.refunds || []).filter(x => x.customerId === cid).map(x => x.date)).filter(Boolean).sort();
    const last = ds[ds.length - 1]; return last ? `${+last.slice(0, 4) + 6}-12-31` : '';
  };
  G.erasableRemoved = () => db.customers.filter(c => c.removed && G.eraseReadyOn(c.id) && G.eraseReadyOn(c.id) < today());
  // After a Restore: removals made on this phone are done again (the backup may be from before them).
  G.reapplyErasures = list => (list || []).forEach(e => G.eraseCustomer(e.cid, { full: e.full, at: e.at, by: e.by }));

  // Which price-list service a line belongs to: its serviceId, else a service whose name starts the
  // description ("Grass Cutting - front only" → "Grass cutting"), else the cleaned-up description.
  G.serviceOf = it => {
    if (it.serviceId && G.get('services', it.serviceId)) return G.get('services', it.serviceId);
    const d = String(it.desc || '').toLowerCase().trim();
    return db.services.slice().sort((a, b) => b.name.length - a.name.length).find(s => d.startsWith(s.name.toLowerCase())) || null;
  };
  G.serviceKey = it => { const s = G.serviceOf(it); if (s) return s.name;
    const k = String(it.desc || '').split(/ — | - |\(/)[0].trim(); return k ? k.charAt(0).toUpperCase() + k.slice(1).toLowerCase() : 'Other'; };

  // ---------- export / import ----------
  // This phone's own lock and backup password: never written into a backup file, and never taken from
  // one. A restore keeps the phone's own values (same phone: PIN and backup password keep working; new
  // phone: no PIN until one is set; forgotten PIN: clear the data and restore — no PIN comes back).
  // Before 25 Nov the PIN's hash and length were in every backup (crackable offline: 4–6 digits).
  const PHONE_ONLY = PHONE_KEYS;   // (5.0.23: PIN and backup password; build 4: every phone setting)
  G.PHONE_ONLY = PHONE_ONLY;
  G.exportData = async function (withPhotos) {
    await G.flush();
    const out = JSON.parse(JSON.stringify(db));
    if (out.settings) PHONE_ONLY.forEach(k => { delete out.settings[k]; });
    out.exportedAt = new Date().toISOString();
    if (withPhotos) {
      out.photos = {};
      for (const k of await G.photoKeys()) { const b = await G.photoGet(k); if (b) out.photos[k] = await blobToDataURL(b); }
    }
    return JSON.stringify(out);
  };
  G.importData = async function (text) {
    const d = JSON.parse(text);
    let data;
    if (d.version >= 2 && Array.isArray(d.customers)) data = d;
    else if (d.settings && Array.isArray(d.clients)) data = migrateV1(d);
    else throw new Error('Not a Garuda CRM backup');
    const photos = d.photos || {}; delete data.photos; delete data.exportedAt;
    // Phone settings in the file (an older backup) are dropped by bindPhone; this phone's own stay (build 4).
    const erased = (db.settings.erasures || []).slice(), leadsErased = (db.settings.leadErasures || []).slice();
    data.settings = data.settings || {};
    await G.replaceAll(data);
    // B2 (24 Nov): the backup's photos first, then this phone's removals, then one clean-up of every photo
    // nothing points to — after every restore (also the phone's own photos the restored data does not use).
    // Photos in a backup are embedded images only; anything else (e.g. a web address) is ignored.
    for (const [k, url] of Object.entries(photos)) if (/^data:image\/[\w.+-]+;base64,/.test(String(url))) await G.photoPut(k, await (await fetch(url)).blob());
    if (erased.length) G.reapplyErasures(erased);
    // Leads removed for good on this phone (019): removed again, and kept on the list
    if (leadsErased.length && G.reapplyLeadErasures) { G.reapplyLeadErasures(leadsErased); const S = db.settings, l = S.leadErasures || (S.leadErasures = []);
      leadsErased.forEach(e => { if (!l.some(x => x.lid === e.lid)) l.push(e); }); }
    G.save(); await G.flush(); await G.cleanPhotos();
    return data;
  };
  function blobToDataURL(b) { return new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); }); }
  G.blobToDataURL = blobToDataURL;

  // Password-protected backups (AES-GCM, key from the password with PBKDF2).
  const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  async function keyFrom(pass, salt) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 150000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  G.encrypt = async (text, pass) => {
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(pass, salt), new TextEncoder().encode(text));
    // Chunked base64 so large backups don't overflow the call stack.
    const bytes = new Uint8Array(ct); let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return JSON.stringify({ garudaEncrypted: 1, salt: b64(salt), iv: b64(iv), data: btoa(bin) });
  };
  G.isEncrypted = text => { try { return !!JSON.parse(text).garudaEncrypted; } catch (e) { return false; } };
  G.decrypt = async (text, pass) => {
    const o = JSON.parse(text);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, await keyFrom(pass, unb64(o.salt)), unb64(o.data));
    return new TextDecoder().decode(pt);
  };

  G.hashPin = async (pin, saltB64) => {
    const salt = saltB64 ? unb64(saltB64) : crypto.getRandomValues(new Uint8Array(16));
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' }, base, 256);
    return 'pbkdf2$' + b64(salt) + '$' + b64(bits);
  };
  G.checkPin = async (pin, stored) => {
    if (!stored) return true;
    if (stored.startsWith('pbkdf2$')) return (await G.hashPin(pin, stored.split('$')[1])) === stored;
    return (await G.sha256(pin)) === stored;
  };
  G.sha256 = async s => {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('garuda:' + s));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  };

  // Simple CSV parser (quotes, commas, newlines inside quotes).
  G.parseCSV = function (text) {
    const rows = []; let row = [], cur = '', q = false;
    text = text.replace(/^﻿/, '');
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
      else cur += c;
    }
    if (cur || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(r => r.some(x => x.trim()));
  };
  G.toCSV = rows => rows.map(r => r.map(v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"').join(',')).join('\n');
})(window.G);

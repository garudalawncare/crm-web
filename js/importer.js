/* Import from the old app (sync step 2, build 6, 25 Nov 2026). One screen, More → Import from your old app.
   The owner picks the old app's exports — a customer list, invoices + invoice lines (CSV or Excel) — and sees
   a preview before anything is saved. Built around the CUTOVER DATE (a business setting, chosen by the owner):
   - before it is history: old invoices are kept apart (past seasons: reports only — no balances, reminders,
     numbers);
   - from it the app is the record: nothing dated on or after it is imported (it is entered in the app);
   - what customers still owed at the cutover is live money: offered, customer by customer, as an opening
     balance dated the day before (the app's own opening-balance invoice — it can be paid, it is not sales).
   Customers are matched by address, then by phone; a match on the name alone is only ever asked ("Same
   person?"), never assumed. Everything goes through the app's own code (G.add, G.createInvoice), so stamps,
   sync, numbers and Deleted items work as for anything typed in. Each imported record carries its key in the
   old app (source / sourceKey / sourceHash, sync step 1): running the same files again adds nothing, and a row
   changed in the old app only fills fields the app has empty. Money already in the app is never changed. */
(function (G) {
  'use strict';
  const { h, money } = G;
  const V = G.views = G.views || {};
  const r2 = G.r2, SRC = 'import';
  const X = () => G.imp;   // the shared readers from history.js
  const phone10 = p => { const d = String(p || '').replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : ''; };
  const dayBefore = d => G.addDays(d, -1);

  // ---------- a customer list → people ----------
  const COLS = {
    first: ['first_name', 'firstname', 'first', 'given_name'], last: ['last_name', 'lastname', 'last', 'surname', 'family_name'],
    name: ['name', 'full_name', 'customer_name', 'customer', 'display_name', 'client_name', 'client', 'billing_customer_name'],
    company: ['company', 'company_name', 'business_name', 'business', 'organization'],
    email: ['email', 'e-mail', 'e_mail', 'email_address'],
    phone: ['phone', 'phone_number', 'home_phone', 'telephone', 'tel', 'primary_phone', 'phone_1', 'billing_phone'],
    mobile: ['mobile', 'mobile_phone', 'cell', 'cell_phone', 'phone_2', 'alt_phone', 'other_phone'],
    addr: ['address', 'street', 'address_1', 'address1', 'address_line1', 'address_line_1', 'street_address', 'service_address', 'property_address', 'billing_address', 'billing_address_line1'],
    addr2: ['address_2', 'address2', 'address_line2', 'address_line_2', 'billing_address_line2', 'unit'],
    city: ['city', 'town', 'billing_city'], prov: ['province', 'state', 'billing_address_state', 'region'],
    postal: ['postal_code', 'postal', 'zip', 'zip_code', 'postcode', 'billing_zip_code'],
    notes: ['notes', 'note', 'comments', 'comment'], ppc: ['price_per_cut', 'cut_price'],
    id: ['id', 'customer_id', 'client_id', 'customer_number', 'account_number'],
    inactive: ['is_inactive', 'inactive', 'active_status', 'status', 'active']
  };
  function toPeople(o) {
    const { norm, low, nameKey } = X(), col = {};
    Object.keys(COLS).forEach(k => { col[k] = COLS[k].find(n => o.head.includes(n)) || ''; });
    const get = (r, k) => col[k] ? norm(r[col[k]]) : '';
    return o.list.map((r, i) => {
      const raw = [get(r, 'first'), get(r, 'last')].filter(Boolean).join(' ') || get(r, 'name') || get(r, 'company');
      const iv = low(get(r, 'inactive')), k = col.inactive;
      const inactive = /\[\s*inactive\s*\]/i.test(raw) || (k === 'is_inactive' || k === 'inactive' ? /^(1|true|yes|y)$/.test(iv) : k === 'active' ? /^(0|false|no|n)$/.test(iv) : /inactive|archived|deleted/.test(iv));
      const name = raw.replace(/\[\s*inactive\s*\]/ig, '').trim();
      const street = [get(r, 'addr'), get(r, 'addr2')].filter(Boolean).join(' '), full = [street, get(r, 'city'), get(r, 'prov'), get(r, 'postal')].filter(Boolean).join(', ');
      const p = { row: i + 1, name, company: get(r, 'company'), email: get(r, 'email'), phone: get(r, 'phone'), phone2: get(r, 'mobile'), street, address: full, notes: get(r, 'notes'),
        ppc: +String(get(r, 'ppc')).replace(/[^\d.]/g, '') || 0, inactive, oldId: get(r, 'id') };
      p.ak = G.addrKey(street); p.nk = nameKey(name); p.ph = [phone10(p.phone), phone10(p.phone2)].filter(Boolean);
      p.key = p.oldId ? 'customer:' + p.oldId : (p.nk || p.ak) ? 'customer:n:' + p.nk + '|' + p.ak : '';
      p.hash = G.fingerprint([p.name, p.company, p.email, p.phone, p.phone2, p.address, p.notes, p.ppc, p.inactive]);
      return p;
    }).filter(p => p.name || p.street);
  }

  // ---------- who is who: the app's customers, and the ones this import will add ----------
  function index() {
    const ix = { key: {}, addr: {}, phone: {}, name: {} }, put = (m, k, c) => { if (k) (m[k] = m[k] || []).includes(c) || m[k].push(c); };
    G.all('customers').forEach(c => {
      if (c.removed) return;
      if (c.source === SRC && c.sourceKey) ix.key[c.sourceKey] = c;
      G.propsOf(c.id).map(p => G.addrKey(p.address)).concat(G.addrKey(c.billingAddress)).forEach(k => put(ix.addr, k, c));
      [phone10(c.phone), phone10(c.phone2)].forEach(k => put(ix.phone, k, c));
      put(ix.name, X().nameKey(c.name), c);
    });
    ix.add = (c, p) => { if (p.key) ix.key[p.key] = c; put(ix.addr, p.ak, c); (p.ph || []).forEach(k => put(ix.phone, k, c)); put(ix.name, p.nk, c); };
    return ix;
  }
  // Address first (one customer there; several → the one with the same phone or name, else asked), then phone (one
  // customer → that one; several → asked), then the name alone → asked. Never a guess.
  function match(ix, p) {
    const byA = p.ak ? ix.addr[p.ak] || [] : [], byP = [...new Set((p.ph || []).flatMap(k => ix.phone[k] || []))], byN = p.nk ? ix.name[p.nk] || [] : [];
    if (byA.length === 1) return { type: 'auto', c: byA[0], why: 'same address' };
    if (byA.length > 1) { const one = byA.filter(c => byP.includes(c) || byN.includes(c)); return one.length === 1 ? { type: 'auto', c: one[0], why: 'same address and ' + (byP.includes(one[0]) ? 'phone' : 'name') } : { type: 'ask', c: byA[0], why: `same address, ${byA.length} customers there` }; }
    if (byP.length === 1) return { type: 'auto', c: byP[0], why: 'same phone' };
    if (byP.length > 1) return { type: 'ask', c: byP[0], why: `same phone, ${byP.length} customers have it` };
    if (byN.length) return { type: 'ask', c: byN[0], why: 'same name, different address' };
    return { type: 'new' };
  }
  const idOf = c => c && (c.id || c.planId);
  const nameOf = c => c ? (c.planned ? c.planned.name : c.name) : '';
  const hasLiveMoney = cid => G.all('invoices').some(i => i.customerId === cid && !i.opening && i.status !== 'draft') || G.all('payments').some(p => p.customerId === cid && !p.opening);
  const openingOf = cid => G.all('invoices').find(i => i.customerId === cid && i.opening && i.status !== 'void');

  // ---------- the plan (preview) ----------
  G.importPlan = function (tables) {
    const cut = G.db().settings.cutover || '';
    const pp = G.pastParse(tables), ix = index(), peopleRows = pp.kinds.filter(k => k.kind === 'customers').flatMap(k => toPeople(k.o));
    const out = { cut, files: tables.map(t => t.name), unknown: pp.unknown, orphanLines: pp.orphanLines, people: [], groups: [], later: [], loaded: 0, inApp: [], noDate: 0, owed: [] };
    let n = 0;
    // (1) the customer list
    peopleRows.forEach(p => {
      const again = p.key && ix.key[p.key];
      if (again) { out.people.push({ p, type: again.planned ? 'dup' : 'again', c: again, changed: !again.planned && again.sourceHash !== p.hash }); ix.add(again, p); return; }
      const m = match(ix, p), e = { p, type: m.type, c: m.c, why: m.why, k: 'c' + (++n) };
      if (m.type === 'ask' && m.c.planned) { e.type = 'new'; e.c = null; }   // two rows of the list with the same name: two people in the old app
      if (e.type === 'new') e.c = { planId: 'plan:' + e.k, planned: p };
      else if (m.type === 'auto' && m.c.planned) e.type = 'dup';   // the same person twice in the file
      // Every row of the list is known under its own address and phone (fix after the live round, 25 Nov 2026), as
      // whoever the row turns out to be, before the old invoices are matched: a row matched by phone to a customer at
      // another address takes its old invoices (and what it owed) to that customer, not to a new past customer.
      // A row only asked about is known as itself: its old invoices follow the owner's answer to that one question.
      if (e.type === 'ask') e.ent = { planId: 'plan:' + e.k, planned: p, ask: e };
      ix.add(e.ent || e.c, p);
      out.people.push(e);
    });
    // (2) invoices: history before the cutover, nothing from it on
    const have = new Set(G.all('pastInvoices').map(x => x.src).concat(G.all('pastInvoices').map(x => x.sourceKey)));
    const groups = {}, owedBy = {};
    pp.invs.forEach(i => {
      if (cut && i.date && i.date >= cut) { out.later.push(i); return; }
      if (!i.date) out.noDate++;
      const ak = G.addrKey(i.address), gk = ak ? 'a:' + ak : 'n:' + X().nameKey(i.name);
      const g = groups[gk] || (groups[gk] = { k: 'g' + (++n), name: i.name, address: i.address, city: i.city, zip: i.zip, ak, invs: [], all: [] });
      g.all.push(i);
      if (have.has(i.src) || have.has('invoice:' + (i.oldId || i.src))) { out.loaded++; return; }
      g.invs.push(i);
    });
    Object.values(groups).forEach(g => {
      const m = match(ix, { ak: g.ak, ph: [], nk: X().nameKey(g.name) });
      g.match = m.type === 'new' ? { type: 'new' } : m;
      if (m.type === 'new') { g.match.c = { planId: 'plan:' + g.k, planned: { name: g.name || g.address || 'Past customer', past: true } }; ix.add(g.match.c, { ak: g.ak, nk: X().nameKey(g.name), ph: [] }); }
      // an old invoice the app already holds as its own (same customer, same day, same amount) is not loaded twice
      const cid = g.match.c && g.match.c.id;
      if (cid) g.invs = g.invs.filter(i => { const twin = G.all('invoices').find(x => x.customerId === cid && !x.opening && x.issued === i.date && x.status !== 'void' &&
        (Math.abs(G.calcDoc(x).total - r2(i.total + (i.tax || 0))) < 0.01 || Math.abs(r2(G.calcDoc(x).sub - G.calcDoc(x).disc) - i.total) < 0.01));
        if (twin) out.inApp.push({ i, num: G.docNo(twin) }); return !twin; });
      out.groups.push(g);
      // what this customer still owed at the cutover (all their old invoices in the files, loaded before or not)
      const unpaid = g.all.filter(i => i.status !== 'paid'), key = idOf(g.match.c);
      if (!unpaid.length) return;
      const o = owedBy[key] || (owedBy[key] = { k: 'o' + (++n), target: g.match, group: g, amount: 0, nums: [], partial: false });
      unpaid.forEach(i => { const amt = i.due != null ? i.due : r2(i.total + (i.tax || 0)); if (i.status === 'partial' && i.due == null) o.partial = true; o.amount = r2(o.amount + amt); o.nums.push(i.num || i.oldId); });
    });
    // (3) money owed at the cutover → an opening balance, never over money the app already has
    Object.values(owedBy).forEach(o => {
      if (!(o.amount > 0.004)) return;
      const c = o.target.c, cid = c && c.id, ex = cid && openingOf(cid);
      o.state = ex ? 'exists' : o.target.type === 'ask' ? 'ifSame' : c && c.ask ? 'ifSameRow' : o.partial ? 'partial' : cid && hasLiveMoney(cid) ? 'liveMoney' : 'ok';
      o.tick = o.state === 'ok';
      if (ex) { o.existing = r2(G.calcDoc(ex).total); o.existingNo = G.docNo(ex); }
      out.owed.push(o);
    });
    const ds = out.groups.flatMap(g => g.invs.map(i => i.date)).filter(Boolean).sort();
    out.from = ds[0] || ''; out.to = ds[ds.length - 1] || '';
    out.history = out.groups.reduce((t, g) => t + g.invs.length, 0);
    out.historyTotal = r2(out.groups.reduce((t, g) => t + g.invs.reduce((s, i) => s + i.total, 0), 0));
    return out;
  };

  // ---------- save ----------
  // ans: { same: { k: true/false }, owe: { k: true/false } }. One batch, so the whole import can be taken out again.
  G.importCommit = function (plan, ans = {}) {
    const same = ans.same || {}, owe = ans.owe || {}, S = G.db().settings;
    const made = { customers: [], properties: [], pastInvoices: [], invoices: [] };
    const batch = G.add('pastImports', { kind: 'import', date: G.today(), cutover: plan.cut, files: plan.files, from: plan.from, to: plan.to, count: 0, total: 0, newCustomers: 0, filled: 0, made });
    const real = {};   // planId → the customer made for it
    const fill = (c, p) => { let n = 0;   // only what the app has empty; never a value the owner has
      [['phone', G.phoneClean(p.phone)], ['phone2', G.phoneClean(p.phone2)], ['email', p.email], ['company', p.company], ['billingAddress', p.address], ['notes', p.notes]].forEach(([k, v]) => { if (v && !String(c[k] || '').trim()) { c[k] = v; n++; } });
      if (p.ak && !G.propsOf(c.id).some(x => G.addrKey(x.address) === p.ak)) { made.properties.push(G.add('properties', { customerId: c.id, address: p.address, type: 'Single family', pricePerCut: p.ppc, notes: '', created: G.today() }).id); n++; }
      if (!c.sourceKey && p.key) Object.assign(c, { source: SRC, sourceKey: p.key, sourceHash: p.hash });
      batch.filled += n; return n; };
    const create = p => { const c = G.add('customers', { name: p.name || p.street || 'Customer', company: p.company || '', phone: G.phoneClean(p.phone), phone2: G.phoneClean(p.phone2), email: p.email || '', billingAddress: p.address || '',
        notes: p.notes || '', tags: [], archived: p.inactive || undefined, created: G.today(), source: SRC, sourceKey: p.key, sourceHash: p.hash, importBatch: batch.id });
      if (p.street) made.properties.push(G.add('properties', { customerId: c.id, address: p.address, type: 'Single family', pricePerCut: p.ppc || 0, notes: '', created: G.today() }).id);
      made.customers.push(c.id); batch.newCustomers++; return c; };
    plan.people.forEach(e => {
      if (e.type === 'dup') return;
      if (e.type === 'again') { if (e.changed) { fill(e.c, e.p); e.c.sourceHash = e.p.hash; } return; }
      if (e.type === 'auto') { fill(e.c, e.p); return; }
      if (e.type === 'ask') { if (same[e.k]) { fill(e.c, e.p); real[e.ent.planId] = e.c; } else real[e.ent.planId] = create(e.p); return; }   // its old invoices follow the answer
      const c = create(e.p); if (e.c && e.c.planId) real[e.c.planId] = c;
    });
    const cidOf = (m, k) => { if (m.type === 'auto' || (m.type === 'ask' && same[k])) return m.c.planId ? real[m.c.planId] && real[m.c.planId].id : m.c.id;
      if (m.c && m.c.planId && real[m.c.planId]) return real[m.c.planId].id; return ''; };
    plan.groups.forEach(g => {
      let cid = cidOf(g.match, g.k);
      if (!cid && (g.invs.length || plan.owed.some(o => o.group === g && owe[o.k]))) {   // an old customer no one has: a past customer
        const addr = [g.address, g.city, g.zip].filter(Boolean).join(', ');
        const c = G.add('customers', { name: g.name || g.address || 'Past customer', billingAddress: addr, tags: [], archived: true, pastCustomer: true, pastBatch: batch.id, importBatch: batch.id,
          created: (g.all.map(i => i.date).filter(Boolean).sort()[0]) || G.today(), source: SRC, sourceKey: 'customer:n:' + X().nameKey(g.name) + '|' + (g.ak || ''), sourceHash: G.fingerprint([g.name, addr]) });
        if (g.address) made.properties.push(G.add('properties', { customerId: c.id, address: addr, type: 'Single family', pricePerCut: 0, created: c.created }).id);
        made.customers.push(c.id); batch.newCustomers++; cid = c.id;
        if (g.match.c && g.match.c.planId) real[g.match.c.planId] = c;
      }
      g.cid = cid;
      g.invs.forEach(i => { made.pastInvoices.push(G.add('pastInvoices', G.pastRecord(i, cid, batch.id)).id); batch.count++; batch.total = r2(batch.total + i.total); });
    });
    plan.owed.forEach(o => {
      if (!owe[o.k] || o.state === 'exists') return;
      const cid = o.group.cid || cidOf(o.target, o.group.k); if (!cid || openingOf(cid)) return;
      const c = G.get('customers', cid); if (c && c.archived && c.pastCustomer) { c.archived = false; c.pastCustomer = false; }   // owes money now: an everyday customer
      const nums = o.nums.filter(Boolean), as = dayBefore(plan.cut || G.today());
      const inv = G.createInvoice({ customerId: cid, issued: as, due: as, payTerm: 'receipt', items: [{ desc: 'Opening balance — owed at the cutover' + (nums.length ? ' (old invoice' + (nums.length > 1 ? 's ' : ' ') + nums.join(', ') + ')' : ''), qty: 1, price: o.amount, taxable: false }],
        taxRate: 0, opening: true, notes: '', source: SRC, sourceKey: 'opening:' + ((c && c.sourceKey) || cid), sourceHash: G.fingerprint([o.amount, nums]), importBatch: batch.id });
      made.invoices.push(inv.id);
    });
    S.cutover = plan.cut || S.cutover;
    G.save(); return batch;
  };

  // Take an import out again: its old invoices, the customers it added that have nothing else on file, and its opening
  // balances that nothing was paid on (money taken in the app stays, and is said so). Fields it filled stay.
  G.importRemove = function (batchId) {
    const b = G.get('pastImports', batchId); if (!b) return { kept: 0 };
    const m = b.made || {}, keepInv = [];
    (m.invoices || []).forEach(id => { const inv = G.get('invoices', id); if (!inv) return; if (G.paidOn(inv) > 0.004 || G.refundsOn(inv.id) > 0.004) keepInv.push(id); else G.remove('invoices', x => x.id === id); });
    G.remove('pastInvoices', p => p.batchId === batchId);
    const others = id => ['jobs', 'invoices', 'quotes', 'payments', 'notes', 'pastInvoices'].some(col => G.all(col).some(x => x.customerId === id));
    const gone = (m.customers || []).filter(id => !others(id));
    G.remove('properties', p => gone.includes(p.customerId));
    G.remove('customers', c => gone.includes(c.id));
    G.remove('pastImports', x => x.id === batchId);
    G.save(); return { kept: keepInv.length, customersKept: (m.customers || []).length - gone.length };
  };

  // ---------- screen ----------
  let plan = null;
  V.import = {
    title: 'Import from your old app', tab: 'more',
    render() {
      const S = G.db().settings, cut = S.cutover || '';
      const bs = G.all('pastImports').filter(b => b.kind === 'import').sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      return `<div class="card"><h3>Cutover date</h3>
          <p class="small">Before this date your old app is the record; from this date this app is.</p>
          ${G.fld('Cutover date', 'cutover', cut, 'date', 'id="impCut"')}
          <ul class="small muted"><li>Old invoices dated before it are kept as <b>history</b> (reports and past seasons only: no balances, reminders or numbers).</li>
          <li>Nothing dated on or after it is imported: enter it in this app.</li>
          <li>What customers still owed at the cutover becomes their <b>opening balance</b>, dated the day before, if you tick it.</li></ul></div>
        <div class="card"><h3>Files from your old app</h3>
          <ol class="steps small"><li>In the old app (on a computer), export your <b>customers</b>, and your <b>invoices</b> and <b>invoice lines</b> (CSV or Excel).</li><li>Save them to this phone and pick them all below: you see a preview first, nothing is saved until you tap Import.</li></ol>
          <p class="small muted">Customers are matched by address, then phone. A match on the name alone is only asked, never assumed. Running the same files again adds nothing; money already in this app is never changed.</p>
          ${cut ? '<input type="file" id="impFiles" multiple accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">' : '<p class="small red-t" id="impNeedCut">Set the cutover date first.</p>'}</div>
        <div id="impPreview"></div>
        ${bs.length ? `<div class="section-h"><h2>Imports · ${bs.length}</h2></div><div class="list">${bs.map(b => `<div class="row"><div class="avatar sm">📥</div><div class="main"><b>${b.newCustomers} new customer${b.newCustomers === 1 ? '' : 's'} · ${b.count} old invoice${b.count === 1 ? '' : 's'}${(b.made && b.made.invoices || []).length ? ` · ${b.made.invoices.length} opening balance${b.made.invoices.length === 1 ? '' : 's'}` : ''}</b><small>${h(G.fmtDateY(b.date))} · cutover ${h(G.fmtDateY(b.cutover || ''))}${b.filled ? ` · ${b.filled} empty field${b.filled === 1 ? '' : 's'} filled` : ''}</small></div><button class="btn alt sm" data-act="impRemove" data-id="${b.id}">Remove</button></div>`).join('')}</div>` : ''}
        <div class="list"><a class="row" href="#/past"><div class="avatar sm">📦</div><div class="main"><b>Past seasons</b><small>Old invoices only, for reports</small></div><span class="muted">›</span></a>
          <a class="row" href="#/addresses"><div class="avatar sm">📍</div><div class="main"><b>Address list</b><small>Load your area's street addresses for suggestions with no signal</small></div><span class="muted">›</span></a></div>`;
    },
    after(root) {
      const cut = root.querySelector('#impCut');
      if (cut) cut.onchange = async () => { const S = G.db().settings, v = cut.value;
        if (S.cutover && v !== S.cutover && G.all('pastImports').some(b => b.kind === 'import') && !(await G.confirm('Change the cutover date? Imports already made stay as they are.', 'Change'))) { cut.value = S.cutover; return; }
        S.cutover = v; plan = null; G.save(); G.render(); };
      const f = root.querySelector('#impFiles');
      if (f) f.onchange = async e => { const files = [...e.target.files]; if (!files.length) return;
        let tables; try { tables = await Promise.all(files.map(async x => ({ name: x.name, rows: await G.readTable(x) }))); } catch (err) { G.warn('Could not read that file'); return; }
        plan = G.importPlan(tables); drawPreview(root.querySelector('#impPreview')); };
    }
  };
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  function drawPreview(el) {
    const p = plan, cnt = t => p.people.filter(e => e.type === t).length, ask = p.people.filter(e => e.type === 'ask').concat(p.groups.filter(g => g.match.type === 'ask' && (g.invs.length || p.owed.some(o => o.group === g))));
    const changed = p.people.filter(e => e.type === 'again' && e.changed).length, newPast = p.groups.filter(g => g.match.type === 'new' && g.invs.length).length;
    const warn = [p.unknown.length ? `Not understood (skipped): ${p.unknown.join(', ')}` : '', p.orphanLines ? `${plural(p.orphanLines, 'invoice line')} with no matching invoice (not imported)` : '',
      p.noDate ? `${plural(p.noDate, 'invoice')} with no date (kept as history)` : '', cnt('dup') ? `${plural(cnt('dup'), 'row')} repeating a customer already in the file (once is enough)` : ''].filter(Boolean);
    const where = c => c.planned ? c.planned.street || '' : (G.propsOf(c.id)[0] || {}).address || c.billingAddress || '';
    const qRow = (e, k, c, who, why) => `<label class="row checkline"><input type="checkbox" data-same="${k}"><div class="main"><b>${h(who)}</b><small>${h(why)} — is this ${h(nameOf(c))}${where(c) ? ', ' + h(where(c)) : ''}${c.planned ? ' (from the customer list)' : ''}?</small></div></label>`;
    const oRow = o => { const c = o.target.c, nm = c ? nameOf(c) : o.group.name;
      const note = { exists: `already has an opening balance (${o.existingNo}, ${money(o.existing)}) — kept as it is${Math.abs(o.existing - o.amount) > 0.004 ? '; the files now say ' + money(o.amount) : ''}`, ifSame: 'only if you tick "Same person?" above, or as a past customer', ifSameRow: 'goes to whoever this list row turns out to be — answer "Same person?" above first, then check before ticking', partial: 'partly paid in the old app; the files do not say how much is left — check before ticking', liveMoney: 'already has invoices or payments in this app — check before ticking', ok: '' }[o.state];
      return `<label class="row checkline"><input type="checkbox" data-owe="${o.k}" ${o.tick ? 'checked' : ''} ${o.state === 'exists' ? 'disabled' : ''}><div class="main"><b>${h(nm)} · ${money(o.amount)}</b><small>old invoice${o.nums.length > 1 ? 's' : ''} ${h(o.nums.join(', '))}${note ? ' · ' + h(note) : ''}</small></div></label>`; };
    el.innerHTML = `<div class="card" id="impPlan"><h3>Preview — nothing saved yet</h3>
      <div class="stats"><div class="stat"><b>${cnt('new') + newPast}</b><span>New customers</span></div><div class="stat"><b>${cnt('auto')}</b><span>Matched</span></div><div class="stat"><b>${p.history}</b><span>Old invoices</span></div></div>
      <p class="small" id="impSum">Customers: <b>${cnt('new')}</b> new from the list${newPast ? `, <b>${newPast}</b> past customers from old invoices` : ''} · <b>${cnt('auto')}</b> matched to customers you have (by address or phone) · <b>${cnt('again')}</b> already imported${changed ? ` (${changed} changed in the old app: only empty fields are filled)` : ''}${ask.length ? ` · <b>${ask.length}</b> to check below` : ''}.</p>
      <p class="small">History (before ${h(G.fmtDateY(p.cut))}): <b>${p.history}</b> old invoice${p.history === 1 ? '' : 's'}${p.history ? `, ${money(p.historyTotal)} before tax, ${h(G.fmtDateY(p.from))} – ${h(G.fmtDateY(p.to))}` : ''}${p.loaded ? ` · ${p.loaded} already loaded` : ''}${p.inApp.length ? ` · ${p.inApp.length} already in this app as its own invoice (${h(p.inApp.map(x => x.num).join(', '))})` : ''}.</p>
      ${p.later.length ? `<p class="small" id="impLater">Not imported: <b>${plural(p.later.length, 'invoice')}</b> dated on or after the cutover (${h(p.later.map(i => '#' + (i.num || i.oldId)).slice(0, 6).join(', '))}${p.later.length > 6 ? '…' : ''}) — from the cutover this app is the record.</p>` : ''}
      ${warn.length ? `<div class="note">${warn.map(w => '⚠ ' + h(w)).join('<br>')}</div>` : ''}
      ${ask.length ? `<div class="section-h"><h2>Same person?</h2></div><p class="small muted">Not ticked: added as someone new.</p><div class="list" id="impAsk">${ask.map(e => e.p ? qRow(e, e.k, e.c, e.p.name || e.p.street, e.why + (e.p.street ? ' · ' + e.p.street : '')) : qRow(e, e.k, e.match.c, e.name || e.address, e.match.why + (e.address ? ' · ' + e.address : ''))).join('')}</div>` : ''}
      ${p.owed.length ? `<div class="section-h"><h2>Owed at the cutover</h2></div><p class="small muted">Ticked: an opening balance dated ${h(G.fmtDateY(dayBefore(p.cut)))} (it can be paid; it is not sales). Unpaid old invoices in the files, per customer.</p><div class="list" id="impOwed">${p.owed.map(oRow).join('')}</div>` : ''}
      <p class="small muted">Credit or deposits customers had with you at the cutover are not in these files: add them on the customer (⋮ → Opening balance).</p>
      <button class="btn block" id="impGo">Import</button></div>`;
    el.querySelector('#impGo').onclick = () => {
      const ans = { same: {}, owe: {} }; el.querySelectorAll('[data-same]').forEach(x => { ans.same[x.dataset.same] = x.checked; }); el.querySelectorAll('[data-owe]').forEach(x => { ans.owe[x.dataset.owe] = x.checked; });
      const b = G.importCommit(plan, ans); plan = null; G.render();
      G.toast(`Imported: ${plural(b.newCustomers, 'new customer')}, ${plural(b.count, 'old invoice')}${(b.made.invoices || []).length ? ', ' + plural(b.made.invoices.length, 'opening balance') : ''}`);
    };
  }
  G.act('impRemove', async d => {
    const b = G.get('pastImports', d.id); if (!b) return;
    if (!(await G.confirm(`Take out this import? Its ${b.count} old invoices, the customers it added that have nothing else on file, and its opening balances nothing was paid on are removed. Empty fields it filled stay filled.`, 'Take out'))) return;
    const r = G.importRemove(d.id); G.render(); G.toast('Import taken out' + (r.kept ? ` · ${plural(r.kept, 'opening balance')} kept (money was taken on it)` : ''));
  });
})(window.G);

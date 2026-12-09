/* Garuda CRM — Past seasons. The owner loads old invoices (from another app's export) whenever they
   want, to compare seasons. Nothing old ships with the app.
   - Reads CSV or Excel (.xlsx). Two-file exports (invoices + invoice lines, linked by invoice id) are
     joined on the phone; a single file that already has amounts works too.
   - Shows a preview before saving: invoices, dates, total, anything that does not match up.
   - Customers are matched by address first, then by name; a name-only match is asked ("Same
     person?"), never guessed. Old customers with no match become "Past customers" (kept for
     reports, hidden from everyday lists, back to active when they get a new job).
   - Kept apart from real invoices (G.db().pastInvoices): no balances, reminders or numbering change.
   - Loading the same file twice adds nothing; each import can be removed again. */
(function (G) {
  'use strict';
  const { h, money } = G;
  const V = G.views = G.views || {};
  const r2 = G.r2;

  // ---------- reading files ----------
  async function inflate(bytes) {
    const ds = new DecompressionStream('deflate-raw');
    const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
    return new Uint8Array(await out.arrayBuffer());
  }
  async function unzip(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf), files = {};
    let e = u8.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('not a zip');
    let p = dv.getUint32(e + 16, true); const n = dv.getUint16(e + 10, true), dec = new TextDecoder();
    for (let i = 0; i < n; i++) {
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
      const lnl = dv.getUint16(off + 26, true), lxl = dv.getUint16(off + 28, true), start = off + 30 + lnl + lxl;
      const raw = u8.subarray(start, start + csize);
      files[name] = { method, raw };
      p += 46 + nl + xl + cl;
    }
    return { text: async name => { const f = files[name]; if (!f) return null; return dec.decode(f.method === 8 ? await inflate(f.raw) : f.raw); }, names: Object.keys(files) };
  }
  const xmlDoc = s => new DOMParser().parseFromString(s, 'application/xml');
  const serialToIso = n => { const d = new Date(Date.UTC(1899, 11, 30) + Math.round(n * 86400000)); return d.toISOString().slice(0, 10); };
  async function readXlsx(buf) {
    const z = await unzip(buf);
    const ss = []; const sst = await z.text('xl/sharedStrings.xml');
    if (sst) xmlDoc(sst).querySelectorAll('si').forEach(si => ss.push([...si.querySelectorAll('t')].map(t => t.textContent).join('')));
    const dates = new Set(); const st = await z.text('xl/styles.xml');
    if (st) { const d = xmlDoc(st), custom = {}; d.querySelectorAll('numFmts numFmt').forEach(f => { custom[f.getAttribute('numFmtId')] = f.getAttribute('formatCode'); });
      [...d.querySelectorAll('cellXfs xf')].forEach((xf, i) => { const id = +xf.getAttribute('numFmtId'); if ((id >= 14 && id <= 22) || (custom[id] && /[dy]/i.test(custom[id]) && !/\[h/i.test(custom[id]))) dates.add(i); }); }
    const sheetName = z.names.filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort()[0];
    const doc = xmlDoc(await z.text(sheetName)), rows = [];
    const colIdx = ref => { const m = ref.match(/^[A-Z]+/)[0]; let n = 0; for (const c of m) n = n * 26 + c.charCodeAt(0) - 64; return n - 1; };
    doc.querySelectorAll('sheetData row').forEach(r => {
      const row = [];
      r.querySelectorAll('c').forEach(c => {
        const t = c.getAttribute('t'), s = +c.getAttribute('s') || 0, v = c.querySelector('v'), i = colIdx(c.getAttribute('r'));
        let val = '';
        if (t === 's') val = ss[+v.textContent] || '';
        else if (t === 'inlineStr') val = [...c.querySelectorAll('t')].map(x => x.textContent).join('');
        else if (v) { val = v.textContent; if (t !== 'str' && t !== 'b' && dates.has(s) && isFinite(+val)) val = serialToIso(+val); }
        row[i] = val;
      });
      for (let k = 0; k < row.length; k++) if (row[k] == null) row[k] = '';
      if (row.some(x => String(x).trim())) rows.push(row);
    });
    return rows;
  }
  G.readTable = async file => {
    const buf = await file.arrayBuffer(), head = new Uint8Array(buf.slice(0, 2));
    if (head[0] === 0x50 && head[1] === 0x4b) return readXlsx(buf);
    return G.parseCSV(new TextDecoder().decode(buf));
  };

  // ---------- understanding the tables ----------
  const norm = s => String(s == null ? '' : s).trim();
  const low = s => norm(s).toLowerCase();
  const num = s => { const n = parseFloat(String(s == null ? '' : s).replace(/[$,\s]/g, '')); return isFinite(n) ? n : 0; };
  const isoDate = v => {
    const s = norm(v); if (!s) return '';
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    if (/^\d{4,5}(\.\d+)?$/.test(s)) return serialToIso(+s);
    let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
    const d = new Date(s); return isNaN(d) ? '' : d.toISOString().slice(0, 10);
  };
  // Find the header row (exports often start with a title row) and turn rows into objects.
  function objects(rows) {
    const hi = rows.findIndex(r => r.filter(x => /^[a-z][a-z0-9_ ]*$/i.test(norm(x))).length >= 3);
    if (hi < 0) return { head: [], list: [] };
    const head = rows[hi].map(x => low(x).replace(/\s+/g, '_'));
    return { head, list: rows.slice(hi + 1).map(r => Object.fromEntries(head.map((k, i) => [k, r[i] == null ? '' : r[i]]))) };
  }
  const pick = (o, keys) => { for (const k of keys) if (o[k] != null && norm(o[k]) !== '') return o[k]; return ''; };
  // The old app's invoice status → paid / partial / unpaid. "Unpaid" or "Not paid" is not paid (before build 6 any
  // status containing "paid" counted as paid); a paid date alone means paid.
  const payState = (st, paidDate) => { const t = low(st);
    if (/partial|part[ -]?paid/.test(t)) return 'partial';
    if (/unpaid|not paid|overdue|outstanding|open|due|sent|new|draft|pending/.test(t)) return 'unpaid';
    return /paid/.test(t) || norm(paidDate) ? 'paid' : 'unpaid'; };
  function kindOf(head) {
    if (head.includes('invoice_num') || (head.includes('id') && head.includes('billing_customer_name'))) return 'invoices';
    if (head.includes('invoice_id') && head.includes('price')) return 'lines';
    // A customer list (build 6): people with a way to reach them, and nothing that looks like an invoice.
    if (head.some(k => /name/.test(k)) && head.some(k => /phone|mobile|cell|e_?mail/.test(k)) && !head.some(k => /invoice|^total$|^amount$|subtotal/.test(k))) return 'customers';
    if (head.some(k => /date/.test(k)) && head.some(k => /total|amount|price/.test(k)) && head.some(k => /customer|name|client/.test(k))) return 'single';
    return '';
  }

  // ---------- addresses and names ----------
  const ABBR = { st: 'street', str: 'street', rd: 'road', dr: 'drive', ave: 'avenue', av: 'avenue', blvd: 'boulevard', cres: 'crescent', cr: 'crescent', crt: 'court', ct: 'court', cir: 'circle', crcl: 'circle', trl: 'trail', tr: 'trail', ln: 'lane', pl: 'place', pkwy: 'parkway', hwy: 'highway', sq: 'square', ter: 'terrace', terr: 'terrace', gt: 'gate', hts: 'heights', gr: 'grove', grv: 'grove', pt: 'point', mews: 'mews', way: 'way', e: 'east', w: 'west', n: 'north', s: 'south' };
  // "47 Maple Trl, Springfield" → "47 maple trail"; units and punctuation dropped.
  G.addrKey = a => {
    let s = low(String(a || '').split(',')[0]).replace(/^(unit|apt|suite)\s*\S+\s*/, '').replace(/#\s*\S+/, '').replace(/[.]/g, '');
    s = s.replace(/^(\d+)\s*-\s*(\d+)\b/, '$2');          // "12-345 Main" → unit 12 at 345 Main
    const w = s.split(/[^a-z0-9]+/).filter(Boolean).map(x => ABBR[x] || x);
    return /^\d/.test(w[0] || '') && w.length > 1 ? w.join(' ') : '';
  };
  const nameKey = n => low(n).replace(/\[\s*inactive\s*\]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  function customerIndex() {
    const byAddr = {}, byName = {};
    G.all('customers').forEach(c => {
      const keys = G.propsOf(c.id).map(p => G.addrKey(p.address)).concat(G.addrKey(c.billingAddress)).filter(Boolean);
      new Set(keys).forEach(k => (byAddr[k] = byAddr[k] || []).push(c));
      const nk = nameKey(c.name); if (nk) (byName[nk] = byName[nk] || []).push(c);
    });
    return { byAddr, byName };
  }

  // ---------- reading the other app's invoices (shared with the importer, build 6) ----------
  G.pastParse = function (tables) {
    const kinds = tables.map(t => ({ t, o: objects(t.rows) })).map(x => Object.assign(x, { kind: kindOf(x.o.head) }));
    const invT = kinds.filter(x => x.kind === 'invoices'), lineT = kinds.filter(x => x.kind === 'lines'), single = kinds.filter(x => x.kind === 'single');
    const unknown = kinds.filter(x => !x.kind).map(x => x.t.name);
    const invs = [];
    if (invT.length) {
      const lines = {}; lineT.forEach(x => x.o.list.forEach(l => { const id = norm(l.invoice_id); if (id) (lines[id] = lines[id] || []).push(l); }));
      const used = new Set();
      invT.forEach(x => x.o.list.forEach(o => {
        const id = norm(o.id), ls = (lines[id] || []).slice().sort((a, b) => num(a.position) - num(b.position)); if (ls.length) used.add(id);
        const items = ls.map(l => ({ name: norm(l.name) || 'Service', qty: num(l.quantity) || 1, price: num(l.price), tax: num(l.tax1) + num(l.tax2) }));
        invs.push({ src: 'inv:' + id, oldId: id, num: norm(o.invoice_num), date: isoDate(pick(o, ['invoice_date', 'service_date', 'created_at'])), name: norm(o.billing_customer_name),
          address: norm([o.billing_address_line1, o.billing_address_line2].filter(x => norm(x)).join(' ')), city: norm(o.billing_city), zip: norm(o.billing_zip_code),
          status: payState(o.status, o.paid_date), paidDate: isoDate(o.paid_date), discount: num(o.discount), items,
          due: pick(o, ['balance', 'balance_due', 'amount_due', 'due_amount', 'outstanding', 'open_balance']) !== '' ? num(pick(o, ['balance', 'balance_due', 'amount_due', 'due_amount', 'outstanding', 'open_balance'])) : null });
      }));
      var orphanLines = Object.keys(lines).filter(id => !used.has(id)).reduce((s, id) => s + lines[id].length, 0);
    }
    single.forEach(x => {
      const groups = {};
      x.o.list.forEach((o, i) => {
        const n = norm(pick(o, ['invoice_num', 'invoice', 'invoice_number', 'number', 'no']));
        const name = norm(pick(o, ['customer', 'customer_name', 'client', 'name', 'billing_customer_name'])), date = isoDate(pick(o, ['date', 'invoice_date', 'issued', 'service_date']));
        const key = n ? 'n:' + n : 'r:' + i, amt = num(pick(o, ['total', 'amount', 'subtotal', 'price']));
        const g = groups[key] || (groups[key] = { src: 'row:' + (n || [date, nameKey(name), i].join('|')), oldId: '', num: n, date, name, address: norm(pick(o, ['address', 'billing_address_line1', 'street'])), city: norm(pick(o, ['city', 'billing_city'])), zip: norm(pick(o, ['postal_code', 'zip', 'billing_zip_code'])), status: payState(pick(o, ['status']), pick(o, ['paid_date'])), paidDate: isoDate(pick(o, ['paid_date'])), discount: 0, items: [] });
        g.items.push({ name: norm(pick(o, ['service', 'description', 'item', 'product'])) || 'Service', qty: num(pick(o, ['quantity', 'qty'])) || 1, price: o.quantity || o.qty ? num(pick(o, ['price', 'rate', 'unit_price'])) || amt : amt, tax: 0 });
      });
      Object.values(groups).forEach(g => invs.push(g));
    });
    invs.forEach(i => { i.sub = r2(i.items.reduce((s, l) => s + l.qty * l.price, 0)); i.total = r2(Math.max(0, i.sub - i.discount)); i.tax = r2(i.items.reduce((s, l) => s + (+l.tax || 0) * (l.qty || 1), 0)); });
    return { kinds, invs, orphanLines: orphanLines || 0, unknown };
  };
  G.imp = { objects, pick, norm, low, num, isoDate, nameKey, kindOf };

  // ---------- plan (preview) ----------
  G.pastPlan = function (tables) {
    const pp = G.pastParse(tables), orphanLines = pp.orphanLines, unknown = pp.unknown;
    // Build 6: with a cutover date set, only what is before it is history; the rest is the app's own record.
    const cut = G.db().settings.cutover || '', all = pp.invs, invs = cut ? all.filter(i => !i.date || i.date < cut) : all, later = all.length - invs.length;
    // Already imported?
    const have = new Set(G.all('pastInvoices').map(p => p.src));
    const fresh = invs.filter(i => !have.has(i.src)), dupes = invs.length - fresh.length;
    // Customers
    const idx = customerIndex(), groups = {};
    fresh.forEach(i => {
      const ak = G.addrKey(i.address), k = ak ? 'a:' + ak : 'n:' + nameKey(i.name);
      const g = groups[k] || (groups[k] = { k, name: i.name, address: i.address, city: i.city, zip: i.zip, ak, invs: [] }); g.invs.push(i);
    });
    Object.values(groups).forEach(g => {
      const byA = g.ak ? idx.byAddr[g.ak] || [] : [], byN = idx.byName[nameKey(g.name)] || [];
      if (byA.length === 1) g.match = { type: 'auto', cid: byA[0].id, why: 'same address' };
      else if (byA.length > 1) { const both = byA.filter(c => nameKey(c.name) === nameKey(g.name)); g.match = both.length === 1 ? { type: 'auto', cid: both[0].id, why: 'same address and name' } : { type: 'ask', cid: byA[0].id, why: 'same address, ' + byA.length + ' customers there' }; }
      else if (byN.length) g.match = { type: 'ask', cid: byN[0].id, why: 'same name, different address' };
      else g.match = { type: 'new' };
    });
    const ds = fresh.map(i => i.date).filter(Boolean).sort();
    return { invs: fresh, dupes, later, orphanLines: orphanLines || 0, noLines: fresh.filter(i => !i.items.length).length, noDate: fresh.filter(i => !i.date).length, unknown,
      groups: Object.values(groups), from: ds[0] || '', to: ds[ds.length - 1] || '', total: r2(fresh.reduce((s, i) => s + i.total, 0)), files: tables.map(t => t.name) };
  };

  // ---------- save / remove ----------
  G.pastCommit = function (plan, sameAnswers) {
    const batch = G.add('pastImports', { date: G.today(), files: plan.files, from: plan.from, to: plan.to, count: plan.invs.length, total: plan.total, newCustomers: 0 });
    plan.groups.forEach(g => {
      let cid = g.match.type === 'auto' ? g.match.cid : g.match.type === 'ask' && sameAnswers[g.k] ? g.match.cid : '';
      if (!cid) {
        const addr = [g.address, g.city, g.zip].filter(Boolean).join(', ');
        const c = G.add('customers', { name: g.name || g.address || 'Past customer', billingAddress: addr, tags: [], archived: true, pastCustomer: true, pastBatch: batch.id, created: (g.invs.map(i => i.date).filter(Boolean).sort()[0]) || G.today() });
        if (g.address) G.add('properties', { customerId: c.id, address: addr, type: 'Single family', pricePerCut: 0, created: c.created });
        cid = c.id; batch.newCustomers++;
      }
      g.invs.forEach(i => G.add('pastInvoices', G.pastRecord(i, cid, batch.id)));
    });
    G.save(); return batch;
  };
  // One old invoice as the app keeps it: history only, with its key in the old app (build 1's import fields), so a
  // second load of the same file adds nothing.
  G.pastRecord = (i, cid, batchId) => ({ batchId, src: i.src, oldId: i.oldId, num: i.num, date: i.date, customerId: cid, name: i.name, address: i.address, status: i.status, paidDate: i.paidDate,
    discount: i.discount, items: i.items, sub: i.sub, total: i.total, source: 'import', sourceKey: 'invoice:' + (i.oldId || i.src), sourceHash: G.fingerprint([i.num, i.date, i.name, i.address, i.status, i.paidDate, i.discount, i.items]) });
  // A short fingerprint of what a row said (FNV-1a over its values): a changed row is told apart from the same row.
  G.fingerprint = v => { const s = JSON.stringify(v); let x = 0x811c9dc5; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 0x01000193) >>> 0; } return x.toString(36); };
  G.pastRemove = function (batchId) {
    G.remove('pastInvoices', p => p.batchId === batchId);
    const others = id => ['jobs', 'invoices', 'quotes', 'payments', 'notes'].some(col => G.all(col).some(x => x.customerId === id)) || G.all('pastInvoices').some(p => p.customerId === id);
    const gone = G.all('customers').filter(c => c.pastBatch === batchId && !others(c.id)).map(c => c.id);
    G.remove('properties', p => gone.includes(p.customerId));
    G.remove('customers', c => gone.includes(c.id));
    G.remove('pastImports', b => b.id === batchId);
    G.save();
  };
  // A past customer who gets a new job is a customer again.
  G.reactivate = cid => { const c = G.get('customers', cid); if (c && c.pastCustomer && c.archived) { c.archived = false; c.pastCustomer = false; } };

  // ---------- screen ----------
  let plan = null, picked = [];
  V.past = {
    title: 'Past seasons', tab: 'more',
    render() {
      const bs = G.all('pastImports').slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      return `<div class="card"><h3>Add past seasons</h3>
          <p class="small">Load invoices from your old app so Reports can compare seasons (customers who did not come back, who spends more or less, price changes).</p>
          <ol class="steps small"><li>In the old app, export <b>invoices</b> and <b>invoice lines</b> (CSV or Excel). One file that already has amounts works too.</li><li>Pick both files here — you will see a preview before anything is saved.</li></ol>
          <p class="small muted">Old invoices are kept for reports only: they never change balances, send reminders or affect invoice numbers. They are kept with the rest of your data.</p>
          <input type="file" id="pastFiles" multiple accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></div>
        <div id="pastPreview"></div>
        <div class="section-h"><h2>Loaded · ${bs.length}</h2></div>
        ${bs.length ? `<div class="list">${bs.map(b => `<div class="row"><div class="avatar sm">📦</div><div class="main"><b>${G.nOf(b.count, 'invoice', 'invoices')} · ${money(b.total)}</b><small>${h(b.from ? G.fmtDateY(b.from) + ' – ' + G.fmtDateY(b.to) : '')} · loaded ${h(G.fmtDateY(b.date))}${b.newCustomers ? ' · ' + b.newCustomers + ' past customers added' : ''}</small></div><button class="btn red sm" data-act="pastRemove" data-id="${b.id}">Remove</button></div>`).join('')}</div>` : G.empty('Nothing loaded yet.')}`;
    },
    after(root) {
      root.querySelector('#pastFiles').onchange = async e => {
        const files = [...e.target.files]; if (!files.length) return;
        try { picked = await Promise.all(files.map(async f => ({ name: f.name, rows: await G.readTable(f) }))); }
        catch (err) { G.warn('Could not read that file'); return; }
        plan = G.pastPlan(picked); drawPreview(root.querySelector('#pastPreview'));
      };
    }
  };
  function drawPreview(el) {
    const p = plan, ask = p.groups.filter(g => g.match.type === 'ask'), auto = p.groups.filter(g => g.match.type === 'auto'), nw = p.groups.filter(g => g.match.type === 'new');
    const warn = [p.unknown.length ? `Not understood (skipped): ${p.unknown.join(', ')}` : '', p.orphanLines ? `${p.orphanLines} invoice line${p.orphanLines === 1 ? '' : 's'} with no matching invoice (not imported — was the invoices file for the same dates?)` : '',
      p.noLines ? `${p.noLines} invoice${p.noLines === 1 ? '' : 's'} with no lines ($0 — the lines file may be missing)` : '', p.noDate ? `${p.noDate} invoice${p.noDate === 1 ? '' : 's'} with no date` : '',
      p.dupes ? `${p.dupes} already loaded before (skipped)` : '', p.later ? `${p.later} dated on or after the cutover date (${G.fmtDateY(G.db().settings.cutover)}): not history, so not loaded — the app is the record from that day` : ''].filter(Boolean);
    el.innerHTML = `<div class="card"><h3>Preview — nothing saved yet</h3>
      <div class="stats"><div class="stat"><b>${p.invs.length}</b><span>Invoices</span></div><div class="stat"><b>${money(p.total)}</b><span>Total before tax</span></div></div>
      <p class="small">${p.from ? `${h(G.fmtDateY(p.from))} – ${h(G.fmtDateY(p.to))}` : 'No dates'}</p>
      ${warn.length ? `<div class="note">${warn.map(w => '⚠ ' + h(w)).join('<br>')}</div>` : ''}
      <p class="small">Customers: <b>${auto.length}</b> matched to customers you have · <b>${nw.length}</b> will be added as past customers${ask.length ? ` · <b>${ask.length}</b> to check below` : ''}</p>
      ${ask.length ? `<div class="section-h"><h2>Same person?</h2></div><div class="list">${ask.map((g, i) => { const c = G.customer(g.match.cid), a = (G.propsOf(c.id)[0] || {}).address || c.billingAddress || ''; return `<label class="row"><input type="checkbox" data-same="${h(g.k)}"><div class="main"><b>${h(g.name)} · ${h(g.address)}${g.city ? ', ' + h(g.city) : ''}</b><small>in the app: ${h(c.name)}${a ? ' · ' + h(a) : ''} — ${h(g.match.why)}. Tick if it is the same person; otherwise they are added as a past customer.</small></div></label>`; }).join('')}</div>` : ''}
      ${p.invs.length ? `<button class="btn block" id="pastGo">Load ${G.nOf(p.invs.length, 'invoice', 'invoices')}</button>` : '<p class="small muted">Nothing new to load.</p>'}</div>`;
    const go = el.querySelector('#pastGo');
    if (go) go.onclick = () => {
      const ans = {}; el.querySelectorAll('[data-same]').forEach(x => { ans[x.dataset.same] = x.checked; });
      const b = G.pastCommit(plan, ans); plan = null; G.render(); G.toast(`Loaded ${b.count} past invoices`);
    };
  }
  G.act('pastRemove', async d => {
    const b = G.get('pastImports', d.id); if (!b) return;
    if (!(await G.confirm(`Remove ${b.count} past invoices loaded on ${G.fmtDateY(b.date)}? Past customers added by this load (with nothing else on file) are removed too.`, 'Remove'))) return;
    G.pastRemove(d.id); G.render(); G.toast('Removed');
  });

  // ---------- one list of "sales" for season reports: app invoices + past invoices ----------
  // [{ cid, date, net (before tax), lines: [{ key, qty, price }], past }]
  G.salesBetween = (from, to) => {
    const inR = d => d && d >= from && d <= to, out = [];
    G.all('invoices').filter(i => G.isSale(i) && inR(i.issued)).forEach(i => { const t = G.calcDoc(i), k = t.sub ? (t.sub - t.disc) / t.sub : 0;
      out.push({ cid: i.customerId, date: i.issued, net: r2(t.sub - t.disc), lines: (i.items || []).filter(x => !(x.optional && !x.accepted)).map(x => ({ key: G.serviceKey(x), qty: +x.qty || 0, price: (+x.price || 0) * k })), past: false }); });
    G.all('pastInvoices').filter(p => inR(p.date)).forEach(p => { const k = p.sub ? p.total / p.sub : 0;
      out.push({ cid: p.customerId, date: p.date, net: p.total, lines: (p.items || []).map(x => ({ key: G.serviceKey({ desc: x.name }), qty: x.qty, price: x.price * k })), past: true }); });
    return out;
  };
})(window.G);

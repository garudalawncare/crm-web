/* Garuda CRM — PDF invoices, quotes and customer statements (jsPDF, works offline). */
(function (G) {
  'use strict';
  const GREEN = [25, 96, 33], INK = [30, 42, 32], MUTED = [93, 107, 97], LINE = [220, 228, 218];
  let logo = null, logoFmt = 'PNG';
  G.logoChanged = () => { logo = null; };
  async function loadLogo() {
    if (logo !== null) return logo;
    try {
      const own = G.db().settings.hasLogo ? await G.photoBlob('logo') : null;
      if (!own) { logo = ''; return logo; }            // no logo uploaded → none (nothing from the app)
      logo = await G.blobToDataURL(own); logoFmt = /jpe?g/.test(own.type) ? 'JPEG' : 'PNG';
    } catch (e) { logo = ''; }
    return logo;
  }

  function header(doc, title, num, metaLines) {
    const S = G.db().settings, W = doc.internal.pageSize.getWidth();
    if (logo) doc.addImage(logo, logoFmt, 40, 34, 54, 54);
    doc.setTextColor(...INK); doc.setFont('helvetica', 'bold'); doc.setFontSize(16);
    doc.text(S.bizName || '', 104, 52);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...MUTED);
    const bl = [S.address, [S.phone, S.email].filter(Boolean).join('  ·  '), S.website, S.taxNo ? `${G.taxName()} # ${S.taxNo}` : ''].filter(Boolean);
    bl.forEach((l, i) => doc.text(l, 104, 66 + i * 11));
    doc.setFont('helvetica', 'bold'); doc.setFontSize(22); doc.setTextColor(...GREEN);
    doc.text(title, W - 40, 56, { align: 'right' });
    doc.setFontSize(10); doc.setTextColor(...INK);
    if (num) doc.text('# ' + num, W - 40, 72, { align: 'right' });
    doc.setFont('helvetica', 'normal'); doc.setTextColor(...MUTED);
    metaLines.forEach((l, i) => doc.text(l, W - 40, 86 + i * 12, { align: 'right' }));
    doc.setDrawColor(...LINE); doc.line(40, 124, W - 40, 124);
  }
  function billTo(doc, label, cust, address, y) {
    doc.setFontSize(9); doc.setTextColor(...MUTED); doc.text(label, 40, y);
    doc.setFontSize(11); doc.setTextColor(...INK); doc.setFont('helvetica', 'bold'); doc.text(cust.name || '', 40, y + 14);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...MUTED);
    const lines = [cust.company, address, cust.phone ? G.phoneFmt(G.phoneClean(cust.phone)) : "", cust.email].filter(Boolean);
    lines.forEach((l, i) => doc.text(String(l), 40, y + 27 + i * 11));
    return y + 34 + lines.length * 11;
  }
  function ensure(doc, y, need) { if (y + need > doc.internal.pageSize.getHeight() - 50) { doc.addPage(); return 50; } return y; }

  function itemsTable(doc, items, y) {
    const W = doc.internal.pageSize.getWidth(), R = W - 40;
    doc.setFillColor(234, 241, 233); doc.rect(40, y, W - 80, 20, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...INK);
    doc.text('Description', 48, y + 13); doc.text('Qty', R - 190, y + 13, { align: 'right' }); doc.text('Unit price', R - 100, y + 13, { align: 'right' }); doc.text('Amount', R - 8, y + 13, { align: 'right' });
    y += 20; doc.setFont('helvetica', 'normal');
    items.forEach(it => {
      const label = String(it.desc || '') + (it.date ? '  (' + G.fmtShort(it.date) + ')' : '');
      const lines = doc.splitTextToSize(label, R - 250 - 48);
      const hgt = Math.max(1, lines.length) * 11 + 10;
      y = ensure(doc, y, hgt);
      doc.setTextColor(...INK); doc.text(lines, 48, y + 14);
      doc.text(String(+it.qty || 0), R - 190, y + 14, { align: 'right' });
      doc.text(G.money(it.price), R - 100, y + 14, { align: 'right' });
      doc.text(G.money((+it.qty || 0) * (+it.price || 0)), R - 8, y + 14, { align: 'right' });
      y += hgt; doc.setDrawColor(...LINE); doc.line(40, y, R, y);
    });
    return y;
  }
  function totalsBlock(doc, rows, y) {
    const R = doc.internal.pageSize.getWidth() - 40;
    y = ensure(doc, y + 8, rows.length * 16 + 10);
    rows.forEach(([label, val, bold]) => {
      y += 16; doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(bold ? 11 : 9.5);
      doc.setTextColor(...(bold ? INK : MUTED)); doc.text(label, R - 120, y, { align: 'right' });
      doc.setTextColor(...INK); doc.text(val, R - 8, y, { align: 'right' });
    });
    return y + 10;
  }
  function footerText(doc, text, y) {
    if (!text) return y;
    const W = doc.internal.pageSize.getWidth();
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...MUTED);
    const lines = doc.splitTextToSize(text, W - 80);
    y = ensure(doc, y + 14, lines.length * 11);
    doc.text(lines, 40, y); return y + lines.length * 11;
  }
  const newDoc = () => new window.jspdf.jsPDF({ unit: 'pt', format: 'letter' });
  const b64 = doc => doc.output('datauristring').split(',')[1];

  // Any report as a PDF table. rows[0] is the header; a blank row starts a new section whose
  // next row is that section's header. Money columns are recognised by their header name.
  const MONEY_H = /\$|amount|total|balance|revenue|invoiced|received|expense|profit|labour|cost|value|tax|paid|owing|sales|ticket|before|previous|period|week|change|charged|remit/i;
  const NOT_MONEY_H = /%|hours|days|count|times|quantity|visits|reminders|#|sent|entries|invoice$|date|status|method|customer|vendor|category|job|note|service|address|city|phone|email|month|promised|due|issued/i;
  G.pdfReport = async function ({ title, sub, rows, summary, name }) {
    await loadLogo();
    const cols = Math.max(1, ...rows.map(r => r.length));
    const doc = new window.jspdf.jsPDF({ unit: 'pt', format: 'letter', orientation: cols > 6 ? 'landscape' : 'portrait' });
    const W = doc.internal.pageSize.getWidth(), X = 40, TW = W - 80;
    header(doc, 'REPORT', '', ['Printed ' + G.fmtDateY(G.today())]);
    let y = 150;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(...INK); doc.text(String(title), X, y);
    if (sub) { doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...MUTED); doc.text(String(sub), X, y + 15); y += 15; }
    y += 16;
    if (summary && summary.length) {
      const bw = TW / summary.length;
      summary.forEach(([l, v], i) => {
        doc.setFillColor(244, 247, 243); doc.rect(X + i * bw + 2, y, bw - 4, 40, 'F');
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...MUTED); doc.text(String(l), X + i * bw + 10, y + 14);
        doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...INK); doc.text(String(v), X + i * bw + 10, y + 31);
      });
      y += 54;
    }
    // Split into sections, format cells.
    const blank = r => !r.length || r.every(c => c === '' || c == null);
    const secs = []; let cur = null;
    rows.forEach(r => { if (blank(r)) { cur = null; return; } if (!cur) { cur = { head: r.map(String), body: [] }; secs.push(cur); } else cur.body.push(r); });
    const isMoney = (sec, k) => k > 0 && (sec.head[0] === 'Measure' || (MONEY_H.test(sec.head[k]) && !NOT_MONEY_H.test(sec.head[k])));
    const fmt = (sec, k, v) => typeof v === 'number' ? (isMoney(sec, k) ? G.money(v) : String(r2n(v))) : String(v == null ? '' : v);
    const r2n = v => Math.round(v * 100) / 100;
    secs.forEach(sec => {
      const n = sec.head.length, body = sec.body.map(r => sec.head.map((_, k) => fmt(sec, k, r[k])));
      const num = sec.head.map((_, k) => sec.body.some(r => typeof r[k] === 'number'));
      const len = sec.head.map((hd, k) => Math.min(40, Math.max(5, hd.length * 0.8, ...body.map(r => r[k].length))));
      const tl = len.reduce((a, b) => a + b, 0), cw = len.map(l => TW * l / tl);
      const drawHead = () => {
        doc.setFillColor(234, 241, 233); doc.rect(X, y, TW, 18, 'F');
        doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...INK);
        let x = X; sec.head.forEach((hd, k) => { const t = doc.splitTextToSize(hd, cw[k] - 8)[0] || ''; num[k] ? doc.text(t, x + cw[k] - 4, y + 12, { align: 'right' }) : doc.text(t, x + 4, y + 12); x += cw[k]; });
        y += 18; doc.setFont('helvetica', 'normal');
      };
      y = ensure(doc, y, 40); drawHead();
      body.forEach((r, ri) => {
        const lines = r.map((c, k) => doc.splitTextToSize(c, cw[k] - 8).slice(0, 3));
        const hgt = Math.max(...lines.map(l => l.length || 1)) * 10 + 6;
        if (y + hgt > doc.internal.pageSize.getHeight() - 50) { doc.addPage(); y = 50; drawHead(); }
        if (ri % 2) { doc.setFillColor(249, 251, 248); doc.rect(X, y, TW, hgt, 'F'); }
        doc.setFontSize(8); doc.setTextColor(...INK);
        let x = X; lines.forEach((l, k) => { num[k] ? doc.text(l, x + cw[k] - 4, y + 11, { align: 'right' }) : doc.text(l, x + 4, y + 11); x += cw[k]; });
        y += hgt;
      });
      if (!body.length) { doc.setTextColor(...MUTED); doc.text('Nothing in this period.', X + 4, y + 12); y += 18; }
      doc.setDrawColor(...LINE); doc.line(X, y, X + TW, y); y += 18;
    });
    const pages = doc.internal.getNumberOfPages();
    for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(...MUTED); doc.text(`${title} · page ${i} of ${pages}`, W / 2, doc.internal.pageSize.getHeight() - 24, { align: 'center' }); }
    return G.saveFile(`${name || 'report'}.pdf`, b64(doc), 'application/pdf', true);
  };

  // ---------- invoice (standard layout; see docs in BACKLOG "Invoice standard") ----------
  const hexRgb = hx => { const m = /^#?([0-9a-f]{6})$/i.exec(hx || ''); const n = m ? parseInt(m[1], 16) : 0x1f5e2a; return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const TONE_RGB = { paid: [[234, 241, 233], [31, 94, 42]], due: [[255, 241, 223], [168, 91, 0]], late: [[255, 214, 171], [124, 56, 0]], late31: [[251, 233, 231], [179, 38, 30]], grey: [[236, 238, 236], [74, 85, 76]] };
  G.pdfInvoice = async function (inv, opt = {}) {
    await loadLogo();
    const S = G.db().settings, D = G.docSettings(inv), c = G.customer(inv.customerId), t = G.calcDoc(inv), bal = G.balanceOf(inv);
    const st = G.invStatus(inv), tone = G.invTone(inv), HC = hexRgb(D.headerColor), modern = D.style !== 'clean', compact = D.layout === 'compact';
    const env = D.layout === 'env1' || D.layout === 'env2', dual = D.layout === 'env2';
    const doc = newDoc(), W = 612, H = 792, R = W - 40;
    const LS = { s: 36, m: 54, l: 72 }[D.logoSize] || 54;
    // 1. Header
    const hdrH = compact ? 86 : 124;
    if (modern) { doc.setFillColor(...HC); doc.rect(0, 0, W, hdrH, 'F'); }
    const onHdr = modern ? [255, 255, 255] : INK, subHdr = modern ? [225, 236, 226] : MUTED;
    let lx = dual ? 63 : 40;
    if (logo && !dual) { const sz = compact ? Math.min(LS, 48) : LS; doc.addImage(logo, logoFmt, 40, (hdrH - sz) / 2, sz, sz); lx = 40 + sz + 12; }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(compact ? 14 : 17); doc.setTextColor(...(modern ? onHdr : HC));
    doc.text(S.bizName || '', lx, compact ? 34 : 44);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...subHdr);
    const contact = [D.showPhone && S.phone, D.showEmail && S.email, D.showWebsite && S.website].filter(Boolean);
    const hl = compact ? [S.address, contact.join('  ·  ')] : [S.address].concat(contact);
    hl.filter(Boolean).forEach((l, k) => doc.text(String(l), lx, (compact ? 48 : 60) + k * 11));
    // 2-3. Title, number, status badge
    doc.setFont('helvetica', 'bold'); doc.setFontSize(compact ? 18 : 22); doc.setTextColor(...(modern ? onHdr : HC));
    doc.text('INVOICE', R, compact ? 36 : 46, { align: 'right' });
    doc.setFontSize(10); doc.setTextColor(...onHdr); doc.text(inv.num ? '#' + inv.num : inv.numberPending ? 'READY TO ISSUE' : 'DRAFT', R, compact ? 50 : 62, { align: 'right' });
    const label = G.invLabel(inv), [bg, fg] = TONE_RGB[tone] || TONE_RGB.grey;
    doc.setFontSize(8.5); const bw = doc.getTextWidth(label) + 14, by = compact ? 58 : 72;
    doc.setFillColor(...bg); doc.roundedRect(R - bw, by, bw, 15, 7, 7, 'F'); doc.setTextColor(...fg); doc.setFont('helvetica', 'bold'); doc.text(label, R - bw / 2, by + 10.5, { align: 'center' });
    if (!modern) { doc.setDrawColor(...HC); doc.setLineWidth(1.2); doc.line(40, hdrH - 6, R, hdrH - 6); doc.setLineWidth(0.5); }
    // 4. Bill to (inside the envelope window for #10 layouts)
    const props = [...new Set((inv.jobIds || []).map(j => { const job = G.get('jobs', j); return job ? G.addressOf(job.propertyId, job.customerId) : ''; }).concat((inv.items || []).map(x => x.where)).filter(Boolean))];
    const billAddr = c.billingAddress || props[0] || '';
    const bx = env ? 63 : 40, by0 = env ? 166 : hdrH + 26;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...MUTED); doc.text('BILL TO', bx, by0);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...INK); doc.text(c.name || '', bx, by0 + 14);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5);
    const bl = [c.company].concat(doc.splitTextToSize(billAddr, 250)).filter(Boolean);
    bl.forEach((l, k) => doc.text(String(l), bx, by0 + 27 + k * 12));
    let yL = by0 + 27 + bl.length * 12;
    if (props.length && props[0] !== billAddr) { doc.setFontSize(8.5); doc.setTextColor(...MUTED); doc.text('PROPERTY', bx, yL + 8); doc.setFontSize(9.5); doc.setTextColor(...INK);
      props.forEach((p, k) => doc.text(p, bx, yL + 21 + k * 12)); yL += 21 + props.length * 12; }
    // 5. Dates + terms
    const paidDate = st === 'paid' ? (G.paymentsFor(inv.id).map(p => p.date).sort().pop() || '') : '';
    // A revised invoice (a sent one changed after: the owner's decision of 8 Dec) says so, with the date, under the issue date.
    const meta = [['Issued', G.fmtDateY(inv.issued)]].concat(inv.revisedAt ? [['Revised', G.fmtDateY(inv.revisedAt)]] : [])
      .concat([['Due', inv.due ? G.fmtDateY(inv.due) : '—'], ['Terms', G.termLabel(inv.payTerm || G.custTerm(inv.customerId))]])
      .concat(paidDate && D.showPaidDate ? [['Paid', G.fmtDateY(paidDate)]] : []);
    let yR = by0;
    meta.forEach(([k, v]) => { doc.setFontSize(8.5); doc.setTextColor(...MUTED); doc.text(k, R - 120, yR + 2, { align: 'right' }); doc.setFontSize(10); doc.setTextColor(...INK); doc.text(v, R, yR + 2, { align: 'right' }); yR += 15; });
    // 14a. Late stamp
    if (D.lateStamp && st === 'overdue') { doc.setTextColor(179, 38, 30); doc.setDrawColor(179, 38, 30); doc.setLineWidth(1.5); doc.setFont('helvetica', 'bold'); doc.setFontSize(18);
      doc.roundedRect(R - 112, yR + 6, 112, 26, 4, 4, 'S'); doc.text('OVERDUE', R - 56, yR + 24, { align: 'center' }); doc.setLineWidth(0.5); yR += 38; doc.setFont('helvetica', 'normal'); }
    let y = Math.max(yL, yR) + 18;
    // 6. Line items (columns can be hidden; service date shown when lines have one)
    const showDate = (inv.items || []).some(x => x.date);
    const cols = [['Service date', 70, showDate, 'left'], ['Qty', 40, D.showQty, 'right'], ['Unit price', 72, D.showUnitPrice, 'right'], ['Total', 76, D.showLineTotal, 'right']].filter(x => x[2]);
    let cx = R - 8; const pos = cols.slice().reverse().map(col => { const at = cx; cx -= col[1]; return at; }).reverse();
    const descW = (cx - 8) - 48;
    doc.setFillColor(234, 241, 233); doc.rect(40, y, W - 80, 20, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...INK); doc.text('Description', 48, y + 13);
    cols.forEach((col, k) => doc.text(col[0], col[3] === 'right' ? pos[k] : pos[k] - col[1] + 8, y + 13, { align: col[3] }));
    y += 20; doc.setFont('helvetica', 'normal');
    (inv.items || []).filter(x => !(x.optional && !x.accepted)).forEach(it => {
      const lines = doc.splitTextToSize(String(it.desc || ''), descW), hgt = Math.max(1, lines.length) * 11 + 10;
      y = ensure(doc, y, hgt); doc.setTextColor(...INK); doc.text(lines, 48, y + 14);
      const vals = { 'Service date': it.date ? G.fmtShort(it.date) : '', Qty: String(+it.qty || 0), 'Unit price': G.money(it.price), Total: G.money(r2l((+it.qty || 0) * (+it.price || 0))) };
      cols.forEach((col, k) => doc.text(vals[col[0]], col[3] === 'right' ? pos[k] : pos[k] - col[1] + 8, y + 14, { align: col[3] }));
      y += hgt; doc.setDrawColor(...LINE); doc.line(40, y, R, y);
    });
    // 7-10. Totals
    const rows = G.showSubtotal(inv, t, G.paymentsFor(inv.id).some(p => p.deposit)) ? [['Subtotal', G.money(t.sub)]] : [];   // owner, 7 Dec (point 8)
    const disc0 = t.refund ? t.origDisc : t.disc;
    if (disc0) rows.push([inv.discountPct ? `Discount ${inv.discountPct}%` : 'Discount', '-' + G.money(disc0)]);
    { const tr = G.taxRow(t); if (tr) rows.push([tr[0], G.money(tr[1])]); }
    rows.push(['Total', G.money(t.refund ? t.origTotal : t.total), true]);
    if (t.refund) rows.push([`Refund (incl. ${G.taxName()})`, '-' + G.money(t.refund)], ['Total after refund', G.money(t.total), true]);
    const pays = G.paymentsFor(inv.id), isCr = G.isCreditPay;
    const deps = pays.filter(p => p.deposit).sort((a, b) => a.date.localeCompare(b.date)).map(p => [p.date, +p.amount || 0]);
    let cr = r2l(pays.filter(p => !p.deposit && isCr(p)).reduce((s2, p) => s2 + p.amount, 0));
    let pd = r2l(pays.filter(p => !p.deposit && !isCr(p)).reduce((s2, p) => s2 + p.amount, 0)), left = G.refundsOn(inv.id);
    const take = v => { const x = Math.min(v, left); left = r2l(left - x); return r2l(v - x); };
    pd = take(pd); cr = take(cr); for (let k = deps.length - 1; k >= 0; k--) deps[k][1] = take(deps[k][1]);
    deps.forEach(([dt, a]) => { if (a) rows.push([`Deposit collected • ${G.fmtDateY(dt)}`, '-' + G.money(a)]); });
    if (cr) rows.push(['Credit applied', '-' + G.money(cr)]);
    if (pd) rows.push(['Paid', '-' + G.money(pd)]);
    rows.push(['Invoice balance', G.money(bal), true]);
    if (D.accountBalance) rows.push(['Account balance', G.money(r2l(G.customerBalance(inv.customerId) - G.customerCredit(inv.customerId)))]);
    y = totalsBlock(doc, rows, y);
    // 11. Client message
    if (inv.notes) { y = ensure(doc, y + 10, 30); doc.setFontSize(8.5); doc.setTextColor(...MUTED); doc.text('MESSAGE', 40, y + 4); doc.setFontSize(9.5); doc.setTextColor(...INK);
      const ml = doc.splitTextToSize(inv.notes, W - 80); y = ensure(doc, y + 16, ml.length * 12); doc.text(ml, 40, y); y += ml.length * 12; }
    // Customer signature captured when the work was completed (latest one on this invoice).
    const sv = G.all('visits').filter(v => v.invoiceId === inv.id && v.signatureId).sort((a, b) => b.date.localeCompare(a.date))[0];
    if (sv) { const b = await G.photoBlob(sv.signatureId); if (b) { const url = await G.blobToDataURL(b); y = ensure(doc, y + 16, 90);
      doc.setFontSize(9); doc.setTextColor(...MUTED); doc.text(`Customer signature — ${G.fmtDateY(sv.date)}`, 40, y);
      doc.addImage(url, 'PNG', 40, y + 6, 180, 60); doc.setDrawColor(...LINE); doc.line(40, y + 68, 220, y + 68); y += 76; } }
    // 12. Contract / disclaimer
    if (D.terms && bal > 0) { doc.setFont('helvetica', 'normal'); doc.setFontSize(+D.footerSize || 8); doc.setTextColor(...MUTED);
      const tl = doc.splitTextToSize(D.terms, W - 80); y = ensure(doc, y + 18, tl.length * ((+D.footerSize || 8) + 3)); doc.text(tl, 40, y); y += tl.length * ((+D.footerSize || 8) + 3); }
    // 14b. Return payment stub (#8 envelope), unpaid invoices only
    if (D.paymentStub && G.isOpenInv(inv) && bal > 0) {
      const stubH = 230; if (y > H - stubH - 40) { doc.addPage(); }
      const sy = H - stubH - 30;
      doc.setDrawColor(...MUTED); doc.setLineDashPattern([4, 3], 0); doc.line(30, sy, W - 30, sy); doc.setLineDashPattern([], 0);
      doc.setFontSize(8); doc.setTextColor(...MUTED); doc.text('- - Cut here: please return this part with your payment - -', W / 2, sy - 4, { align: 'center' });
      doc.setFontSize(9); doc.text('REMIT TO', 40, sy + 26); doc.setTextColor(...INK); doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text(S.bizName || '', 40, sy + 40);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.splitTextToSize(S.address || '', 240).forEach((l, k) => doc.text(l, 40, sy + 54 + k * 12));
      const sr = [['Customer', c.name || ''], ['Invoice', G.docNo(inv)], ['Due', inv.due ? G.fmtDateY(inv.due) : '—'], ['Amount due', G.money(bal)], ['Amount enclosed', '$ ______________']];
      sr.forEach(([k, v], n) => { doc.setFontSize(8.5); doc.setTextColor(...MUTED); doc.text(k, R - 150, sy + 26 + n * 18, { align: 'right' }); doc.setFontSize(10.5); doc.setTextColor(...INK); doc.setFont('helvetica', k === 'Amount due' ? 'bold' : 'normal'); doc.text(v, R, sy + 26 + n * 18, { align: 'right' }); doc.setFont('helvetica', 'normal'); });
    }
    // 13. Tax ID bottom-left on every page
    if (S.taxNo) { const n = doc.getNumberOfPages(); for (let p = 1; p <= n; p++) { doc.setPage(p); doc.setFontSize(+D.footerSize || 8); doc.setTextColor(...MUTED); doc.text(`${G.taxName()} # ${S.taxNo}`, 40, H - 22); } }
    if (opt.raw) return doc;
    return G.saveFile(`Invoice-${inv.num || 'Draft'}-${safe(c.name)}.pdf`, b64(doc), 'application/pdf', true);
  };
  const r2l = n => Math.round((+n || 0) * 100) / 100;

  G.pdfQuote = async function (q, opt = {}) {
    await loadLogo();
    const S = G.db().settings, c = G.customer(q.customerId), t = G.calcDoc(q);
    const doc = newDoc();
    header(doc, 'QUOTE', q.num, [`Date: ${G.fmtDateY(q.created)}`, q.validUntil ? `Valid until: ${G.fmtDateY(q.validUntil)}` : ''].filter(Boolean));
    let y = billTo(doc, 'PREPARED FOR', c, G.addressOf(q.propertyId, q.customerId), 148);
    if (q.title) { doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...INK); doc.text(q.title, 40, y + 4); y += 14; }
    const main = q.items.filter(i => !i.optional || i.accepted), extra = q.items.filter(i => i.optional && !i.accepted);
    y = itemsTable(doc, main, y + 6);
    const rows = G.showSubtotal(q, t, G.depositDue(q) - G.depositPaid(q) > 0.004) ? [['Subtotal', G.money(t.sub)]] : [];   // owner, 7 Dec (point 8)
    if (t.disc) rows.push(['Discount', '-' + G.money(t.disc)]);
    { const tr = G.taxRow(t); if (tr) rows.push([tr[0], G.money(tr[1])]); }
    rows.push(['Total', G.money(t.total), true]);
    y = totalsBlock(doc, rows, y);
    y = footerText(doc, q.notes, y);
    { const left = r2l(G.depositDue(q) - G.depositPaid(q)); if (G.depositDue(q) && left > 0.004) y = totalsBlock(doc, [['Deposit required', G.money(left), true]], y - 10); }   // item 48 (7 Dec)
    if (extra.length) {   // item 48 leftover (owner, 8 Dec): once the quote is approved, an extra left out was declined, and says so
      const done = ['approved', 'converted'].includes(q.status);
      y = ensure(doc, y + 10, 40);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...INK); doc.text(done ? 'Declined add-ons (not included in the total)' : 'Optional add-ons (not included in the total)', 40, y + 8);
      y = itemsTable(doc, done ? extra.map(i => Object.assign({}, i, { desc: 'Declined: ' + (i.desc || '') })) : extra, y + 16);
    }
    footerText(doc, S.quoteTerms, y);
    if (opt.raw) return doc;   // tests read the text, as for invoices and statements
    return G.saveFile(`Quote-${q.num || 'Draft'}-${safe(c.name)}.pdf`, b64(doc), 'application/pdf', true);
  };

  // Account statement: every invoice and payment for a customer with running balance.
  G.pdfStatement = async function (cid, opt = {}) {
    await loadLogo();
    const c = G.customer(cid), W = 612, R = W - 40;
    const invs = G.all('invoices').filter(i => i.customerId === cid && i.status !== 'draft' && i.status !== 'void');
    const pays = G.all('payments').filter(p => p.customerId === cid && !p.voided);
    const paidNums = p => G.allocsOf(p.id).filter(a => !a.reverses && a.kind === 'paid' && G.allocNet(a) > 0.004).map(a => (G.get('invoices', a.invoiceId) || {}).num).filter(Boolean);
    const refs = G.all('refunds').filter(x => x.customerId === cid);
    // Owner, 7 Dec (point 6): an invoice row carries its service names and every visit date ("May 6", the month as a word).
    const rows = invs.map(i => ({ date: i.issued, desc: `Invoice ${G.docNo(i)}` + (sv => sv ? ' — ' + sv : '')(G.invServices(i)), amt: G.calcDoc(i).total }))
      .concat(pays.map(p => ({ date: p.date, desc: `Payment — ${p.method}${paidNums(p).length ? ' (inv #' + paidNums(p).join(', #') + ')' : ''}`, amt: -p.amount })))
      .concat(refs.map(x => ({ date: x.date, desc: `Refund — ${x.method}${x.invoiceId && G.get('invoices', x.invoiceId) ? ' (inv #' + G.get('invoices', x.invoiceId).num + ')' : ' (credit)'}`, amt: +x.amount })))
      .sort((a, b) => a.date.localeCompare(b.date));
    const doc = newDoc();
    header(doc, 'STATEMENT', '', [`Date: ${G.fmtDateY(G.today())}`]);
    let y = billTo(doc, 'ACCOUNT', c, c.billingAddress || G.addressOf('', cid), 148) + 6;
    doc.setFillColor(234, 241, 233); doc.rect(40, y, W - 80, 20, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...INK);
    doc.text('Date', 48, y + 13); doc.text('Description', 130, y + 13); doc.text('Amount', R - 100, y + 13, { align: 'right' }); doc.text('Balance', R - 8, y + 13, { align: 'right' });
    y += 20; doc.setFont('helvetica', 'normal');
    // The Date column has no year: a year row starts the list and marks each change of year. A long description wraps.
    let run = 0, yr = '';
    const descW = R - 160 - 130;
    rows.forEach(r => {
      const y4 = String(r.date || '').slice(0, 4);
      if (y4 !== yr) { yr = y4; y = ensure(doc, y, 36); doc.setFont('helvetica', 'bold'); doc.text(y4, 48, y + 13); doc.setFont('helvetica', 'normal'); y += 18; doc.setDrawColor(...LINE); doc.line(40, y, R, y); }
      const dl = doc.splitTextToSize(r.desc, descW), rh = Math.max(20, dl.length * 11 + 9);
      run = G.r2(run + r.amt); y = ensure(doc, y, rh);
      doc.text(G.fmtShort(r.date), 48, y + 14); doc.text(dl, 130, y + 14);
      doc.text(G.money(r.amt), R - 100, y + 14, { align: 'right' }); doc.text(G.money(run), R - 8, y + 14, { align: 'right' });
      y += rh; doc.setDrawColor(...LINE); doc.line(40, y, R, y);
    });
    const owe = G.customerBalance(cid), cr = G.customerCredit(cid), net = G.r2(owe - cr);
    // Deposits held for a quote are listed on their own lines, never taken off what is due.
    const held = G.heldDeposits(cid).map(p => [`Deposit held for quote ${G.docNo(G.get('quotes', p.quoteId))}`, G.money(p.amount)]);
    // Owner, 7 Dec (point 7): "Open invoices" only when a credit or a held deposit line sits with it; else Balance due alone.
    y = totalsBlock(doc, (cr || held.length ? [['Open invoices', G.money(owe)]] : []).concat(cr ? [['Credit available', '-' + G.money(cr)]] : [])
      .concat([[net < 0 ? 'Credit balance' : 'Balance due', G.money(Math.abs(net)), true]]).concat(held), y);
    footerText(doc, G.db().settings.terms, y);
    if (opt.raw) return doc;
    return G.saveFile(`Statement-${safe(c.name)}-${G.today()}.pdf`, b64(doc), 'application/pdf', true);
  };

  function safe(s) { return String(s || '').replace(/[^\w-]+/g, '_').slice(0, 40); }
})(window.G);

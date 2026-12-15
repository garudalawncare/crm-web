/* Garuda CRM — Excel (.xlsx) export, written on the phone with no library and no internet.
   Every sheet opens with a header block: company name, report name, the period it covers, any
   filter, and when it was printed; then a bold, frozen table header, real dates, money as money,
   and a totals row. One file per export (several sheets when the data has parts, e.g. invoices
   and their line items). */
(function (G) {
  'use strict';
  // ---------- zip (stored, no compression — small files, simple and safe) ----------
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(files) {
    const enc = new TextEncoder(), parts = [], dir = []; let off = 0;
    const u16 = v => [v & 255, (v >>> 8) & 255], u32 = v => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    files.forEach(([name, text]) => {
      const nb = enc.encode(name), data = enc.encode(text), crc = crc32(data);
      const head = [].concat(u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc), u32(data.length), u32(data.length), u16(nb.length), u16(0));
      parts.push(new Uint8Array(head), nb, data);
      dir.push([[].concat(u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc), u32(data.length), u32(data.length), u16(nb.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(off)), nb]);
      off += head.length + nb.length + data.length;
    });
    let dlen = 0; const dparts = [];
    dir.forEach(([h, nb]) => { dparts.push(new Uint8Array(h), nb); dlen += h.length + nb.length; });
    const end = new Uint8Array([].concat(u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(dlen), u32(off), u16(0)));
    const all = parts.concat(dparts, [end]), size = all.reduce((s, a) => s + a.length, 0), out = new Uint8Array(size);
    let p = 0; all.forEach(a => { out.set(a, p); p += a.length; });
    return out;
  }
  const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };

  // ---------- sheet XML ----------
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  const colName = i => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  const serial = d => { const [y, m, dd] = d.split('-').map(Number); return (Date.UTC(y, m - 1, dd) - Date.UTC(1899, 11, 30)) / 86400000; };
  // Columns that are money (numbers) unless the header says otherwise.
  const NOT_MONEY = /%|hours|minutes|days|count|times|qty|quantity|visits|reminders|#|number|num\b|year|month|rate|jobs|customers|invoices/i;
  // Style ids: 0 normal · 1 company · 2 report name · 3 info · 4 table header · 5 money · 6 date · 7 totals label · 8 totals money · 9 number
  const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00;[Red]-&quot;$&quot;#,##0.00"/><numFmt numFmtId="165" formatCode="mmm d, yyyy"/></numFmts>
<fonts count="5"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><color rgb="FF1F5E2A"/><name val="Calibri"/></font><font><b/><sz val="12"/><name val="Calibri"/></font><font><sz val="10"/><color rgb="FF56645A"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEAF1E9"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top style="thin"><color rgb="FF8A9A8D"/></top><bottom style="thin"><color rgb="FF8A9A8D"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="10">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="4" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="4" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="4" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

  function sheetXml(sh, meta) {
    const table = sh.rows.filter(r => r && r.length), head = table[0] || [], body = table.slice(1);
    const n = Math.max(1, ...table.map(r => r.length));
    const isNum = v => typeof v === 'number' && isFinite(v);
    const kind = head.map((hd, c) => {
      const vals = body.map(r => r[c]).filter(v => v !== '' && v != null);
      if (!vals.length) return 'text';
      if (vals.every(v => typeof v === 'string' && ISO.test(v))) return 'date';
      if (vals.every(isNum)) return (sh.money ? sh.money.includes(c) : !NOT_MONEY.test(String(hd))) ? 'money' : 'num';
      return 'text';
    });
    const rows = []; let r = 0;
    const cell = (c, v, s) => {
      const ref = colName(c) + (r + 1);
      if (v === '' || v == null) return s ? `<c r="${ref}" s="${s}"/>` : '';
      if (isNum(v)) return `<c r="${ref}" s="${s || 0}"><v>${v}</v></c>`;
      return `<c r="${ref}" s="${s || 0}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
    };
    const push = cells => { rows.push(`<row r="${r + 1}">${cells.join('')}</row>`); r++; };
    // Header block
    if (meta.company) push([cell(0, meta.company, 1)]);
    push([cell(0, sh.title || meta.title, 2)]);
    push([cell(0, 'Period: ' + meta.period, 3)]);
    if (sh.filter || meta.filter) push([cell(0, 'Showing: ' + (sh.filter || meta.filter), 3)]);
    push([cell(0, 'Printed: ' + meta.printed, 3)]);
    push([]);
    const headRow = r;
    push(head.map((v, c) => cell(c, v, 4)));
    body.forEach(row => push(row.map((v, c) => {
      if (kind[c] === 'date' && typeof v === 'string' && ISO.test(v)) return cell(c, serial(v), 6);
      if (kind[c] === 'money' && isNum(v)) return cell(c, Math.round(v * 100) / 100, 5);
      return cell(c, v, 0);
    })));
    // Totals row (money columns), when there is something to add up
    if (body.length && kind.includes('money') && sh.totals !== false) {
      const first = headRow + 2, last = r;
      push(head.map((_, c) => c === 0 ? cell(0, 'Total', 7) : kind[c] === 'money' ? `<c r="${colName(c)}${r + 1}" s="8"><f>SUM(${colName(c)}${first}:${colName(c)}${last})</f><v>${Math.round(body.reduce((s, x) => s + (isNum(x[c]) ? x[c] : 0), 0) * 100) / 100}</v></c>` : cell(c, '', 7)));
    }
    const widths = head.map((_, c) => Math.min(48, Math.max(10, ...table.map(x => String(x[c] == null ? '' : x[c]).length + 2), kind[c] === 'date' ? 13 : 0)));
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetViews><sheetView workbookViewId="0"><pane ySplit="${headRow + 1}" topLeftCell="A${headRow + 2}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${widths.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>
<sheetData>${rows.join('')}</sheetData>
<pageSetup orientation="${n > 6 ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;
  }

  // Period text for a set of rows: from the first to the last date found, or the range given.
  const fmt = d => G.fmtDateY(d);
  G.periodOf = (rows, from, to) => {
    if (from && to) return { from, to, text: from === to ? fmt(from) : `${fmt(from)} – ${fmt(to)}` };
    const ds = []; (rows || []).slice(1).forEach(r => r.forEach(v => { if (typeof v === 'string' && ISO.test(v)) ds.push(v); }));
    if (!ds.length) return { from: '', to: '', text: 'All records (no dates)' };
    ds.sort(); return { from: ds[0], to: ds[ds.length - 1], text: `${fmt(ds[0])} – ${fmt(ds[ds.length - 1])} (all records)` };
  };

  // opts: { title, base, sheets: [{ name, title?, rows, filter?, money? }], from?, to?, filter? }
  // Every spreadsheet leaves the app only through the locked space (owner's decision, 15 Dec: decision 4 revised — the
  // whole books, a list's own export and a report's Excel alike). A single invoice, quote or statement PDF stays outside.
  G.xlsxExport = async function (opts) {
    const btn = opts.btn || G.fbLast();   // the button that asked: its "Downloaded ✓" is not lost to the unlock's Confirm (E1, 15 Dec)
    if (!(await G.unlockSpace('Exporting a spreadsheet'))) return false;
    const S = G.db().settings, company = S.bizName || '';
    if (!company) G.warn('Tip: add your business name in Business settings so it prints on exports and invoices.');
    const per = G.periodOf(opts.sheets[0].rows, opts.from, opts.to);
    const meta = { company, title: opts.title, period: per.text, filter: opts.filter || '', printed: new Date().toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' }) };
    const sheets = opts.sheets.map((s, i) => ({ name: String(s.name || 'Sheet' + (i + 1)).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31), xml: sheetXml(s, meta) }));
    const files = [
      ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
      ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`],
      ['docProps/core.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(opts.title)}</dc:title><dc:creator>${esc(company)}</dc:creator></cp:coreProperties>`],
      ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', STYLES]
    ].concat(sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, s.xml]));
    const safe = s => String(s || '').split(/[^\w]+/).map(w => w ? w[0].toUpperCase() + w.slice(1) : '').join('');
    const fname = `${company ? safe(company) + '_' : ''}${safe(opts.base || opts.title)}${per.from ? `_${per.from}_to_${per.to}` : ''}.xlsx`;
    G._lastXlsx = { name: fname, files };   // for tests
    return G.saveFile(fname, b64(zip(files)), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', true, { sheets: opts.sheets, meta, btn: btn || undefined });
  };
})(window.G);

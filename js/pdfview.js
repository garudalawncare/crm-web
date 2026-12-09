/* Garuda CRM — PDFs open inside the app first. ✕ closes; Share and Save only when tapped.
   Rendering uses pdf.js (Mozilla, Apache-2.0, local copy in js/vendor) — works with no signal. */
(function (G) {
  'use strict';
  const h = G.h;
  let lib = null;
  function loadLib() {
    if (lib) return lib;
    lib = new Promise((ok, bad) => {
      const s = document.createElement('script'); s.src = 'js/vendor/pdf.min.js';
      s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'js/vendor/pdf.worker.min.js'; ok(window.pdfjsLib); };
      s.onerror = () => { lib = null; bad(new Error('viewer not available')); };
      document.head.appendChild(s);
    });
    return lib;
  }
  const bytes = b64 => { const s = atob(b64), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; };

  // Save a copy on the phone: Documents/GarudaCRM on Android, a normal download in a browser.
  // The button says how it went (the button feedback standard, 7 Dec): "Saved ✓", or what went wrong under it.
  G.savePdfCopy = async function (name, b64) {
    const P = G.native();
    if (P && P.Filesystem) {
      const r = await G.saveToPhone(name, b64, true);
      if (r.ok) G.fb('#pvSave', 'words', 'Saved ✓'); else G.fb('#pvSave', 'fail', 'Could not save', { why: r.why + ' — use Share to pick a place' });
      return r.ok;
    }
    const a = document.createElement('a'); a.href = 'data:application/pdf;base64,' + b64; a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); G.fb('#pvSave', 'words', 'Downloaded ✓');
    return true;
  };

  // Something to do when the next PDF is shared from the viewer (e.g. mark an invoice sent).
  let shareHook = null;
  G.onPdfShare = fn => { shareHook = fn; };
  G.pdfView = async function (name, b64) {
    G.closePdf();
    const onShare = shareHook; shareHook = null;
    const wrap = document.createElement('div'); wrap.id = 'pdfView'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-label', name);
    wrap.innerHTML = `<div class="pv-bar"><button class="icon-btn" id="pvClose" aria-label="Close">✕</button><b class="pv-name">${h(name)}</b>
        ${G.native() ? '<button class="btn alt sm" id="pvOpen">Open</button>' : ''}<button class="btn alt sm" id="pvShare">Share</button><button class="btn alt sm" id="pvSave">Save</button></div>
      <div class="pv-pages" id="pvPages"><div class="empty">Opening…</div></div>
      <div class="pv-zoom"><button class="btn alt sm" id="pvOut" aria-label="Smaller">−</button><button class="btn alt sm" id="pvIn" aria-label="Bigger">+</button></div>`;
    document.body.appendChild(wrap); document.body.classList.add('pv-open');
    wrap.querySelector('#pvClose').onclick = G.closePdf;
    // Item 39 (7 Dec): a document counts as sent only after a share that went through — not a cancelled share sheet; in a
    // browser "Share" is a download, so it asks.
    wrap.querySelector('#pvShare').onclick = async () => { const r = await G.saveFile(name, b64, 'application/pdf', true, { direct: true });
      if (!onShare) return;
      if (r === true) onShare('share');
      else if (r === 'download') { G.closePdf(); if (await G.confirm('Did you send it?', 'Yes, it was sent', false)) onShare('share'); } };   // (the viewer closes so the question is on top)
    wrap.querySelector('#pvSave').onclick = async () => { await G.savePdfCopy(name, b64); if (onShare) onShare('save'); };
    // Open (owner, 7 Dec): the PDF goes to another app too, by Android's "Open with".
    const op = wrap.querySelector('#pvOpen');
    if (op) op.onclick = async () => { const r = await G.openWith(name, b64, 'application/pdf', true); if (!r.ok) G.fb('#pvOpen', 'fail', 'Could not open', { why: r.why }); };
    const pages = wrap.querySelector('#pvPages');
    let zoom = 1, doc = null;
    const draw = async () => {
      if (!doc) return;
      const w = Math.max(200, (pages.clientWidth - 16) * zoom), ratio = Math.min(2, window.devicePixelRatio || 1);
      const frag = document.createDocumentFragment();
      for (let n = 1; n <= doc.numPages; n++) {
        const pg = await doc.getPage(n), v1 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: (w / v1.width) * ratio });
        const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; c.style.width = w + 'px'; c.className = 'pv-page';
        await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        frag.appendChild(c);
      }
      if (!document.getElementById('pdfView')) return;
      pages.innerHTML = ''; pages.appendChild(frag);
    };
    wrap.querySelector('#pvIn').onclick = () => { zoom = Math.min(3, zoom + 0.5); draw(); };
    wrap.querySelector('#pvOut').onclick = () => { zoom = Math.max(1, zoom - 0.5); draw(); };
    try {
      const L = await loadLib();
      doc = await L.getDocument({ data: bytes(b64), isEvalSupported: false }).promise;
      wrap.dataset.pages = doc.numPages;
      await draw();
      wrap.dataset.ready = '1';
    } catch (e) {
      pages.innerHTML = `<div class="empty">Could not show the PDF here.<br>Use <b>Share</b> or <b>Save</b> to open it in another app.</div>`;
    }
  };
  G.closePdf = () => { const w = document.getElementById('pdfView'); if (w) w.remove(); document.body.classList.remove('pv-open'); };

  // ---------- the Excel preview (owner, 7 Dec: "before download we can see") ----------
  // On the phone an Excel export opens here first, as tables — a tab per sheet when there are several — with Open in Excel
  // (Android's "Open with"), Save (Documents/GarudaCRM) and Share at the top. The web keeps its plain download.
  const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const cell = v => v == null ? '' : typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(2)) : String(v);
  G.xlView = function (name, b64, sheets, meta) {
    G.closeXl();
    const wrap = document.createElement('div'); wrap.id = 'xlView'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-label', name);
    let tab = 0;
    const table = s => { const rows = (s.rows || []); if (!rows.length) return '<div class="empty">Nothing in this sheet.</div>';
      const head = rows[0], body = rows.slice(1);
      return `<table class="xl-t"><thead><tr>${head.map(c => `<th>${h(cell(c))}</th>`).join('')}</tr></thead><tbody>${body.map(r => `<tr>${head.map((_, i) => `<td class="${typeof r[i] === 'number' ? 'n' : ''}">${h(cell(r[i]))}</td>`).join('')}</tr>`).join('')}</tbody></table>`; };
    const draw = () => { wrap.querySelector('#xlBody').innerHTML = `${meta && meta.title ? `<p class="xl-meta"><b>${h(meta.title)}</b>${meta.period ? ' · ' + h(meta.period) : ''}</p>` : ''}${table(sheets[tab])}`;
      wrap.querySelectorAll('.xl-tabs button').forEach((b, i) => b.classList.toggle('on', i === tab)); };
    wrap.innerHTML = `<div class="pv-bar"><button class="icon-btn" id="xlClose" aria-label="Close">✕</button><b class="pv-name">${h(name)}</b></div>
      <div class="xl-acts"><button class="btn sm" id="xlOpen">Open in Excel</button><button class="btn alt sm" id="xlSave">Save</button><button class="btn alt sm" id="xlShare">Share</button></div>
      ${sheets.length > 1 ? `<div class="tabs xl-tabs">${sheets.map((s, i) => `<button data-xl-tab="${i}">${h(s.name || 'Sheet ' + (i + 1))}</button>`).join('')}</div>` : ''}
      <div class="xl-body" id="xlBody"></div>`;
    document.body.appendChild(wrap); document.body.classList.add('pv-open');
    wrap.querySelector('#xlClose').onclick = G.closeXl;
    wrap.querySelectorAll('[data-xl-tab]').forEach(b => { b.onclick = () => { tab = +b.dataset.xlTab; draw(); }; });
    wrap.querySelector('#xlOpen').onclick = async () => { const r = await G.openWith(name, b64, XLSX, true); if (!r.ok) G.fb('#xlOpen', 'fail', 'Could not open', { why: r.why }); };
    wrap.querySelector('#xlSave').onclick = async () => { const r = await G.saveToPhone(name, b64, true); if (r.ok) G.fb('#xlSave', 'words', 'Saved ✓'); else G.fb('#xlSave', 'fail', 'Could not save', { why: r.why }); };
    wrap.querySelector('#xlShare').onclick = () => G.saveFile(name, b64, XLSX, true, { direct: true, btn: '#xlShare' });
    draw();
    return 'preview';
  };
  G.closeXl = () => { const w = document.getElementById('xlView'); if (w) { w.remove(); if (!document.getElementById('pdfView')) document.body.classList.remove('pv-open'); } };
  // Android back button / Escape closes the viewer first.
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { G.closePdf(); G.closeXl(); } });
})(window.G);

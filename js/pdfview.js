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
  G.savePdfCopy = async function (name, b64) {
    const P = G.native();
    if (P && P.Filesystem) {
      try {
        await P.Filesystem.writeFile({ path: 'GarudaCRM/' + name, data: b64, directory: 'DOCUMENTS', recursive: true });
        G.warn('Saved to Documents/GarudaCRM'); return;
      } catch (e) { G.warn('Could not save here — use Share to pick a place'); return; }
    }
    const a = document.createElement('a'); a.href = 'data:application/pdf;base64,' + b64; a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); G.warn('Downloaded ' + name);
  };

  // Something to do when the next PDF is shared from the viewer (e.g. mark an invoice sent).
  let shareHook = null;
  G.onPdfShare = fn => { shareHook = fn; };
  G.pdfView = async function (name, b64) {
    G.closePdf();
    const onShare = shareHook; shareHook = null;
    const wrap = document.createElement('div'); wrap.id = 'pdfView'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-label', name);
    wrap.innerHTML = `<div class="pv-bar"><button class="icon-btn" id="pvClose" aria-label="Close">✕</button><b class="pv-name">${h(name)}</b>
        <button class="btn alt sm" id="pvShare">Share</button><button class="btn alt sm" id="pvSave">Save</button></div>
      <div class="pv-pages" id="pvPages"><div class="empty">Opening…</div></div>
      <div class="pv-zoom"><button class="btn alt sm" id="pvOut" aria-label="Smaller">−</button><button class="btn alt sm" id="pvIn" aria-label="Bigger">+</button></div>`;
    document.body.appendChild(wrap); document.body.classList.add('pv-open');
    wrap.querySelector('#pvClose').onclick = G.closePdf;
    wrap.querySelector('#pvShare').onclick = async () => { await G.saveFile(name, b64, 'application/pdf', true, { direct: true }); if (onShare) onShare('share'); };
    wrap.querySelector('#pvSave').onclick = async () => { await G.savePdfCopy(name, b64); if (onShare) onShare('save'); };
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
  // Android back button / Escape closes the viewer first.
  document.addEventListener('keydown', e => { if (e.key === 'Escape') G.closePdf(); });
})(window.G);

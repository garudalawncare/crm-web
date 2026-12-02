/* Garuda CRM — UI building blocks: sheets, forms, line items, photos, native file sharing. */
(function (G) {
  'use strict';
  const { h, money } = G;
  const $ = s => document.querySelector(s);
  G.$ = $;

  // ---------- toast ----------
  let toastTimer;
  // Optional action button, e.g. G.toast('Visit done', 'Invoice now', fn).
  // Owner's rule (19 Nov): no pop-ups for things that went fine — the screen shows the result.
  // G.toast is kept so old calls are harmless (it shows nothing). G.warn shows a problem or something
  // the owner must know (e.g. where a file was saved).
  G.toast = function () {};
  G.warn = msg => showToast(msg);
  G.warnAct = (msg, label, fn) => showToast(msg, label, fn);   // something to know, with one action
  function showToast(msg, actionLabel, fn, label2, fn2) {
    const t = $('#toast'); t.innerHTML = ''; t.hidden = false;
    const m = document.createElement('span'); m.textContent = msg; t.appendChild(m);
    if (actionLabel) {
      const b = document.createElement('button'); b.className = 'toast-btn'; b.textContent = actionLabel;
      b.onclick = () => { t.hidden = true; fn(); };
      t.appendChild(b);
    }
    if (label2) { const b2 = document.createElement('button'); b2.className = 'toast-btn alt'; b2.textContent = label2; b2.onclick = () => { t.hidden = true; fn2(); }; t.appendChild(b2); }
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, actionLabel ? 6000 : 3000);
  }

  // Make a change. Deleting / voiding / cancelling / merging pass { ask } and are confirmed first;
  // there is no Undo pop-up afterwards.
  G.undoable = async function (msg, change, opt = {}) {
    if (opt.ask && !(await G.confirm(opt.ask, opt.yes || 'Yes', opt.danger !== false))) return false;
    if (opt.trash) await G.trashing(opt.trash, change); else await change();
    G.save(); G.render();
    return true;
  };

  // ---------- actions (event delegation) ----------
  // Any element with data-act="name" calls G.actions[name](dataset, element, event).
  G.actions = {};
  G.actChange = G.actChange || {};   // handlers for data-act-change inputs (defined early: every view file uses it)
  G.act = (name, fn) => { G.actions[name] = fn; };
  // Enter (or the keyboard's Go / Next) never saves a form half-filled: it moves to the next box, and the
  // last box just closes the keyboard. Only the Save button saves. Text areas keep Enter for new lines.
  const fieldsOf = f => [...f.elements].filter(x => !x.disabled && x.offsetParent !== null && /^(INPUT|SELECT|TEXTAREA)$/.test(x.tagName)
    && !['hidden', 'button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'color'].includes(x.type));
  document.addEventListener('keydown', e => {
    const el = e.target;
    if (e.key !== 'Enter' || e.isComposing || !el || !el.form || el.tagName === 'TEXTAREA' || /^(BUTTON)$/.test(el.tagName) || ['submit', 'button'].includes(el.type)) return;
    e.preventDefault();
    const all = fieldsOf(el.form), next = all[all.indexOf(el) + 1];
    if (next) next.focus(); else el.blur();
  }, true);
  document.addEventListener('focusin', e => { const el = e.target; if (el && el.form && el.tagName === 'INPUT' && !el.enterKeyHint) { const all = fieldsOf(el.form); el.enterKeyHint = all.indexOf(el) < all.length - 1 ? 'next' : 'done'; } });
  G.act('clearTime', (d, el) => { el.previousElementSibling.value = ''; });
  document.addEventListener('click', e => {
    if (e.target.closest('a[data-link]')) return;   // a plain link inside a tappable row: just follow it
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const fn = G.actions[el.dataset.act];
    if (!fn) return;
    e.preventDefault(); e.stopPropagation();
    fn(el.dataset, el, e);
  });

  // ---------- bottom sheet ----------
  let sheetGen = 0;
  G.sheetOpen = () => !$('#sheetWrap').hidden;
  G.openSheet = function (html, onSubmit) {
    const s = $('#sheet'), gen = ++sheetGen;
    s.innerHTML = html; $('#sheetWrap').hidden = false; s.scrollTop = 0;
    document.body.classList.add('noscroll');
    const form = s.querySelector('form');
    if (form && onSubmit) {
      form.addEventListener('submit', async e => {
        e.preventDefault();
        const r = await onSubmit(new FormData(form), form);
        // Close only if the handler didn't reject the input or open another sheet.
        if (r !== false && gen === sheetGen) G.closeSheet();
      });
    }
    return s;
  };
  G.closeSheet = function () { $('#sheetWrap').hidden = true; $('#sheet').innerHTML = ''; document.body.classList.remove('noscroll'); };
  G.act('close', () => G.closeSheet());
  document.addEventListener('DOMContentLoaded', () => {
    $('#sheetWrap').addEventListener('click', e => { if (e.target.id === 'sheetWrap') G.closeSheet(); });
  });

  G.confirm = (msg, yes = 'Delete', danger = true) => new Promise(res => {
    G.openSheet(`<h2>${h(msg)}</h2><div class="actions"><button class="btn alt" id="cNo">Cancel</button><button class="btn ${danger ? 'red' : ''}" id="cYes">${h(yes)}</button></div>`);
    $('#cNo').onclick = () => { G.closeSheet(); res(false); };
    $('#cYes').onclick = () => { G.closeSheet(); res(true); };
  });

  G.prompt = (title, label, type = 'text') => new Promise(res => {
    G.openSheet(`<h2>${h(title)}</h2><form>${G.fld(label, 'v', '', type, 'required autocomplete="off"')}${G.formEnd('OK')}</form>`, fd => { res(fd.get('v')); });
    const x = G.$('#sheet [data-act=close]'); if (x) x.addEventListener('click', () => res(null));
  });

  // Search helper: matches words in any order; phone numbers match ignoring spaces/dashes.
  G.matches = (q, text) => {
    q = String(q || '').toLowerCase().trim(); if (!q) return true;
    const t = String(text || '').toLowerCase(), digits = t.replace(/\D/g, '');
    return q.split(/\s+/).every(w => t.includes(w) || (/^\d{3,}$/.test(w.replace(/\D/g, '')) && digits.includes(w.replace(/\D/g, ''))));
  };
  G.customerSearchText = c => [c.name, c.company, c.phone, c.phone2, c.email, c.billingAddress, (c.tags || []).join(' '), G.propsOf(c.id).map(p => p.address).join(' ')].join(' ');

  // Customer field for forms: a button that opens a searchable picker (name, address or phone).
  G.customerField = function (value, disabled) {
    const c = value && G.get('customers', value);
    return `<div class="fld"><span>Customer *</span><input type="hidden" name="customerId" value="${h(value || '')}">
      <button type="button" class="pick-btn ${c ? '' : 'empty-pick'}" id="custPick" ${disabled ? 'disabled' : ''}><span>${c ? h(c.name) + (c.prospect ? ' (prospect)' : '') : 'Search or pick a customer'}</span></button></div>`;
  };
  G.wireCustomerField = function (sheet) {
    const btn = sheet.querySelector('#custPick'), inp = sheet.querySelector('[name=customerId]');
    if (!btn) return;
    const choose = c => {
      inp.value = c.id; btn.classList.remove('empty-pick'); btn.querySelector('span').textContent = c.name;
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    };
    btn.onclick = () => {
      const pop = document.createElement('div'); pop.className = 'popover';
      pop.innerHTML = `<h2>Choose customer</h2><input class="search" id="cpQ" placeholder="Name, address or phone…" autocomplete="off">
        <button type="button" class="btn alt block" id="cpNew">+ New customer</button><div class="list" id="cpL"></div><button type="button" class="btn alt block" id="cpX">Cancel</button>`;
      sheet.appendChild(pop); sheet.scrollTop = 0;
      const list = G.all('customers').filter(c => !G.isInactive(c)).slice().sort((a, b) => a.name.localeCompare(b.name));
      const draw = q => {
        const f = list.filter(c => G.matches(q, G.customerSearchText(c))).slice(0, 60);
        pop.querySelector('#cpL').innerHTML = f.map(c => { const a = (G.propsOf(c.id)[0] || {}).address || c.billingAddress || ''; return `<div class="row" data-cid="${c.id}"><div class="avatar">${h(G.initials(c.name))}</div><div class="main"><b>${h(c.name)}${c.prospect ? ' <span class="badge b-prospect">prospect</span>' : ''}</b><small>${h([a, c.phone || c.phone2].filter(Boolean).join(' · '))}</small></div></div>`; }).join('') || '<div class="empty">No match. Tap “+ New customer”.</div>';
        pop.querySelectorAll('[data-cid]').forEach(r => r.onclick = () => { choose(G.get('customers', r.dataset.cid)); pop.remove(); });
      };
      const q = pop.querySelector('#cpQ'); q.oninput = () => draw(q.value); draw('');
      setTimeout(() => q.focus(), 50);
      pop.querySelector('#cpX').onclick = () => pop.remove();
      pop.querySelector('#cpNew').onclick = () => {
        pop.innerHTML = `<h2>New customer</h2>${G.fld('Name *', 'ncName', q.value && !/\d{3}/.test(q.value) ? q.value : '', 'text', 'id="ncName"')}${G.fld('Phone', 'ncPhone', /\d{3}/.test(q.value) ? G.phoneFmt(G.phoneClean(q.value)) : '', 'tel', 'id="ncPhone" data-phone placeholder="+1-000-000-0000"')}${G.fld('Service address', 'ncAddr', '', 'text', 'id="ncAddr"')}
          <div class="actions"><button type="button" class="btn alt" id="ncX">Cancel</button><button type="button" class="btn" id="ncOk">Add customer</button></div>`;
        G.wireAddress(pop.querySelector('#ncAddr'));
        pop.querySelector('#ncX').onclick = () => pop.remove();
        pop.querySelector('#ncOk').onclick = () => {
          const name = pop.querySelector('#ncName').value.trim(); if (!name) { G.warn('Enter a name'); return; }
          const addr = pop.querySelector('#ncAddr').value.trim();
          const c = G.add('customers', { name, phone: G.phoneClean(pop.querySelector('#ncPhone').value), billingAddress: addr, tags: [], created: G.today() });
          if (addr) { const prop = G.add('properties', { customerId: c.id, address: addr, type: 'Single family', pricePerCut: 0, created: G.today() }); G.addrCoords(pop.querySelector('#ncAddr'), prop); }
          G.save(); choose(c); pop.remove();
        };
      };
    };
  };

  // Time field: empty by default, with a clear button (a job only has a time if you pick one).
  G.timeFld = (label, name, val) => `<label class="fld"><span>${label}</span><div class="time-row"><input name="${name}" type="time" value="${h(val || '')}"><button type="button" class="btn alt" aria-label="Clear time" data-act="clearTime">✕</button></div></label>`;

  // Pick from a list in a sheet (used for choosing customers, jobs, etc.).
  G.pick = (title, rows, onPick, extraHtml = '') => {
    G.openSheet(`<h2>${h(title)}</h2><input class="search" id="pickQ" placeholder="Search…" autocomplete="off">${extraHtml}<div class="list" id="pickL"></div><button class="btn alt block" data-act="close">Cancel</button>`);
    const draw = q => {
      const f = rows.filter(r => G.matches(q, r.search || (r.title + ' ' + (r.sub || '')))).slice(0, 80);
      $('#pickL').innerHTML = f.map(r => `<div class="row" data-pick="${h(r.id)}"><div class="main"><b>${h(r.title)}</b><small>${h(r.sub || '')}</small></div></div>`).join('') || '<div class="empty">Nothing found</div>';
      $('#pickL').querySelectorAll('[data-pick]').forEach(el => el.onclick = () => onPick(el.dataset.pick));
    };
    $('#pickQ').oninput = e => draw(e.target.value); draw('');
  };

  // ---------- form fields ----------
  G.fld = (label, name, val, type = 'text', extra = '') =>
    `<label class="fld"><span>${label}</span><input name="${name}" type="${type}" value="${h(val)}" ${extra}></label>`;
  G.area = (label, name, val, extra = '') => `<label class="fld"><span>${label}</span><textarea name="${name}" ${extra}>${h(val)}</textarea></label>`;
  G.sel = (label, name, val, opts, extra = '') => `<label class="fld"><span>${label}</span><select name="${name}" ${extra}>${opts.map(o => {
    const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${h(v)}" ${String(v) === String(val) ? 'selected' : ''}>${h(t)}</option>`;
  }).join('')}</select></label>`;
  G.formEnd = (label, extra = '') => `<div class="actions sticky-actions">${extra}<button type="button" class="btn alt" data-act="close">Cancel</button><button class="btn">${label}</button></div>`;
  G.customerOpts = () => [['', '— Select customer —']].concat(G.all('customers').filter(c => !G.isInactive(c)).slice().sort((a, b) => a.name.localeCompare(b.name)).map(c => [c.id, c.name + (c.prospect ? ' (prospect)' : '')]));
  G.propertyOpts = cid => { const ps = cid ? G.propsOf(cid) : []; return [['', ps.length ? '— Select property —' : 'No property']].concat(ps.map(p => [p.id, p.address])); };
  // Keep a property <select> in sync with the customer <select> in the same form.
  G.wireCustomerProperty = function (form) {
    const c = form.querySelector('[name=customerId]'), p = form.querySelector('[name=propertyId]');
    if (!c || !p) return;
    c.addEventListener('change', () => {
      const opts = G.propertyOpts(c.value);
      p.innerHTML = opts.map(([v, t]) => `<option value="${h(v)}">${h(t)}</option>`).join('');
      if (opts.length === 2) p.value = opts[1][0];
    });
  };

  // ---------- line items editor ----------
  // opt.optional: show an "Optional" tick per line (quotes only).
  G.itemsEditor = function (items, discount, discountPct, opt = {}) {
    const rows = items && items.length ? items : [{ desc: '', qty: 1, price: '', taxable: true }];
    return `<div class="fld"><span>Line items</span>
      <div id="liRows" data-optional="${opt.optional ? 1 : ''}">${rows.map(i => liRow(i, opt.optional)).join('')}</div>
      <div class="actions"><button type="button" class="btn alt" id="liAdd">+ Line</button><button type="button" class="btn alt" id="liSvc">+ From price list</button></div>
      <div class="grid2 mt">${G.fld('Discount %', 'discountPct', discountPct || '', 'number', 'step="0.1" min="0" max="100" id="liPct" inputmode="decimal"')}${G.fld('Discount $', 'discount', discount || '', 'number', 'step="0.01" min="0" id="liDisc" inputmode="decimal"')}</div>
      <div class="totals-mini" id="liTotal"></div></div>`;
  };
  function liRow(i, optional) {
    const meta = [i.date ? G.fmtShort(i.date) : '', i.where || ''].filter(Boolean).join(' · ');
    return `<div class="li-row" data-date="${h(i.date || '')}" data-where="${h(i.where || '')}" data-sid="${h(i.serviceId || '')}" data-job="${h(i.jobId || '')}">
      <div class="li-d"><input type="text" class="li-desc" placeholder="Service or item" data-k="desc" value="${h(i.desc)}" aria-label="Description">${meta ? `<div class="li-meta">${h(meta)}</div>` : ''}</div>
      <label class="li-q"><small>Qty</small><input type="number" inputmode="decimal" step="any" min="0" data-k="qty" value="${h(i.qty)}"></label>
      <label class="li-p"><small>Price $</small><input type="number" inputmode="decimal" step="0.01" data-k="price" placeholder="0.00" value="${h(i.price)}"></label>
      <div class="li-checks"><label ${G.taxShown() ? '' : 'hidden'}><input type="checkbox" data-k="taxable" ${i.taxable === false ? '' : 'checked'}> ${h(G.taxName())}</label>
        ${optional ? `<label><input type="checkbox" data-k="optional" ${i.optional ? 'checked' : ''}> Optional</label>` : ''}</div>
      <button type="button" class="li-x" aria-label="Remove line">✕</button></div>`;
  }
  G.wireItems = function (sheet) {
    const box = sheet.querySelector('#liRows'); if (!box) return;
    const upd = () => {
      const iss = sheet.querySelector('[name=issued]'), rate = G._editTaxRate !== undefined ? G._editTaxRate : G.rateOn((iss && iss.value) || G.today());
      const t = G.calc(G.readItems(sheet, true), +sheet.querySelector('#liDisc').value || 0, +sheet.querySelector('#liPct').value || 0, G._editDiscMode === undefined ? 'ntFirst' : G._editDiscMode, rate);
      const optTotal = G.readItems(sheet, true).filter(i => i.optional).reduce((a, i) => a + i.qty * i.price, 0);
      sheet.querySelector('#liTotal').innerHTML = `Subtotal ${money(t.sub)}${t.disc ? '<br>Discount −' + money(t.disc) : ''}${t.tax || G.taxShown() ? `<br>${h(G.taxName())} ${money(t.tax)}` : ''}<br><b>Total ${money(t.total)}</b>${optTotal ? `<br><span class="muted">+ optional items ${money(optTotal)}</span>` : ''}`;
    };
    const add = i => { box.insertAdjacentHTML('beforeend', liRow(i, !!box.dataset.optional)); upd(); };
    sheet.querySelector('#liAdd').onclick = () => add({ desc: '', qty: 1, price: '', taxable: true });
    sheet.querySelector('#liSvc').onclick = () => {
      const list = G.all('services').slice().sort((a, b) => (a.sort || 0) - (b.sort || 0));
      const pop = document.createElement('div'); pop.className = 'popover';
      pop.innerHTML = `<h2>Price list</h2><div class="list">${list.map(s => `<div class="row" data-sid="${s.id}"><div class="main"><b>${h(s.name)}</b><small>${+s.price ? money(s.price) + ' / ' + h(s.unit || 'job') : 'no price set — enter it on the line'}${s.category ? ' · ' + h(s.category) : ''}</small></div></div>`).join('')}</div><button type="button" class="btn alt block">Close</button>`;
      sheet.appendChild(pop); sheet.scrollTop = 0;
      pop.querySelector('button').onclick = () => pop.remove();
      pop.querySelectorAll('[data-sid]').forEach(r => r.onclick = () => {
        const s = G.get('services', r.dataset.sid); pop.remove();
        const empty = [...box.children].find(x => !x.querySelector('[data-k=desc]').value && !x.querySelector('[data-k=price]').value);
        if (empty) empty.remove();
        // A mowing-type service on a property with its own price per cut uses that price.
        const propSel = sheet.querySelector('[name=propertyId]'), prop = propSel && G.property(propSel.value);
        const perCut = prop && +prop.pricePerCut && /mow|cut|grass/i.test(s.name) ? +prop.pricePerCut : null;
        // Already on the job (e.g. filled in from the price per cut): update that line, never add it twice.
        const same = [...box.children].find(x => x.querySelector('[data-k=desc]').value.trim().toLowerCase() === String(s.name).trim().toLowerCase());
        if (same) { const pr = same.querySelector('[data-k=price]'); if (!+pr.value) pr.value = perCut != null ? perCut : s.price; same.dataset.sid = s.id; upd(); return; }
        add({ desc: s.name, qty: 1, price: perCut != null ? perCut : s.price, taxable: s.taxable !== false, serviceId: s.id });
      });
    };
    box.addEventListener('click', e => { if (e.target.classList.contains('li-x')) { e.target.parentElement.remove(); upd(); } });
    const form = box.closest('form') || box.parentElement;
    form.addEventListener('input', upd); form.addEventListener('change', upd); upd();
  };
  // The tax tick shows once a rate is set (or on a document that carries one); at 0% there is nothing to decide.
  G.taxShown = () => G.taxInUse() || +G._editTaxRate > 0;
  G.readItems = (sheet, loose) => [...sheet.querySelectorAll('.li-row')].map(r => {
    const it = {
      desc: r.querySelector('[data-k=desc]').value.trim(),
      qty: +r.querySelector('[data-k=qty]').value || 0,
      price: +r.querySelector('[data-k=price]').value || 0,
      taxable: r.querySelector('[data-k=taxable]').checked
    };
    const o = r.querySelector('[data-k=optional]'); if (o && o.checked) it.optional = true;
    if (r.dataset.date) it.date = r.dataset.date;
    if (r.dataset.sid) it.serviceId = r.dataset.sid;
    if (r.dataset.job) it.jobId = r.dataset.job;
    if (r.dataset.where) it.where = r.dataset.where;
    return it;
  }).filter(i => loose || i.desc || i.price);

  // ---------- badges, rows ----------
  G.badge = s => `<span class="badge b-${h(s)}">${h(String(s).replace('_', ' '))}</span>`;
  G.invBadge = inv => `<span class="badge t-${G.invTone(inv)}">${h(G.invLabel(inv))}</span>`;
  G.empty = msg => `<div class="list"><div class="empty">${msg}</div></div>`;

  // ---------- photos ----------
  // Resize to max 1600px JPEG so hundreds of photos fit comfortably on the phone.
  G.takePhoto = () => new Promise(res => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return res(null);
      try {
        const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = URL.createObjectURL(f); });
        const k = Math.min(1, 1600 / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(img.src);
        const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.82));
        const id = G.uid(); await G.photoPut(id, blob); res(id);
      } catch (e) { G.warn('Could not read that photo'); res(null); }
    };
    inp.click();
  });
  const urlCache = new Map();
  // A photo this phone does not hold (taken on another phone; sync build 5) is fetched from the server when it is
  // shown; meanwhile, or with no signal, a grey card says so and the app carries on.
  G.photoURL = async (id, local) => { if (urlCache.has(id)) return urlCache.get(id); const b = local ? await G.photoGet(id) : await G.photoBlob(id); if (!b) return ''; const u = URL.createObjectURL(b); urlCache.set(id, u); return u; };
  G.photoBlob = async id => (await G.photoGet(id)) || (G.photoFetch ? await G.photoFetch(id) : null);
  const NO_PHOTO = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="#e5e7eb"/><text x="60" y="56" font-family="sans-serif" font-size="13" fill="#374151" text-anchor="middle">On the server</text><text x="60" y="74" font-family="sans-serif" font-size="11" fill="#4b5563" text-anchor="middle">shows with signal</text></svg>');
  G.NO_PHOTO = NO_PHOTO;
  G.fillPhotos = async root => {
    const later = [];
    for (const img of root.querySelectorAll('img[data-photo]')) { const u = await G.photoURL(img.dataset.photo, true); if (u) img.src = u; else { img.src = NO_PHOTO; img.classList.add('ph-away'); later.push(img); } }
    for (const img of later) { const u = await G.photoURL(img.dataset.photo); if (u && img.isConnected) { img.src = u; img.classList.remove('ph-away'); } }
  };
  G.act('viewPhoto', async d => {
    const u = await G.photoURL(d.id);
    if (!u) { G.warn('This photo is on the server and shows when there is signal.'); return; }
    G.openSheet(`<img src="${u}" style="width:100%;border-radius:10px"><div class="actions"><button class="btn alt" id="phShare">Share</button><button class="btn red" id="phDel">Delete</button><button class="btn alt" data-act="close">Close</button></div>`);
    $('#phShare').onclick = async () => { const b = await G.photoGet(d.id); const data = (await G.blobToDataURL(b)).split(',')[1]; G.saveFile(`photo-${G.today()}.jpg`, data, 'image/jpeg', true); };
    $('#phDel').onclick = async () => {
      if (!(await G.confirm('Delete this photo?'))) return;
      G.all('visits').forEach(v => { if (v.photos) v.photos = v.photos.filter(p => p.id !== d.id); });
      G.all('properties').forEach(p => { if (p.photos) p.photos = p.photos.filter(x => x.id !== d.id); });
      G.all('expenses').forEach(e => { if (e.photoId === d.id) e.photoId = ''; });
      await G.photoDel(d.id); if (G.photosGone && !G.photoRefs().has(d.id)) G.photosGone([d.id]);   // and the server's copy
      G.save(); G.render();
    };
  });

  // ---------- native bridge (Android app) ----------
  G.native = () => (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) ? window.Capacitor.Plugins : null;

  // Save a file and open the Android share sheet (save to Drive, WhatsApp to yourself, print…).
  // In a browser it downloads instead.
  G.saveFile = async function (name, data, mime, isBase64, opt = {}) {
    // PDFs open in the app first; Share / Save on the viewer come back here with opt.direct.
    if (mime === 'application/pdf' && isBase64 && !opt.direct && G.pdfView) return G.pdfView(name, data);
    const P = G.native();
    if (P && P.Filesystem && P.Share) {
      try {
        const r = await P.Filesystem.writeFile(isBase64 ? { path: name, data, directory: 'CACHE' } : { path: name, data, directory: 'CACHE', encoding: 'utf8' });
        await P.Share.share({ title: name, url: r.uri, dialogTitle: name });
      } catch (e) { if (!/cancel/i.test(e.message || '')) G.warn('Could not share file: ' + (e.message || e)); }
      return;
    }
    const blob = isBase64 ? await (await fetch(`data:${mime};base64,${data}`)).blob() : new Blob([data], { type: mime });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  // Shared PDFs / CSVs / backups are written to the cache only to hand them to the share sheet; clear them on start.
  G.cleanShareCache = async function () {
    const P = G.native(); if (!P || !P.Filesystem) return;
    try {
      const ls = await P.Filesystem.readdir({ path: '', directory: 'CACHE' });
      for (const n of ls.files.map(f => typeof f === 'string' ? f : f.name).filter(n => /\.(pdf|csv|json)$/i.test(n))) await P.Filesystem.deleteFile({ path: n, directory: 'CACHE' });
    } catch (e) { /* nothing to clean */ }
  };

  // Automatic daily backup into the phone's Documents/GarudaCRM folder (Android app only).
  G.autoBackup = async function (force) {
    const P = G.native(), S = G.db().settings;
    if (!P || !P.Filesystem || (!S.autoBackup && !force)) return false;
    if (!force && S.lastAutoBackup === G.today()) return false;
    // Documents is readable by other apps and by a computer over USB, so only an encrypted
    // backup goes there. Without a backup password it stays in the app's private storage.
    const locked = !!S.backupPass;
    const name = `GarudaCRM/garuda-crm-backup-${G.today()}${locked ? '-locked' : ''}.json`;
    let data = await G.exportData(false);
    if (locked) data = await G.encrypt(data, S.backupPass);
    const write = dir => P.Filesystem.writeFile({ path: name, data, directory: dir, encoding: 'utf8', recursive: true });
    let where = locked ? 'Documents/GarudaCRM (encrypted)' : 'app storage (private)';
    if (locked) { try { await write('DOCUMENTS'); } catch (e) { await write('DATA'); where = 'app storage (encrypted)'; } } else await write('DATA');
    // Remove any old unencrypted backups left in Documents by earlier versions.
    try {
      const ls = await P.Filesystem.readdir({ path: 'GarudaCRM', directory: 'DOCUMENTS' });
      for (const f of ls.files.map(f => typeof f === 'string' ? f : f.name).filter(n => /^garuda-crm-backup-\d{4}-\d\d-\d\d\.json$/.test(n))) await P.Filesystem.deleteFile({ path: 'GarudaCRM/' + f, directory: 'DOCUMENTS' });
    } catch (e) { /* folder may not exist */ }
    // Keep the 14 newest daily backups.
    try {
      const dir = where.startsWith('app storage') ? 'DATA' : 'DOCUMENTS';
      const ls = await P.Filesystem.readdir({ path: 'GarudaCRM', directory: dir });
      const files = ls.files.map(f => typeof f === 'string' ? f : f.name).filter(n => /^garuda-crm-backup-.*\.json$/.test(n)).sort();
      for (const f of files.slice(0, Math.max(0, files.length - 14))) await P.Filesystem.deleteFile({ path: 'GarudaCRM/' + f, directory: dir });
    } catch (e) { /* ignore cleanup errors */ }
    S.lastAutoBackup = G.today(); S.lastBackupWhere = where; G.save();
    return where;
  };

  // Phone boxes (data-phone): show +1-000-000-0000 as soon as there are 10 digits (typed or pasted in
  // any shape); a number that cannot fit gets a warning under the box but still saves as typed.
  const phoneBox = (el, final) => {
    const v = el.value, c = G.phoneClean(v), ok = G.phoneOk(c);
    if (ok && c && v !== G.phoneFmt(c)) el.value = G.phoneFmt(c);
    const lab = el.closest('label') || el.parentNode; let w = lab.querySelector('.ph-warn');
    const bad = final && v.trim() && !ok;
    if (bad && !w) { w = document.createElement('small'); w.className = 'ph-warn red-t'; w.textContent = '⚠ Not a 10-digit number. It will be saved as typed and flagged.'; lab.appendChild(w); }
    if (!bad && w) w.remove();
  };
  document.addEventListener('input', e => { if (e.target.matches && e.target.matches('input[data-phone]')) phoneBox(e.target, false); });
  document.addEventListener('focusout', e => { if (e.target.matches && e.target.matches('input[data-phone]')) phoneBox(e.target, true); });

  // Phone actions (these open the phone's own dialer / maps; the app never contacts anyone by itself).
  G.tel = p => 'tel:' + G.phoneClean(p).replace(/[^\d+]/g, '');
  G.sms = (p, body) => 'sms:' + G.phoneClean(p).replace(/[^\d+]/g, '') + (body ? '?body=' + encodeURIComponent(body) : '');
  // Navigate to a property: exact GPS point when saved, otherwise the address.
  // Navigate sends the written address: Google finds the exact house. A saved map spot is often only
  // "somewhere on the street" (the free map data lacks many house numbers), so it is used only when
  // there is no address at all. (Owner, 24 Nov: 7274 Gagliano Dr opened 7246.)
  G.mapUrl = (a, prop) => String(a || '').trim() ? 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + encodeURIComponent(String(a).trim())
    : prop && prop.lat ? `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${prop.lat},${prop.lng}` : '';
  // Call / Text / Map buttons. A missing phone number or address shows a greyed-out button, never a dead link.
  G.contactBar = function (c, addr, prop, o = {}) {
    const ph = c.phone || c.phone2, ph2 = c.phone2 || c.phone;
    const item = (ok, href, icon, label, why, attrs = '') => ok ? `<a class="ct" href="${href}" ${attrs}><span>${icon}</span>${label}</a>` : `<span class="ct off" title="${why}" aria-disabled="true"><span>${icon}</span>${label}<small>${why}</small></span>`;
    return `<div class="contact">${item(!!ph, G.tel(ph), '📞', 'Call', 'no phone')}${item(!!ph2, G.sms(ph2, o.smsBody), o.smsIcon || '💬', o.smsLabel || 'Text', 'no phone')}${item(!!addr, G.mapUrl(addr, prop), '📍', 'Map', 'no address', 'target="_blank" rel="noopener"')}${o.fourth || ''}</div>`;
  };
})(window.G);

/* Drag to reorder rows: drag the ≡ handle, or press and hold a row. Scrolls near screen edges. */
(function (G) {
  'use strict';
  G.enableDrag = function (list, onDrop) {
    if (!list) return;
    let drag = null, holdTimer = null, startY = 0, startX = 0, scrollTimer = null;
    const rows = () => [...list.querySelectorAll('.row[data-drag-id]')];
    const begin = (row, y) => {
      clearTimeout(holdTimer);
      const all = rows();
      drag = { row, all, from: all.indexOf(row), to: all.indexOf(row), startY: y, h: row.offsetHeight, scroll0: window.scrollY };
      row.classList.add('dragging'); list.classList.add('drag-active');
      if (navigator.vibrate) try { navigator.vibrate(15); } catch (e) { /* ignore */ }
    };
    const move = y => {
      if (!drag) return;
      const dy = y - drag.startY + (window.scrollY - drag.scroll0);
      drag.row.style.transform = `translateY(${dy}px)`;
      const to = Math.max(0, Math.min(drag.all.length - 1, drag.from + Math.round(dy / drag.h)));
      drag.to = to;
      drag.all.forEach((r, i) => {
        if (r === drag.row) return;
        let shift = 0;
        if (drag.from < to && i > drag.from && i <= to) shift = -drag.h;
        if (drag.from > to && i < drag.from && i >= to) shift = drag.h;
        r.style.transform = shift ? `translateY(${shift}px)` : '';
      });
      // Auto-scroll when the finger is near the top or bottom edge.
      clearInterval(scrollTimer);
      const edge = 90, H = window.innerHeight;
      if (y < edge || y > H - 140) scrollTimer = setInterval(() => { window.scrollBy(0, y < edge ? -12 : 12); move(y); }, 30);
    };
    const end = () => {
      clearTimeout(holdTimer); clearInterval(scrollTimer);
      if (!drag) return;
      const { all, from, to, row } = drag; drag = null;
      all.forEach(r => { r.style.transform = ''; r.classList.remove('dragging'); });
      list.classList.remove('drag-active');
      row.dataset.justDragged = '1'; setTimeout(() => { delete row.dataset.justDragged; }, 300);
      if (from !== to) { const ids = all.map(r => r.dataset.dragId); const [m] = ids.splice(from, 1); ids.splice(to, 0, m); onDrop(ids); }
    };
    // Touch: a handle drags at once; anywhere else on the row needs a 400ms hold without moving.
    list.addEventListener('touchstart', e => {
      const row = e.target.closest('.row[data-drag-id]'); if (!row) return;
      const y = e.touches[0].clientY; startY = y; startX = e.touches[0].clientX;
      if (e.target.closest('.drag-handle')) { begin(row, y); return; }
      if (e.target.closest('button,a,input')) return;
      holdTimer = setTimeout(() => begin(row, startY), 400);
    }, { passive: true });
    list.addEventListener('touchmove', e => {
      const y = e.touches[0].clientY;
      if (!drag) { if (Math.abs(y - startY) > 8 || Math.abs(e.touches[0].clientX - startX) > 8) clearTimeout(holdTimer); return; }
      e.preventDefault(); move(y);
    }, { passive: false });
    list.addEventListener('touchend', end); list.addEventListener('touchcancel', end);
    // Mouse / pen (desktop testing): drag by the handle at once, or hold the row 400ms without moving.
    list.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch') return;
      const hnd = e.target.closest('.drag-handle'), row = e.target.closest('.row[data-drag-id]'); if (!row) return;
      if (!hnd && e.target.closest('button,a,input')) return;
      const x0 = e.clientX, y0 = e.clientY;
      let held = !!hnd, t = null;
      const go = () => { held = true; begin(row, y0); };
      if (hnd) { e.preventDefault(); go(); } else t = setTimeout(go, 400);
      const mv = ev => { if (!held) { if (Math.abs(ev.clientX - x0) > 8 || Math.abs(ev.clientY - y0) > 8) { clearTimeout(t); cleanup(); } return; } move(ev.clientY); };
      const up = () => { clearTimeout(t); if (held) end(); cleanup(); };
      const cleanup = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
    });
    // A drag must not also count as a tap on the row.
    list.addEventListener('click', e => { const r = e.target.closest('.row'); if (r && r.dataset.justDragged) { e.stopPropagation(); e.preventDefault(); } }, true);
  };

  // Swipe a row sideways (N10): right = acts.right(row), left = acts.left(row). The action strip slides out
  // under the row; it only fires past about 45% of the width, a shorter swipe springs back. Up-down still
  // scrolls; a hold (drag) or a tap is never a swipe.
  G.enableSwipe = function (list, acts) {
    if (!list) return;
    let s = null;
    const start = (row, x, y) => { if (!row || list.classList.contains('drag-active')) return; s = { row, x, y, dx: 0, on: false }; };
    const moveTo = (x, y, ev) => {
      if (!s || list.classList.contains('drag-active')) { s = null; return; }
      const dx = x - s.x, dy = y - s.y;
      if (!s.on) { if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.3) { s.on = true; s.row.classList.add('swiping'); } else if (Math.abs(dy) > 10) { s = null; return; } else return; }
      if ((dx > 0 && !acts.right) || (dx < 0 && !acts.left)) { s.dx = 0; s.row.style.transform = ''; return; }
      if (ev && ev.cancelable) ev.preventDefault();
      s.dx = dx; s.row.style.transform = `translateX(${dx}px)`;
      s.row.classList.toggle('swipe-ready', Math.abs(dx) > s.row.offsetWidth * 0.45);
    };
    const finish = () => {
      if (!s) return; const { row, dx, on } = s; s = null;
      if (!on) return;
      row.dataset.justDragged = '1'; setTimeout(() => { delete row.dataset.justDragged; }, 300);
      const fire = Math.abs(dx) > row.offsetWidth * 0.45;
      row.classList.remove('swipe-ready'); row.style.transition = 'transform .18s ease'; row.style.transform = '';
      setTimeout(() => { row.style.transition = ''; row.classList.remove('swiping'); }, 200);
      if (fire) (dx > 0 ? acts.right : acts.left)(row);
    };
    list.addEventListener('touchstart', e => { if (e.touches.length === 1) start(e.target.closest('.row[data-swipe]'), e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
    list.addEventListener('touchmove', e => moveTo(e.touches[0].clientX, e.touches[0].clientY, e), { passive: false });
    list.addEventListener('touchend', finish); list.addEventListener('touchcancel', () => { if (s) { s.dx = 0; finish(); } });
    list.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch' || e.target.closest('button,a,input')) return;
      start(e.target.closest('.row[data-swipe]'), e.clientX, e.clientY);
      const mv = ev => moveTo(ev.clientX, ev.clientY, ev), up = () => { finish(); window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
    });
    list.addEventListener('click', e => { const r = e.target.closest('.row'); if (r && r.dataset.justDragged) { e.stopPropagation(); e.preventDefault(); } }, true);
  };
  // Open a link outside the app (Google Maps) the same way a tapped link does.
  G.openOut = url => { if (!url) return; const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); };

  /* Signature pad on a <canvas>. Returns { isEmpty(), clear(), toBlob() }. */
  G.signaturePad = function (canvas) {
    const ratio = window.devicePixelRatio || 1, rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * ratio; canvas.height = rect.height * ratio;
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio); ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#1e2a20';
    let down = false, empty = true, last = null;
    const pt = e => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    canvas.addEventListener('pointerdown', e => { down = true; last = pt(e); canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', e => { if (!down) return; const p = pt(e); ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); last = p; empty = false; });
    const stop = () => { down = false; };
    canvas.addEventListener('pointerup', stop); canvas.addEventListener('pointercancel', stop);
    return {
      isEmpty: () => empty,
      clear: () => { ctx.clearRect(0, 0, canvas.width, canvas.height); empty = true; },
      toBlob: () => new Promise(res => canvas.toBlob(res, 'image/png'))
    };
  };
})(window.G);

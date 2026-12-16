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
  // A problem found while a form was being saved is told in the form, above its buttons and scrolled into view — at the
  // place it happened (owner's decision, 7 Dec: failure in words where it happened). Anything else keeps the bar.
  let submitForm = null, submitAt = 0;
  document.addEventListener('submit', e => { submitForm = e.target; submitAt = Date.now(); const old = e.target.querySelector(':scope .form-err'); if (old) old.remove(); }, true);
  // the save's answer is what comes before the person does anything else (a sign-in can take a while): a tap or a key ends it
  ['pointerdown', 'keydown'].forEach(t => document.addEventListener(t, () => { if (submitForm && Date.now() - submitAt > 400) submitForm = null; }, true));
  const formErr = (f, msg) => {
    let p = f.querySelector('.form-err');
    if (!p) { p = document.createElement('p'); p.className = 'form-err'; p.setAttribute('role', 'alert');
      const at = f.querySelector('.sticky-actions') || [...f.querySelectorAll('button')].filter(b => b.type !== 'button').pop(); if (at) at.before(p); else f.appendChild(p);
      if (!f._errWired) { f._errWired = true; f.addEventListener('input', () => { const q = f.querySelector('.form-err'); if (q) q.remove(); }); } }
    p.textContent = msg; try { p.scrollIntoView({ block: 'nearest' }); } catch (e) { /* not on screen */ }
  };
  G.warn = msg => { const f = submitForm; if (f && f.isConnected && Date.now() - submitAt < 20000) { formErr(f, msg); return; } showToast(msg); };
  G.warnAct = (msg, label, fn) => showToast(msg, label, fn);   // something to know, with one action

  // ---------- button feedback (the owner's standard of 4 Dec; its shape decided 7 Dec) ----------
  // · everyday success: a colour change at the tap, visibly different from before; nothing is held ('ok');
  // · a rare action whose result leaves the screen (a file saved or downloaded, the clipboard): words ('words', "Saved ✓");
  // · a failure, everyday or rare: words at the place it happened, with what went wrong under the button ('fail');
  // · a working state only where there is a real wait (sync, Optimize): the button says so and takes no second tap ('busy').
  // A state is kept by the button's key (data-fb, or data-act with its id, or its id) and put back after a redraw.
  const fbState = new Map();
  // data-do tells apart buttons that share an action (Export everything's five: E1, 15 Dec — "Downloaded ✓" went to the first)
  const fbKeyOf = el => !el || !el.dataset ? '' : el.dataset.fb || (el.dataset.act ? el.dataset.act + ':' + (el.dataset.id || el.dataset.val || el.dataset.cid || el.dataset.do || '') : el.id ? '#' + el.id : '');
  const fbFind = key => key ? [...document.querySelectorAll('button, a.btn')].find(b => fbKeyOf(b) === key) || null : null;
  const fbWhy = el => { const n = el.nextElementSibling; return n && n.classList.contains('fb-why') ? n : null; };
  function fbPaint(el, st) {
    if (!el) return;
    if (el._fbOrig == null) el._fbOrig = el.innerHTML;
    el.classList.remove('fb-ok', 'fb-fail', 'fb-busy');
    el.innerHTML = st.text ? h(st.text) : el._fbOrig;
    if (st.kind === 'busy') { el.classList.add('fb-busy'); el.disabled = true; el.setAttribute('aria-busy', 'true'); }
    else { el.disabled = false; el.removeAttribute('aria-busy'); el.classList.add(st.kind === 'fail' ? 'fb-fail' : 'fb-ok'); }
    let why = fbWhy(el);
    if (st.kind === 'fail' && st.why) { if (!why) { why = document.createElement('p'); why.className = 'fb-why'; why.setAttribute('role', 'alert'); el.after(why); } why.textContent = st.why; }
    else if (why) why.remove();
  }
  function fbClear(el) {
    if (!el) return;
    el.classList.remove('fb-ok', 'fb-fail', 'fb-busy'); el.disabled = false; el.removeAttribute('aria-busy');
    if (el._fbOrig != null) { el.innerHTML = el._fbOrig; el._fbOrig = null; }
    const w = fbWhy(el); if (w) w.remove();
  }
  G.fb = function (target, kind, text, opt = {}) {
    const key = typeof target === 'string' ? target : fbKeyOf(target), el = typeof target === 'string' ? fbFind(target) : target;
    const ms = opt.ms || (kind === 'ok' ? 1200 : kind === 'words' ? 1800 : kind === 'fail' ? 8000 : 0);
    const st = { kind, text: text || '', why: opt.why || '' };
    if (key) { const old = fbState.get(key); if (old && old.timer) clearTimeout(old.timer); fbState.set(key, st); }
    fbPaint(el, st);
    if (ms) st.timer = setTimeout(() => { if (key && fbState.get(key) !== st) return; if (key) fbState.delete(key); fbClear(key ? fbFind(key) : el); }, ms);
    return el;
  };
  // A real wait: returns the function that ends it — end('ok'), end('fail', 'Sync failed', { why }), or end() to just stop.
  G.fbBusy = (target, text) => { const key = typeof target === 'string' ? target : fbKeyOf(target); G.fb(target, 'busy', text);
    return (kind, t2, opt) => { if (kind) return G.fb(key || target, kind, t2, opt); if (key) fbState.delete(key); fbClear(key ? fbFind(key) : target); }; };
  G.fbBusyNow = target => { const st = fbState.get(typeof target === 'string' ? target : fbKeyOf(target)); return !!(st && st.kind === 'busy'); };
  G.fbFindable = key => !!fbFind(key);
  G.fbRestore = () => fbState.forEach((st, key) => { const el = fbFind(key); if (el) fbPaint(el, st); });   // after a redraw
  G.fbState = key => fbState.get(key) || null;   // for the tests
  // The button pressed last, for a result that arrives later (a file saved, shared or downloaded).
  let lastBtn = null;
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('button, a.btn'); if (b) lastBtn = { key: fbKeyOf(b), el: b, at: Date.now() }; }, true);
  G.fbLast = () => lastBtn && Date.now() - lastBtn.at < 120000 ? (lastBtn.key || lastBtn.el) : null;
  // A field that saves by itself when changed (a price per cut): its box turns colour for a moment.
  G.fbField = el => { if (!el) return; el.classList.remove('fb-ok'); void el.offsetWidth; el.classList.add('fb-ok'); setTimeout(() => el.classList.remove('fb-ok'), 1200); };

  // ---------- forms that stay on screen after Save (Settings and the like): data-keep ----------
  // Save is grey while nothing has changed; a save that went through turns it colour at the tap, then grey again (nothing
  // left to save) — itself the sign the save went through. Leaving the screen with changes not saved asks first.
  const keepSave = f => [...f.querySelectorAll('button')].filter(b => b.type !== 'button').pop();
  // "Changed" means the form's values differ from when it was opened or last saved (E1, 15 Dec: a switch put back as it was
  // still counted as a change, and the warning stayed). _dirty only says something was touched; formChanged compares.
  G.formSnap = f => JSON.stringify([...f.querySelectorAll('input[name], select[name], textarea[name]')].map(el =>
    [el.name, el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.type === 'file' ? (el.files ? el.files.length : 0) : el.multiple ? [...el.selectedOptions].map(o => o.value) : el.value]));
  G.formChanged = f => !!(f && f._dirty && G.formSnap(f) !== f._snap);
  G.keepFormWire = root => root.querySelectorAll('form[data-keep]').forEach(f => {
    f._dirty = false; f._snap = G.formSnap(f); const b = keepSave(f); if (!b) return;
    if (!b.dataset.fb) b.dataset.fb = 'save:' + (f.id || 'form');
    b.classList.add('clean');
    const mark = e => { if (e && e.isTrusted === false && !e.detail) { /* a script's own event still counts */ } f._dirty = true; const b2 = keepSave(f); if (b2) b2.classList.toggle('clean', !G.formChanged(f)); };
    f.addEventListener('input', mark); f.addEventListener('change', mark);
  });
  G.saved = f => { if (!f) return; f._dirty = false; f._snap = G.formSnap(f); const b = keepSave(f); if (b) { b.classList.add('clean'); G.fb(b, 'ok'); } };
  G.unsavedForm = () => [...document.querySelectorAll('#view form[data-keep]')].find(G.formChanged) || null;
  // Typing not saved yet anywhere on the page: an open sheet's form, or a Settings form (replay Day 21: a reload in the middle
  // of a new job lost what was typed; the web asks before the page is left).
  G.unsavedTyped = () => { const w = document.getElementById('sheetWrap'), f = w && !w.hidden && document.querySelector('#sheet form');
    return !!(f && G.formChanged(f)) || !!G.unsavedForm(); };
  // A tap anywhere but on the toast's own buttons also closes it (the tap still reaches what is under it).
  document.addEventListener('pointerdown', e => { const t = $('#toast'); if (t && !t.hidden && !(e.target.closest && e.target.closest('#toast .toast-btn'))) { t.hidden = true; clearTimeout(toastTimer); } }, true);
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
  // G.sheetGone(fn): fn runs once when the open sheet goes, however it goes (Cancel, the dimmed area, Back, a save, another
  // sheet in its place) — for a caller waiting on an answer (the fresh code), so it never waits for ever.
  let gone = null; const fireGone = () => { const f = gone; gone = null; if (f) try { f(); } catch (e) { /* fine */ } };
  G.sheetGone = fn => { gone = fn; };
  G.openSheet = function (html, onSubmit) {
    fireGone();
    const s = $('#sheet'), gen = ++sheetGen;
    s.innerHTML = html; $('#sheetWrap').hidden = false; s.scrollTop = 0;
    document.body.classList.add('noscroll');
    const form = s.querySelector('form');
    if (form && !form.hasAttribute('data-noask')) { const mark = () => { form._dirty = true; }; form.addEventListener('input', mark); form.addEventListener('change', mark);
      // the values as the sheet opened (also those its own script fills in straight after)
      form._snap = G.formSnap(form); setTimeout(() => { if (!form._dirty) form._snap = G.formSnap(form); }, 0); }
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
  G.closeSheet = function (quiet) {
    // a problem told in the sheet's form just now never vanishes with it: it goes to the bar instead (never silence)
    const fe = quiet === true ? null : $('#sheet .form-err'); if (fe && submitForm && Date.now() - submitAt < 20000) setTimeout(() => showToast(fe.textContent), 0);
    $('#sheetWrap').hidden = true; $('#sheet').innerHTML = ''; document.body.classList.remove('noscroll'); fireGone(); };
  // Closing by the person (Cancel, the dimmed area, Back) with changes typed asks first, in the sheet itself, in place of
  // its buttons: "Discard your changes?" Keep editing / Discard. Closing after a save never asks.
  G.closeSheetAsk = function () {
    const f = $('#sheet form'); if (!f || !G.formChanged(f)) { G.closeSheet(); return true; }
    const bar = f.querySelector('.sticky-actions'); if (!bar) { G.closeSheet(); return true; }
    if (f.querySelector('.discard-ask')) return false;
    const ask = document.createElement('div'); ask.className = 'actions sticky-actions discard-ask';
    ask.innerHTML = '<span class="grow small"><b>Discard your changes?</b></span><button type="button" class="btn alt" data-keep-editing>Keep editing</button><button type="button" class="btn red" data-discard>Discard</button>';
    bar.hidden = true; bar.before(ask);
    ask.querySelector('[data-keep-editing]').onclick = e => { e.stopPropagation(); ask.remove(); bar.hidden = false; };
    ask.querySelector('[data-discard]').onclick = e => { e.stopPropagation(); G.closeSheet(true); };
    try { ask.scrollIntoView({ block: 'nearest' }); } catch (e) { /* fine */ }
    return false;
  };
  G.act('close', () => G.closeSheetAsk());
  document.addEventListener('DOMContentLoaded', () => {
    $('#sheetWrap').addEventListener('click', e => { if (e.target.id === 'sheetWrap') G.closeSheetAsk(); });
  });

  G.confirm = (msg, yes = 'Delete', danger = true) => new Promise(res => {
    G.openSheet(`<h2>${h(msg)}</h2><div class="actions"><button class="btn alt" id="cNo">Cancel</button><button class="btn ${danger ? 'red' : ''}" id="cYes">${h(yes)}</button></div>`);
    $('#cNo').onclick = () => { G.closeSheet(); res(false); };
    $('#cYes').onclick = () => { G.closeSheet(); res(true); };
  });

  G.prompt = (title, label, type = 'text') => new Promise(res => {
    G.openSheet(`<h2>${h(title)}</h2><form data-noask>${G.fld(label, 'v', '', type, 'required autocomplete="off"')}${G.formEnd('OK')}</form>`, fd => { res(fd.get('v')); });
    const x = G.$('#sheet [data-act=close]'); if (x) x.addEventListener('click', () => res(null));
  });

  // Search helper: matches words in any order; phone numbers match ignoring spaces/dashes.
  G.matches = (q, text) => {
    q = String(q || '').toLowerCase().trim(); if (!q) return true;
    const t = String(text || '').toLowerCase(), digits = t.replace(/\D/g, '');
    return q.split(/\s+/).every(w => t.includes(w) || (/^\d{3,}$/.test(w.replace(/\D/g, '')) && digits.includes(w.replace(/\D/g, ''))));
  };
  // Item 49 (7 Dec): custom field values (a gate code) are searched too, the customer's and its properties'.
  const customText = o => Object.values((o && o.custom) || {}).filter(v => typeof v === 'string' || typeof v === 'number').join(' ');
  G.customerSearchText = c => [c.name, c.company, c.phone, c.phone2, c.email, c.billingAddress, (c.tags || []).join(' '), G.propsOf(c.id).map(p => p.address + ' ' + customText(p)).join(' '), customText(c)].join(' ');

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
          <form id="ncMore" autocomplete="off"><details><summary class="more-sum">More details…</summary>
            <div class="grid2">${G.fld('Mobile', 'phone2', '', 'tel', 'placeholder="+1-000-000-0000" data-phone')}${G.fld('Email', 'email', '', 'email')}</div>
            ${G.fld('Price per cut ($, optional)', 'pricePerCut', '', 'number', 'step="0.01" inputmode="decimal"')}
            ${G.customerMoreHtml ? G.customerMoreHtml({ tags: [] }, true) : ''}</details></form>
          <div class="actions"><button type="button" class="btn alt" id="ncX">Cancel</button><button type="button" class="btn" id="ncOk">Add customer</button></div>`;
        pop.querySelector('#ncMore').onsubmit = e => { e.preventDefault(); pop.querySelector('#ncOk').click(); };
        G.wireAddress(pop.querySelector('#ncAddr'));
        pop.querySelector('#ncX').onclick = () => pop.remove();
        pop.querySelector('#ncOk').onclick = () => {
          const name = pop.querySelector('#ncName').value.trim(); if (!name) { G.warn('Enter a name'); return; }
          const addr = pop.querySelector('#ncAddr').value.trim();
          const c = G.add('customers', { name, phone: G.phoneClean(pop.querySelector('#ncPhone').value), billingAddress: addr, tags: [], created: G.today() });
          // the optional details, as the full customer form takes them (nothing filled in: nothing changes)
          const fd = new FormData(pop.querySelector('#ncMore')), ppc = +fd.get('pricePerCut') || 0;
          if (G.customerMoreRead) { G.customerMoreRead(c, fd); if (!c.billingAddress) c.billingAddress = addr; }
          if (addr) { const prop = G.add('properties', { customerId: c.id, address: addr, type: 'Single family', pricePerCut: ppc, created: G.today() }); G.addrCoords(pop.querySelector('#ncAddr'), prop); }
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
  // Item 19 (7 Dec): a date field takes years 2000–2099 only; the browser refuses anything else at the field.
  G.DATE_LIMITS = 'min="2000-01-01" max="2099-12-31"';
  G.fld = (label, name, val, type = 'text', extra = '') =>
    `<label class="fld"><span>${label}</span><input name="${name}" type="${type}" value="${h(val)}" ${type === 'date' && !/\bmin=/.test(extra) ? G.DATE_LIMITS + ' ' : ''}${extra}></label>`;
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
  // What a line carries that the editor does not show (a quote line's "accepted" mark, anything else) goes through a save
  // unchanged (replay Day 1, owner's go of 10 Dec: a no-change save on an approved quote dropped its accepted extras).
  const SHOWN = new Set(['desc', 'qty', 'price', 'taxable', 'optional', 'date', 'where', 'serviceId', 'jobId', 'visitIds']);
  const keepOf = i => { const k = {}; Object.keys(i || {}).forEach(x => { if (!SHOWN.has(x) && i[x] !== undefined) k[x] = i[x]; }); return Object.keys(k).length ? JSON.stringify(k) : ''; };
  function liRow(i, optional) {
    const meta = [i.date ? G.fmtShort(i.date) : '', i.where || ''].filter(Boolean).join(' · '), keep = keepOf(i);
    return `<div class="li-row" data-date="${h(i.date || '')}" data-where="${h(i.where || '')}" data-sid="${h(i.serviceId || '')}" data-job="${h(i.jobId || '')}" data-visits="${h((i.visitIds || []).join(','))}"${keep ? ` data-keep="${h(keep)}"` : ''}>
      <div class="li-d"><input type="text" class="li-desc" placeholder="Service or item" data-k="desc" value="${h(i.desc)}" aria-label="Description">${meta ? `<div class="li-meta">${h(meta)}</div>` : ''}</div>
      <label class="li-q"><small>Qty</small><input type="number" inputmode="decimal" step="any" min="0" data-k="qty" value="${h(i.qty)}"></label>
      <label class="li-p"><small>Price $</small><input type="number" inputmode="decimal" step="0.01" data-k="price" placeholder="0.00" value="${h(i.price)}"></label>
      <div class="li-neg-note small">A credit: this line lowers the total</div>
      <div class="li-checks"><label ${G.taxShown() ? '' : 'hidden'}><input type="checkbox" data-k="taxable" ${i.taxable === false ? '' : 'checked'}> ${h(G.taxName())}</label>
        ${optional ? `<label><input type="checkbox" data-k="optional" ${i.optional ? 'checked' : ''}> Optional</label>` : ''}</div>
      <button type="button" class="li-x" aria-label="Remove line">✕</button></div>`;
  }
  G.wireItems = function (sheet) {
    const box = sheet.querySelector('#liRows'); if (!box) return;
    const upd = () => {
      const nt = sheet.querySelector('[name=noTax]'), rate = nt && nt.checked ? 0 : G._editTaxRate !== undefined ? G._editTaxRate : G.taxNow();   // tax model (7 Dec): the switch's rate; an invoice can be set to no tax
      const t = G.calc(G.readItems(sheet, true), +sheet.querySelector('#liDisc').value || 0, +sheet.querySelector('#liPct').value || 0, G._editDiscMode === undefined ? 'ntFirst' : G._editDiscMode, rate);
      const optTotal = G.readItems(sheet, true).filter(i => i.optional).reduce((a, i) => a + i.qty * i.price, 0);
      const subOn = G.showSubtotal(null, t, t.tax || G.taxShown());   // owner, 7 Dec (point 8)
      sheet.querySelector('#liTotal').innerHTML = `${subOn ? `Subtotal ${money(t.sub)}` : ''}${t.disc ? '<br>Discount −' + money(t.disc) : ''}${t.tax || G.taxShown() ? `<br>${h(G.taxName())} ${money(t.tax)}` : ''}${subOn ? '<br>' : ''}<b>Total ${money(t.total)}</b>${optTotal ? `<br><span class="muted">+ optional items ${money(optTotal)}</span>` : ''}`;
    };
    const add = i => { box.insertAdjacentHTML('beforeend', liRow(i, !!box.dataset.optional)); upd(); };
    // Item 9 (7 Dec): a negative price is allowed (a credit) and shown as one, in red with a note.
    const markNeg = () => box.querySelectorAll('.li-row').forEach(r => r.classList.toggle('li-neg', +r.querySelector('[data-k=price]').value < 0));
    box.addEventListener('input', markNeg); new MutationObserver(markNeg).observe(box, { childList: true }); markNeg();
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
  // Price sense check (E2, owner 15 Dec): a negative price, or $10,000 or more on one line, is asked once — Save again keeps
  // it as it is (a real credit line, a real big job). Never a block. Returns true when the save may go on.
  G.PRICE_BIG = 10000;
  G.priceCheck = (form, items) => {
    const odd = (items || []).map((it, i) => ({ i, it, tot: (+it.qty || 0) * (+it.price || 0) })).filter(x => x.it.price !== '' && ((+x.it.price || 0) < 0 || Math.abs(x.tot) >= G.PRICE_BIG));
    if (!odd.length) return true;
    const sig = JSON.stringify(odd.map(x => [x.i, x.it.price, x.it.qty]));
    if (form._priceOk === sig) return true;
    form._priceOk = sig;
    const say = x => `${x.it.desc || 'Line ' + (x.i + 1)}: ${(+x.it.price || 0) < 0 ? `a negative price (${G.money(x.it.price)}) lowers the total — a discount or a credit may be meant` : `${G.money(x.tot)} on one line`}`;
    G.warn(`Check before saving: ${odd.map(say).join('; ')}. Save again to keep it as it is.`);
    return false;
  };
  // A payment dated after today (replay Day 19, owner 15 Dec): money is recorded on the day it is received, so a later date is
  // asked once — Save again keeps it. Returns true when the save may go on.
  G.futurePayOk = (form, date) => {
    if (!date || date <= G.today() || form._futOk === date) return true;
    form._futOk = date;
    G.warn(`This payment is dated ${G.fmtDate(date)}, later than today. Payments are recorded on the day they are received. Save again to keep this date.`);
    return false;
  };
  G.readItems = (sheet, loose) => [...sheet.querySelectorAll('.li-row')].map(r => {
    let kept = {}; try { kept = r.dataset.keep ? JSON.parse(r.dataset.keep) : {}; } catch (e) { kept = {}; }
    const it = Object.assign(kept, {
      desc: r.querySelector('[data-k=desc]').value.trim(),
      qty: +r.querySelector('[data-k=qty]').value || 0,
      price: (v => v === '' ? '' : +v || 0)(r.querySelector('[data-k=price]').value.trim()),   // item 53 (7 Dec): blank = no price set; 0 = $0
      taxable: r.querySelector('[data-k=taxable]').checked
    });
    const o = r.querySelector('[data-k=optional]'); if (o && o.checked) it.optional = true; else delete it.accepted;   // accepted only on an optional line
    if (r.dataset.date) it.date = r.dataset.date;
    if (r.dataset.sid) it.serviceId = r.dataset.sid;
    if (r.dataset.job) it.jobId = r.dataset.job;
    if (r.dataset.where) it.where = r.dataset.where;
    if (r.dataset.visits) it.visitIds = r.dataset.visits.split(',').filter(Boolean);   // the visits this line bills (7 Dec: a visit is linked by its line)
    return it;
  }).filter(i => loose || i.desc || i.price);

  // ---------- badges, rows ----------
  G.badge = s => `<span class="badge b-${h(s)}">${h(String(s).replace('_', ' '))}</span>`;
  G.invBadge = inv => `<span class="badge lbl t-${G.invTone(inv)}">${h(G.invLabel(inv))}</span>`;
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
  // Every file save says how it went, on the button that asked for it (the button feedback standard, owner 7 Dec): words
  // for a success that leaves the screen ("Shared ✓", "Downloaded ✓"), what went wrong for a failure — never silence. The
  // result: true when shared, false when cancelled or failed, 'download' in a browser (item 39). On the phone an Excel file
  // opens in the preview first (opt.sheets), and a backup or a QuickBooks file offers Save and Share (opt.choose).
  G.saveFile = async function (name, data, mime, isBase64, opt = {}) {
    // PDFs open in the app first; Share / Save on the viewer come back here with opt.direct.
    if (mime === 'application/pdf' && isBase64 && !opt.direct && G.pdfView) return G.pdfView(name, data);
    const P = G.native(), btn = opt.btn || G.fbLast();
    if (P && P.Filesystem && !opt.direct) {
      if (opt.sheets && G.xlView) return G.xlView(name, data, opt.sheets, opt.meta);
      if (opt.choose && G.fileChoice) return G.fileChoice(name, data, mime, isBase64, opt);
    }
    if (P && P.Filesystem && P.Share) {
      try {
        const r = await P.Filesystem.writeFile(isBase64 ? { path: name, data, directory: 'CACHE' } : { path: name, data, directory: 'CACHE', encoding: 'utf8' });
        await P.Share.share({ title: name, url: r.uri, dialogTitle: name });
        if (btn) G.fb(btn, 'words', 'Shared ✓');
        return true;
      } catch (e) {
        if (/cancel/i.test(e.message || '')) return false;
        const why = String((e && e.message) || e);
        if (btn && (typeof btn !== 'string' || G.fbFindable(btn))) G.fb(btn, 'fail', 'Could not share', { why }); else G.warn('Could not share the file: ' + why);
        return false;
      }
    }
    try {
      const blob = isBase64 ? await (await fetch(`data:${mime};base64,${data}`)).blob() : new Blob([data], { type: mime });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) {
      const why = String((e && e.message) || e);
      if (btn && (typeof btn !== 'string' || G.fbFindable(btn))) G.fb(btn, 'fail', 'Could not download', { why }); else G.warn('Could not download the file: ' + why);
      return false;
    }
    if (btn) G.fb(btn, 'words', 'Downloaded ✓');
    return 'download';
  };
  // Save a copy in Documents/GarudaCRM on the phone (where PDF Save already puts files). { ok } or { ok: false, why }.
  G.saveToPhone = async function (name, data, isBase64) {
    const P = G.native(); if (!P || !P.Filesystem) return { ok: false, why: 'only in the app on a phone' };
    try { await P.Filesystem.writeFile(Object.assign({ path: 'GarudaCRM/' + name, data, directory: 'DOCUMENTS', recursive: true }, isBase64 ? {} : { encoding: 'utf8' })); return { ok: true }; }
    catch (e) { return { ok: false, why: String((e && e.message) || e) }; }
  };
  // Open a file in another app — Android's "Open with": straight to the app set for it, or asked once ("Always"). It needs
  // the file opener added to the phone app (owner, 7 Dec: "Open in Excel"), so it works from the APK that carries it.
  G.openWith = async function (name, data, mime, isBase64) {
    const P = G.native();
    if (!P || !P.FileOpener) return { ok: false, why: 'This needs the next update of the app. Use Share or Save for now.' };
    try {
      const r = await P.Filesystem.writeFile(isBase64 ? { path: name, data, directory: 'CACHE' } : { path: name, data, directory: 'CACHE', encoding: 'utf8' });
      await P.FileOpener.open({ filePath: r.uri, contentType: mime, openWithDefault: true });
      return { ok: true };
    } catch (e) {
      const m = String((e && e.message) || e);
      return { ok: false, why: /activity not found|no app/i.test(m) ? 'No app on this phone opens this kind of file.' : m };
    }
  };
  // A backup or a QuickBooks file on the phone (owner, 7 Dec): Save and Share, no preview. A backup with no password is
  // not saved where other apps can read it (as the daily backups): Share only, saying why.
  G.fileChoice = function (name, data, mime, isBase64, opt = {}) {
    G.openSheet(`<h2>${h(name)}</h2>
      ${opt.noSave ? '<p class="small muted">Not encrypted, so it is not saved where other apps on this phone can read it. Share it to a safe place.</p>' : '<p class="small muted">Save puts it in Documents/GarudaCRM on this phone; Share sends it to another app.</p>'}
      <div class="actions">${opt.noSave ? '' : '<button class="btn alt" id="fcSave" data-fb="fcSave">Save</button>'}<button class="btn" id="fcShare" data-fb="fcShare">Share</button></div>
      <button class="btn alt block" data-act="close">Close</button>`);
    const sv = G.$('#fcSave'), sh = G.$('#fcShare');
    if (sv) sv.onclick = async () => { const r = await G.saveToPhone(name, data, isBase64); if (r.ok) G.fb('fcSave', 'words', 'Saved ✓'); else G.fb('fcSave', 'fail', 'Could not save', { why: r.why }); };
    sh.onclick = () => G.saveFile(name, data, mime, isBase64, { direct: true, btn: 'fcShare' });
    return 'choice';
  };

  // Shared PDFs / CSVs / backups are written to the cache only to hand them to the share sheet; clear them on start.
  G.cleanShareCache = async function () {
    const P = G.native(); if (!P || !P.Filesystem) return;
    try {
      const ls = await P.Filesystem.readdir({ path: '', directory: 'CACHE' });
      for (const n of ls.files.map(f => typeof f === 'string' ? f : f.name).filter(n => /\.(pdf|csv|json|xlsx)$/i.test(n))) await P.Filesystem.deleteFile({ path: n, directory: 'CACHE' });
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
    // Holding a row to move it never selects its words (no Copy / Select all / Web search menu) nor drags a copy of
    // them over the other rows (Sunday pack, group 3). The words are made unselectable in the stylesheet (.drag-list).
    list.classList.add('drag-list');
    const inRow = e => { const t = e.target && (e.target.nodeType === 1 ? e.target : e.target.parentElement); return !!(t && t.closest('.row[data-drag-id]') && !t.closest('input,textarea,select')); };
    list.addEventListener('contextmenu', e => { if (inRow(e)) e.preventDefault(); });
    list.addEventListener('dragstart', e => { if (inRow(e)) e.preventDefault(); });
    list.addEventListener('selectstart', e => { if (inRow(e)) e.preventDefault(); });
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

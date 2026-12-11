/* Garuda CRM — lead screens (the owner's approved plan, server/DESIGN.md "Leads"; stage 3, 2 Dec 2026): the Leads list, a
   lead's page, a new lead, Make quote (a prospect), Lost, Won (customer, property with the pictures, a note with the history,
   then the job form), back again, same person?, the owner's Delete (Remove for good), and the Leads settings (sources, lost
   reasons, fact labels, pictures, reply time). The data rules live in js/leads.js. A source is a label: nothing here branches
   on it. No prices are built in anywhere. Crew never reach these screens (the router shuts them; the server sends crew no
   lead). */
(function (G) {
  'use strict';
  const { h } = G, V = G.views;
  const S = () => G.db().settings;
  const LOST_DEFAULT = ['Spam', 'Duplicate', 'Wrong area', 'Price', 'No reply', 'Chose another company', 'Not a fit', 'Other'];
  G.leadLostReasons = () => (Array.isArray(S().leadLostReasons) && S().leadLostReasons.length ? S().leadLostReasons : LOST_DEFAULT);
  G.leadFactLabels = () => (Array.isArray(S().leadFactLabels) ? S().leadFactLabels : []);
  // The source labels to offer: the owner's list, then labels already on leads (most used first). Free text adds more.
  G.leadSourceList = () => { const n = {}; G.all('leads').forEach(l => { const s = String(l.source || '').trim(); if (s) n[s] = (n[s] || 0) + 1; });
    const own = (Array.isArray(S().leadSources) ? S().leadSources : []).filter(Boolean);
    return own.concat(Object.keys(n).filter(s => !own.includes(s)).sort((a, b) => n[b] - n[a] || a.localeCompare(b))); };
  const ago = ms => { const m = Math.max(0, Math.round((Date.now() - ms) / 60000)); return m < 60 ? m + ' min' : m < 1440 ? Math.round(m / 60) + ' h' : Math.round(m / 1440) + ' d'; };
  const when = ms => ms ? new Date(ms).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  const nameOf = l => (l.name || '').trim() || l.phone || l.email || 'No name';
  const STATUS = { new: 'New', talking: 'Talking', quoted: 'Quoted', won: 'Won', lost: 'Lost' };
  const stBadge = l => `<span class="badge b-lead-${h(l.status)}">${h(STATUS[l.status] || l.status)}</span>`;
  // Waiting on a person: new, back again, or something from them nobody has opened yet.
  G.leadNeedsReply = l => !l.mergedInto && (l.status === 'new' || G.leadBackAgain(l) || (G.leadUnseen(l) && !['won', 'lost'].includes(l.status)));

  // ---------- Today ----------
  // A card at the top when a lead needs a person; nothing when none does.
  G.leadsTodayCard = () => {
    if (G.crewMode && G.crewMode()) return '';
    const open = G.leadsOpen(), reply = open.filter(G.leadNeedsReply), over = open.filter(l => G.leadOverdue(l)), quoted = open.filter(l => l.status === 'quoted');
    if (!reply.length && !quoted.length) return '';
    const oldest = over.length ? Math.min(...over.map(l => +l.created || +l.createdAt || Date.now())) : 0;
    const parts = [reply.length ? `${reply.length} new` : '', over.length ? `${over.length} waiting ${ago(oldest)}` : '', quoted.length ? `${quoted.length} quoted, no answer` : ''].filter(Boolean);
    return `<a class="card lead-card ${over.length ? 'warn' : ''}" href="#/leads" data-set-filter="lead:reply"><div class="head-row"><h3 class="grow">📥 Leads</h3><span class="muted">›</span></div>
      <div class="small">${h(parts.join(' · '))}</div></a>`;
  };

  // ---------- the list ----------
  V.leads = {
    title: 'Leads', tab: 'more',
    render() {
      const f = G.state.filter.lead || 'reply', src = G.state.filter.leadSrc || '';
      const open = G.leadsOpen().filter(l => !src || l.source === src);
      const pick = { reply: G.leadNeedsReply, new: l => l.status === 'new', talking: l => l.status === 'talking', quoted: l => l.status === 'quoted', won: l => l.status === 'won', lost: l => l.status === 'lost', all: () => true };
      const cnt = k => open.filter(pick[k]).length;
      const list = open.filter(pick[f] || pick.all).sort((a, b) => (G.leadOverdue(b) - G.leadOverdue(a)) || (+b.statusAt || 0) - (+a.statusAt || 0));
      const srcs = [...new Set(G.leadsOpen().map(l => l.source).filter(Boolean))].sort();
      const row = l => { const ph = G.leadPhotos(l.id).length, ask = String(l.asked || '').slice(0, 70);
        return `<a class="row lead-row" href="#/lead/${h(l.id)}"><div class="main"><b>${h(nameOf(l))}</b>
          <small>${h([l.source, ask].filter(Boolean).join(' · '))}</small>${l.status === 'lost' ? `<small class="red-t">Lost: ${h(l.lostReason || 'no reason given')}</small>` : ''}
          <small class="muted">${ago(+l.statusAt || +l.created || Date.now())} ago${G.leadBackAgain(l) ? ' · <b class="gold-t">back again</b>' : ''}${ph ? ' · 📷 ' + ph : ''}${G.leadOverdue(l) ? ' · <b class="red-t">waiting ' + ago(+l.created || Date.now()) + '</b>' : ''}</small></div>
          <div class="right">${stBadge(l)}</div></a>`; };
      return `<button class="btn block" data-act="newLead">＋ New lead</button>
        ${G.chips('lead', [['reply', `Needs reply (${cnt('reply')})`], ['new', `New (${cnt('new')})`], ['talking', `Talking (${cnt('talking')})`], ['quoted', `Quoted (${cnt('quoted')})`], ['won', `Won (${cnt('won')})`], ['lost', `Lost (${cnt('lost')})`], ['all', `All (${cnt('all')})`]], f)}
        ${srcs.length > 1 ? G.chips('leadSrc', [['', 'Every source']].concat(srcs.map(s => [s, s])), src) : ''}
        ${list.length ? `<div class="list">${list.map(row).join('')}</div>` : G.empty(f === 'reply' ? 'No lead is waiting for a reply ✓' : 'No leads here')}`;
    }
  };

  // ---------- a lead ----------
  const sameCands = l => { const me = new Set(G.leadFamily(l.id)), ak = G.addrKey ? G.addrKey(l.address || '') : '', nm = String(l.name || '').trim().toLowerCase(), ks = [G.phone10(l.phone), G.phone10(l.phone2)].filter(Boolean);
    return G.leadsOpen().filter(x => !me.has(x.id) && !G.leadFamily(x.id).includes(l.id)).map(x => {
      const why = [G.phone10(x.phone), G.phone10(x.phone2)].some(k => k && ks.includes(k)) ? 'same phone' : nm && String(x.name || '').trim().toLowerCase() === nm ? 'same name' : ak && G.addrKey && G.addrKey(x.address || '') === ak ? 'same address' : '';
      return why ? { x, why } : null; }).filter(Boolean); };
  V.lead = {
    title: 'Lead', tab: 'more',
    render(id) {
      let l = G.get('leads', id); if (!l) return G.notFound ? G.notFound() : G.empty('Not found');
      if (l.mergedInto) { const r = G.leadRoot(l); if (r && r.id !== l.id) { setTimeout(() => G.go('#/lead/' + r.id), 0); return ''; } }
      G.setTitle(nameOf(l));
      const evs = G.leadEventsOf(l.id), photos = G.leadPhotos(l.id), convo = G.leadConvo(l.id), c = G.get('customers', l.customerId), q = G.get('quotes', l.quoteId), job = G.get('jobs', l.jobId);
      const done = new Set(l.detailsDone || []), offers = evs.filter(e => e.details && !done.has(e.id));
      const back = G.leadBackAgain(l), cands = sameCands(l), closed = ['won', 'lost'].includes(l.status);
      const ph = l.phone || l.phone2;
      return `<div class="lead-page">${back ? `<div class="card warn-card"><b>Back again</b><div class="small">${h(nameOf(l))} got in touch after this lead was ${h(STATUS[l.status].toLowerCase())}.</div>
          <div class="actions"><button class="btn" data-act="leadReopen" data-id="${h(l.id)}">Reopen the lead</button></div></div>` : ''}
        <div class="card"><div class="head-row"><div class="grow"><h2 style="margin:0">${h(nameOf(l))}</h2>
          <div class="small muted">${h(l.source || 'No source')} · ${h(when(+l.created || +l.createdAt))}</div></div>${stBadge(l)}</div>
          ${c ? `<div class="small mt">${c.prospect ? 'Prospect' : 'Customer'}: <a href="#/customer/${h(c.id)}">${h(c.name)}</a></div>` : ''}
          <div class="actions">${ph ? `<a class="btn alt" href="${G.tel(ph)}">📞 Call</a><a class="btn alt" href="${G.sms(ph)}">💬 Text</a>` : ''}${l.email ? `<a class="btn alt" href="mailto:${h(l.email)}">✉ Email</a>` : ''}
            <button class="btn alt" data-act="leadEdit" data-id="${h(l.id)}">Edit</button></div>
          ${[l.phone, l.phone2, l.email].filter(Boolean).length ? `<div class="small">${h([l.phone, l.phone2, l.email].filter(Boolean).join(' · '))}</div>` : ''}
          ${l.address ? `<div class="small mt">📍 ${h(l.address)} <a href="${G.mapUrl(l.address)}" target="_blank" rel="noopener">Navigate</a></div>` : ''}</div>
        ${offers.map(e => `<div class="card note"><b>New details from ${h(e.via || 'an enquiry')} · ${h(when(e.at))}</b>
          <div class="small">${h(Object.entries(e.details).filter(([k]) => !['lat', 'lng', 'latApprox'].includes(k)).map(([k, v]) => k + ': ' + (Array.isArray(v) ? v.map(x => x.k + ' ' + x.v).join(', ') : typeof v === 'object' ? Object.values(v).join(', ') : v)).join(' · '))}</div>
          <div class="actions"><button class="btn sm" data-act="leadDetails" data-id="${h(l.id)}" data-ev="${h(e.id)}" data-val="use">Use them</button><button class="btn alt sm" data-act="leadDetails" data-id="${h(l.id)}" data-ev="${h(e.id)}" data-val="keep">Keep what is here</button></div></div>`).join('')}
        ${cands.map(({ x, why }) => `<div class="card note"><b>Same person?</b><div class="small">${h(nameOf(x))} (${h(why)}) · ${h(x.source || '')} · ${h(STATUS[x.status] || x.status)}</div>
          <div class="actions"><button class="btn alt sm" data-act="leadMerge" data-id="${h(l.id)}" data-from="${h(x.id)}">Yes — the same person: merge into this lead</button></div></div>`).join('')}
        <div class="section-h"><h2>Asked</h2></div><div class="card">${l.asked ? h(l.asked).replace(/\n/g, '<br>') : '<span class="muted">Nothing written yet</span>'}</div>
        ${photos.length || G.leadPhotosOn() ? `<div class="section-h"><h2>Pictures${photos.length ? ' · ' + photos.length : ''}</h2>${G.leadPhotosOn() ? `<button class="btn alt sm" data-act="leadPhoto" data-id="${h(l.id)}">＋ Add</button>` : ''}</div>
          ${photos.length ? `<div class="photo-strip">${photos.map(p => `<img data-photo="${h(p.id)}" data-act="leadViewPhoto" data-id="${h(p.id)}" alt="">`).join('')}</div>` : '<p class="small muted">No pictures</p>'}` : ''}
        <div class="section-h"><h2>Facts</h2><button class="btn alt sm" data-act="leadFact" data-id="${h(l.id)}">＋ Add</button></div>
        ${(l.facts || []).length ? `<div class="list">${l.facts.map((x, i) => `<div class="row"><div class="main"><b>${h(x.k)}</b><small>${h(x.v)}</small></div><div class="right"><button class="btn alt sm" data-act="leadFactDel" data-id="${h(l.id)}" data-val="${i}" aria-label="Remove">✕</button></div></div>`).join('')}</div>` : '<p class="small muted">None yet</p>'}
        ${l.extra && Object.keys(l.extra).length ? `<details class="card"><summary class="small">More</summary><div class="small">${Object.entries(l.extra).map(([k, v]) => h(k) + ': ' + h(v)).join('<br>')}</div></details>` : ''}
        <div class="section-h"><h2>Conversation</h2></div>
        <div class="convo">${convo.length ? convo.map(m => `<div class="msg ${m.who === 'us' ? 'us' : 'them'}"><div>${h(m.text).replace(/\n/g, '<br>')}</div><small>${h([m.kind === 'call' ? 'call' : m.kind === 'note' ? 'note' : '', m.via, when(m.at)].filter(Boolean).join(' · '))}</small></div>`).join('') : '<p class="small muted">Nothing yet</p>'}</div>
        <div class="actions"><button class="btn alt sm" data-act="leadSay" data-id="${h(l.id)}" data-val="us">Our reply</button><button class="btn alt sm" data-act="leadSay" data-id="${h(l.id)}" data-val="them">From them</button>
          <button class="btn alt sm" data-act="leadSay" data-id="${h(l.id)}" data-val="call">📞 A call</button><button class="btn alt sm" data-act="leadSay" data-id="${h(l.id)}" data-val="note">📝 Note</button></div>
        <div class="section-h"><h2>Quote</h2></div>
        <div class="card">${q ? `<div class="head-row"><div class="grow"><a href="#/quote/${h(q.id)}"><b>Quote ${h(G.docNo(q))}</b></a><div class="small muted">${h(G.quoteStatus(q))}${l.quoteSentAt ? ' · sent ' + h(G.fmtDateY(l.quoteSentAt)) : ''}</div></div><b>${G.money(G.calcDoc(q).total)}</b></div>`
          : l.quotedPrice != null ? `<div class="small">Quoted ${G.money(l.quotedPrice)}${l.quoteSentAt ? ' · sent ' + h(G.fmtDateY(l.quoteSentAt)) : ''}</div>` : '<p class="small muted">No quote yet</p>'}
          ${!q && !closed ? `<div class="actions"><button class="btn" data-act="leadQuote" data-id="${h(l.id)}">📄 Make quote</button></div>` : ''}</div>
        ${l.status === 'won' ? `<div class="card">${stBadge(l)}${l.wonAt ? ' · ' + h(when(l.wonAt)) : ''}<div class="actions">${c ? `<a class="btn alt" href="#/customer/${h(c.id)}">Open the customer</a>` : ''}
            ${job ? `<a class="btn alt" href="#/job/${h(job.id)}">Open the job</a>` : `<button class="btn" data-act="leadJob" data-id="${h(l.id)}">🔧 Set up the job</button>`}</div></div>` : ''}
        ${l.status === 'lost' ? `<div class="card"><b class="red-t">Lost</b> · ${h(l.lostReason || 'no reason given')}${l.quotedPrice != null ? ' · quoted ' + G.money(l.quotedPrice) : ''}${l.lostNote ? `<div class="small">${h(l.lostNote)}</div>` : ''}${back ? '' : `<div class="actions"><button class="btn alt" data-act="leadReopen" data-id="${h(l.id)}">Reopen the lead</button></div>`}</div>` : ''}
        ${!closed ? `<div class="actions">${l.status === 'new' ? `<button class="btn alt" data-act="leadTalking" data-id="${h(l.id)}">Mark talking</button>` : ''}
          <button class="btn gold" data-act="leadWon" data-id="${h(l.id)}">✓ Won</button><button class="btn alt" data-act="leadLost" data-id="${h(l.id)}">Lost</button></div>` : ''}
        ${(l.rounds || []).length ? `<details class="card"><summary class="small">Earlier enquiries · ${l.rounds.length}</summary>${l.rounds.map(r => `<div class="small mt">${h(G.fmtDateY(new Date(r.opened || r.closed || Date.now()).toISOString().slice(0, 10)))} · ${h(STATUS[r.outcome] || r.outcome)}${r.quotedPrice != null ? ' · quoted ' + G.money(r.quotedPrice) : ''}${r.reason ? ' · ' + h(r.reason) : ''}${r.asked ? `<br><span class="muted">${h(r.asked)}</span>` : ''}</div>`).join('')}</details>` : ''}
        ${G.can('forGood') ? `<div class="lead-foot"><button class="btn red sm" data-act="leadDelete" data-id="${h(l.id)}">Delete</button></div>` : ''}</div>`;
    },
    after(root, id) {
      G.fillPhotos(root);
      const l = G.get('leads', id); if (l && G.leadUnseen(l)) { l.seenAt = Date.now(); G.save(); }   // opened: nothing new for whoever looks next
    }
  };

  // ---------- new lead, edit ----------
  const sourceField = cur => { const list = G.leadSourceList(), has = cur && list.includes(cur);
    return `<label class="fld"><span>Source *</span><select name="srcPick" id="srcPick">${list.map(s => `<option ${s === cur ? 'selected' : ''}>${h(s)}</option>`).join('')}<option value="__other" ${!has ? 'selected' : ''}>Type a new source…</option></select></label>
      <div id="srcOther" ${has ? 'hidden' : ''}>${G.fld('Source (your own label)', 'srcText', has ? '' : cur || '', 'text', 'maxlength="60" autocomplete="off" placeholder="Where they found you"')}
      <label class="checkline"><input type="checkbox" name="srcKeep" checked> Add it to the list of sources</label></div>`; };
  const wireSource = s => { const p = s.querySelector('#srcPick'), o = s.querySelector('#srcOther'); if (p && o) p.onchange = () => { o.hidden = p.value !== '__other'; }; };
  const readSource = fd => { if (fd.get('srcPick') !== '__other') return String(fd.get('srcPick') || '').trim();
    const t = String(fd.get('srcText') || '').trim();
    if (t && fd.get('srcKeep')) { const l = Array.isArray(S().leadSources) ? S().leadSources : (S().leadSources = []); if (!l.includes(t)) l.push(t); }
    return t; };
  G.leadForm = function (l) {
    const isNew = !l; l = l || {}; const shots = [];
    const s = G.openSheet(`<h2>${isNew ? 'New lead' : 'Edit lead'}</h2><form>
      ${G.fld('Name', 'name', l.name || '', 'text', 'maxlength="100" autocomplete="off"')}
      <div class="grid2">${G.fld('Phone', 'phone', l.phone || '', 'tel', 'maxlength="40" autocomplete="off"')}${G.fld('Second phone', 'phone2', l.phone2 || '', 'tel', 'maxlength="40" autocomplete="off"')}</div>
      ${G.fld('Email', 'email', l.email || '', 'email', 'maxlength="200" autocomplete="off"')}
      ${G.fld('Address', 'address', l.address || '', 'text', 'maxlength="300" autocomplete="off" id="leadAddr"')}
      ${sourceField(l.source || (isNew ? '' : l.source))}
      ${isNew ? G.area('What they asked for (their words)', 'asked', '', 'rows="3" maxlength="4000"') : G.area('What they asked for', 'asked', l.asked || '', 'rows="3" maxlength="4000"')}
      ${isNew && G.leadPhotosOn() ? `<div class="fld"><span>Pictures</span><div class="actions"><button type="button" class="btn alt sm" id="leadShot">📷 Add a picture</button><span class="small muted" id="leadShots"></span></div></div>` : ''}
      ${G.formEnd(isNew ? 'Save lead' : 'Save')}</form>`, (fd, form) => {
      const f = { name: fd.get('name').trim(), phone: G.phoneClean(fd.get('phone')), phone2: G.phoneClean(fd.get('phone2')), email: fd.get('email').trim(), address: fd.get('address').trim(), source: readSource(fd), asked: String(fd.get('asked') || '').trim() };
      if (!f.source) { G.warn('Choose or type where the lead came from'); return false; }
      if (!(f.name || f.phone || f.phone2 || f.email || f.asked)) { G.warn('Add a name, a phone, an email or what they asked for'); return false; }
      if (isNew) {
        const r = G.leadAdd(Object.assign(f, { photos: shots.map(id => ({ id })) }));
        if (!r.added && f.address && G.addrCoords) G.addrCoords(form.querySelector('#leadAddr'), r.lead);
        G.save(); G.toast(r.added ? `The same phone as ${nameOf(r.lead)}’s lead: added there` : 'Lead saved'); G.go('#/lead/' + r.lead.id);
      } else {
        const was = l.address;
        ['name', 'phone', 'phone2', 'email', 'address', 'source', 'asked'].forEach(k => { if (f[k]) l[k] = f[k]; else delete l[k]; });
        if (l.address && l.address !== was && G.addrCoords) G.addrCoords(form.querySelector('#leadAddr'), l);
        G.save(); G.render();
      }
    });
    wireSource(s); if (G.wireAddress) { const a = s.querySelector('#leadAddr'); if (a) G.wireAddress(a); }
    const b = s.querySelector('#leadShot'); if (b) b.onclick = async () => { const id = await G.takePhoto(); if (id) { shots.push(id); s.querySelector('#leadShots').textContent = shots.length + ' added'; } };
  };
  G.act('newLead', () => { if (G.crewMode && G.crewMode()) return; G.leadForm(); });
  G.act('leadEdit', d => G.leadForm(G.get('leads', d.id)));

  // ---------- on the lead page ----------
  const L = d => G.get('leads', d.id);
  G.act('leadTalking', d => { G.leadSetStatus(d.id, 'talking'); G.save(); G.render(); });
  G.act('leadReopen', d => { G.leadReopen(d.id); G.save(); G.toast('Reopened: a new enquiry'); G.render(); });
  G.act('leadSay', d => {
    const kind = d.val === 'call' ? 'call' : d.val === 'note' ? 'note' : 'message', who = d.val === 'them' ? 'them' : 'us';
    const title = { us: 'Our reply', them: 'Their message', call: 'A call', note: 'A note' }[d.val] || 'Add';
    G.openSheet(`<h2>${title}</h2><form>${kind === 'call' ? G.sel('Who called', 'who', 'us', [['us', 'We called them'], ['them', 'They called us']]) : ''}
      ${G.area(kind === 'call' ? 'What was said' : 'Text', 'text', '', 'required rows="4" maxlength="4000"')}${G.formEnd('Add')}</form>`, fd => {
      const text = String(fd.get('text') || '').trim(); if (!text) return false;
      const l = L(d); G.leadEvent(d.id, kind, { who: kind === 'call' ? fd.get('who') : who, text });
      if (who === 'us' && l.status === 'new' && kind !== 'note') G.leadSetStatus(d.id, 'talking');   // the first reply: talking
      G.save(); G.render(); });
  });
  G.act('leadFact', d => {
    const labels = G.leadFactLabels();
    G.openSheet(`<h2>Add a fact</h2><form><label class="fld"><span>What (a label)</span><input name="k" list="factLabels" required maxlength="60" autocomplete="off"></label>
      <datalist id="factLabels">${labels.map(x => `<option value="${h(x)}">`).join('')}</datalist>
      ${G.fld('Value', 'v', '', 'text', 'required maxlength="300" autocomplete="off"')}
      <label class="checkline"><input type="checkbox" name="keep" checked> Offer this label next time</label>${G.formEnd('Add')}</form>`, fd => {
      const k = String(fd.get('k') || '').trim(), v = String(fd.get('v') || '').trim(); if (!k || !v) return false;
      const l = L(d); (l.facts || (l.facts = [])).push({ k, v });
      if (fd.get('keep') && !labels.includes(k)) { const a = Array.isArray(S().leadFactLabels) ? S().leadFactLabels : (S().leadFactLabels = []); a.push(k); }
      G.save(); G.render(); });
  });
  G.act('leadFactDel', d => { const l = L(d); if (!l || !l.facts) return; l.facts.splice(+d.val, 1); if (!l.facts.length) delete l.facts; G.save(); G.render(); });
  G.act('leadDetails', d => { const l = L(d), e = G.get('leadEvents', d.ev); if (!l || !e) return;
    if (d.val === 'use') Object.entries(e.details || {}).forEach(([k, v]) => {
      if (k === 'facts') { const have = l.facts || (l.facts = []); v.forEach(x => { const i = have.findIndex(y => y.k === x.k); if (i >= 0) have[i] = x; else have.push(x); }); }
      else if (k === 'extra') l.extra = Object.assign({}, l.extra || {}, v);
      else l[k] = v; });
    (l.detailsDone || (l.detailsDone = [])).push(e.id); G.save(); G.render(); });
  G.act('leadMerge', async d => { const from = G.get('leads', d.from); if (!from) return;
    if (!(await G.confirm(`Merge ${nameOf(from)}’s lead into this one? Its history shows here; it no longer shows on its own.`, 'Merge', false))) return;
    G.leadMerge(d.from, d.id); G.save(); G.toast('Merged'); G.render(); });
  G.act('leadPhoto', async d => { const id = await G.takePhoto(); if (!id) return; if (!G.leadAddPhotos(d.id, [{ id }])) { G.warn('This business does not collect pictures on leads (Settings → Leads).'); return; } G.save(); G.render(); });
  G.act('leadViewPhoto', async d => { const u = await G.photoURL(d.id); if (!u) { G.warn('This picture is on the server and shows when there is signal.'); return; }
    G.openSheet(`<img src="${u}" style="width:100%;border-radius:10px" alt=""><div class="actions"><button class="btn alt" data-act="close">Close</button></div>`); });

  // Make quote: the lead's person becomes a prospect (the app's "quoted, not a customer yet"), then the quote form, prefilled:
  // their address, a line with what they asked and no price. Saving the quote links it to the lead.
  // the customer's property at the lead's address, if there is one (the one Won uses, not a new one)
  const sameAddress = (c, l) => { if (!c || !l.address) return null; const ak = G.addrKey ? G.addrKey(l.address) : l.address.toLowerCase();
    return G.propsOf(c.id).find(x => (G.addrKey ? G.addrKey(x.address || '') : String(x.address || '').toLowerCase()) === ak) || null; };
  const ensureCustomer = (l, prospect) => {
    let c = G.get('customers', l.customerId);
    if (!c) { c = G.add('customers', Object.assign({ name: nameOf(l), phone: l.phone || '', phone2: l.phone2 || '', email: l.email || '', tags: [], created: G.today() }, prospect ? { prospect: true } : {})); l.customerId = c.id; }
    let p = G.get('properties', l.propertyId);
    if (!p && l.address) { p = sameAddress(c, l)
        || G.add('properties', Object.assign({ customerId: c.id, address: l.address, notes: '', created: G.today() }, l.lat ? { lat: l.lat, lng: l.lng } : {}, l.latApprox ? { latApprox: true } : {}));
    }
    if (p) l.propertyId = p.id;
    return { c, p }; };
  G.act('leadQuote', d => { const l = L(d); if (!l) return;
    const { c, p } = ensureCustomer(l, true); G.save();
    G.quoteForm(null, { customerId: c.id, propertyId: p ? p.id : '', title: String(l.asked || '').split('\n')[0].slice(0, 60), items: [{ desc: String(l.asked || '').slice(0, 300) || 'Work asked for', qty: 1, price: 0, taxable: true }], leadId: l.id }); });
  // The quote's own moves reach its lead (called from the quote screens).
  G.leadQuoteSaved = q => { const l = G.get('leads', q.leadId); if (!l || l.quoteId === q.id) return; l.quoteId = q.id; if (l.status === 'new') G.leadSetStatus(l.id, 'talking'); };
  G.leadQuoteSent = q => { const l = G.get('leads', q.leadId); if (!l || ['won', 'lost'].includes(l.status)) return;
    l.quoteId = q.id; G.leadSetStatus(l.id, 'quoted', { quoteSentAt: q.sentAt || G.today(), quotedPrice: G.calcDoc(q).total }); };
  // Item 11 (owner, 7 Dec): an approved quote offers "Mark the lead won?" the way a declined one offers "Mark the lead lost?";
  // nothing changes by itself.
  G.leadQuoteApproved = q => { const l = G.get('leads', q.leadId); if (!l || ['won', 'lost'].includes(l.status)) return;
    setTimeout(() => G.warnAct(`${nameOf(l)} approved the quote. Mark the lead won?`, 'Mark won', () => G.actions.leadWon({ id: l.id })), 400); };
  G.leadQuoteDeclined = q => { const l = G.get('leads', q.leadId); if (!l || ['won', 'lost'].includes(l.status)) return;
    if (l.quotedPrice == null) l.quotedPrice = G.calcDoc(q).total;
    setTimeout(() => G.warnAct(`${nameOf(l)} declined the quote. Mark the lead lost?`, 'Mark lost', () => G.actions.leadLost({ id: l.id })), 400); };

  // Lost: a reason from the owner's list or free text; the price quoted stays on the lead.
  G.act('leadLost', d => { const l = L(d); if (!l) return; const rs = G.leadLostReasons();
    G.openSheet(`<h2>Lost — ${h(nameOf(l))}</h2><form>${G.sel('Why', 'reason', rs[0], rs.map(x => [x, x]).concat([['__other', 'Something else…']]))}
      ${G.fld('Something else (your words)', 'other', '', 'text', 'maxlength="60" autocomplete="off"')}
      ${G.area('Note (optional)', 'note', '', 'rows="2" maxlength="1000"')}
      ${l.quotedPrice != null ? `<p class="small muted">The price quoted (${G.money(l.quotedPrice)}) stays on the lead.</p>` : ''}${G.formEnd('Mark lost')}</form>`, fd => {
      const reason = fd.get('reason') === '__other' ? String(fd.get('other') || '').trim() : fd.get('reason');
      if (!reason) { G.warn('Choose why, or write it'); return false; }
      G.leadSetStatus(l.id, 'lost', Object.assign({ lostReason: reason, lostAt: Date.now() }, String(fd.get('note') || '').trim() ? { lostNote: fd.get('note').trim() } : {}));
      const c = G.get('customers', l.customerId); if (c && c.prospect) c.prospectLost = G.today();   // a lost lead's prospect stays a prospect, marked
      G.save(); G.render(); });
  });

  // Won, in one move: the customer (the prospect becomes one, or a new one), the property with the lead's pictures, a note with
  // what they asked and the conversation, the lead won — then the job form (from the approved quote, or titled from what they
  // asked, with no price lines), which links the job to the lead when saved.
  const historyNote = l => { const lines = [`From a lead (${l.source || 'no source'}, ${G.fmtDateY(new Date(+l.created || Date.now()).toISOString().slice(0, 10))})`];
    if (l.asked) lines.push('Asked: ' + l.asked);
    (l.facts || []).forEach(x => lines.push(x.k + ': ' + x.v));
    const cv = G.leadConvo(l.id); if (cv.length) { lines.push('', 'Conversation:'); cv.forEach(m => lines.push(`${m.who === 'us' ? 'Us' : 'Them'} (${when(m.at)}): ${m.text}`)); }
    return lines.join('\n'); };
  const jobFor = l => { const q = G.get('quotes', l.quoteId), ok = q && ['approved', 'converted'].includes(q.status) && !q.jobId;
    // Item 12 (7 Dec): a job already made (from the quote, or for the lead) is opened, never a second one started.
    const made = G.get('jobs', l.jobId) || (q && G.get('jobs', q.jobId));
    if (made) { if (l.jobId !== made.id) { l.jobId = made.id; G.save(); } G.go('#/job/' + made.id); return; }
    const items = ok ? q.items.filter(i => !i.optional || i.accepted).map(i => { const x = Object.assign({}, i); delete x.optional; delete x.accepted; return x; }) : [];
    G.jobForm(null, Object.assign({ customerId: l.customerId, propertyId: l.propertyId || '', title: ok ? q.title : String(l.asked || '').split('\n')[0].slice(0, 60), items, leadId: l.id },
      ok ? { quoteId: q.id, discount: +q.discount || 0, discountPct: +q.discountPct || 0, notes: q.notes } : {})); };
  // Replay Day 4 (owner, 10 Dec): the quote's one grass-cutting line (by its name, until the services list marks the service
  // priced by the property) gives the new property its price per cut, when the property has none yet. More than one such line,
  // or none: nothing is set.
  G.quoteCutPrice = q => { const ls = ((q && q.items) || []).filter(i => (!i.optional || i.accepted) && /cut|mow|grass/i.test(i.desc || '') && +i.price > 0);
    return ls.length === 1 ? +ls[0].price : 0; };
  G.act('leadWon', d => { const l = L(d); if (!l) return;
    const c = G.get('customers', l.customerId), q = G.get('quotes', l.quoteId), n = G.leadPhotos(l.id).length;
    // the property Won will use — the one linked, else the customer's at the lead's address (11 Dec): the sheet never promises
    // a price that will not be set
    const cp = G.quoteCutPrice(q), p0 = G.get('properties', l.propertyId) || sameAddress(c, l), cpOn = cp && !(p0 && +p0.pricePerCut);
    G.openSheet(`<h2>Won — ${h(nameOf(l))}</h2><div class="small">
      <p>${c ? (c.prospect ? `${h(c.name)} becomes a customer (was a prospect).` : `Added to ${h(c.name)} (already a customer).`) : `${h(nameOf(l))} becomes a new customer.`}</p>
      ${l.address ? `<p>Property: ${h(l.address)}${n ? ` — with the ${n} picture${n === 1 ? '' : 's'}` : ''}.</p>` : n ? `<p>No address: the ${n} picture${n === 1 ? '' : 's'} stay on the lead.</p>` : ''}
      ${cpOn && l.address ? `<p>Price per cut on the property: ${G.money(cp)} (the quote's grass-cutting line).</p>` : ''}
      <p>A note on the customer keeps what they asked and the conversation.</p>
      ${q && !['approved', 'converted'].includes(q.status) ? `<p>Quote ${h(G.docNo(q))} is marked approved.</p>` : ''}
      <p>Then the job: ${q ? 'from the quote' : 'titled from what they asked, with no prices'} — set its schedule and save.</p></div>
      <div class="actions sticky-actions"><button type="button" class="btn alt" data-act="close">Cancel</button><button type="button" class="btn gold" id="wonGo">✓ Won — set up the job</button></div>`);
    document.getElementById('wonGo').onclick = async () => {
      await G.undoable('Lead won', () => G.recordChange({ kind: 'Lead won', label: nameOf(l) }, () => {
        const { c: cust, p } = ensureCustomer(l, false);
        if (cust.prospect) { cust.prospect = false; } delete cust.prospectLost;
        if (p && cp && !(+p.pricePerCut)) p.pricePerCut = cp;
        if (p && n) { const have = new Set((p.photos || []).map(x => x.id)); p.photos = (p.photos || []).concat(G.leadPhotos(l.id).filter(x => !have.has(x.id)).map(x => ({ id: x.id }))); }
        G.add('notes', { customerId: cust.id, date: G.today(), text: historyNote(l) });
        if (q && !['approved', 'converted'].includes(q.status)) { q.status = 'approved'; q.approvedAt = G.today(); q.approvedBy = G.userId(); G.issueNumber(q, 'quotes'); }
        G.leadSetStatus(l.id, 'won', { wonAt: Date.now(), customerId: cust.id }); }));
      G.closeSheet(); jobFor(l);
    };
  });
  G.act('leadJob', d => { const l = L(d); if (l) jobFor(l); });
  // The job form saved a job for a lead (views-work.js).
  G.leadJobSaved = j => { const l = G.get('leads', j.leadId); if (l && !l.jobId) l.jobId = j.id; };

  // The owner's Delete (Remove for good, point 3): asks once, says plainly it cannot be undone; nothing parked in Deleted items.
  G.act('leadDelete', async d => { const l = L(d); if (!l || !G.can('forGood') || !(await G.unlockSpace('Deleting a lead for good'))) return;
    if (!(await G.confirm(`Delete ${nameOf(l)}’s lead for good? It is deleted for good — with its conversation and pictures — and cannot be undone.`, 'Delete for good'))) return;
    if (!(await G.forGoodCode('Deleting a lead for good'))) return;
    G.leadRemoveForGood(l.id); G.save(); await G.flush(); G.toast('Lead deleted for good'); G.go('#/leads'); G.forGoodSend(); });

  // ---------- settings: Leads ----------
  V.leadset = {
    title: 'Leads settings', tab: 'more',
    render() {
      const s = S(), lst = (name, arr, ph) => `<label class="fld"><span>${name}</span><textarea name="${ph}" rows="5">${h((arr || []).join('\n'))}</textarea></label>`;
      return `<form id="leadSetForm" class="card" data-keep>
        <label class="checkline"><input type="checkbox" name="leadPhotos" ${s.leadPhotos !== false ? 'checked' : ''}> Collect pictures on leads</label>
        <p class="small muted">Off: no pictures are added to leads, by hand or by the lead feed. Pictures already on a lead stay.</p>
        ${G.fld('Reply to a new lead within (hours; empty = no reminder)', 'leadReplyHours', s.leadReplyHours || '', 'number', 'min="1" max="720" step="1" inputmode="numeric"')}
        ${lst('Lead sources (one per line)', s.leadSources, 'leadSources')}
        <p class="small muted">Offered when you add a lead. A lead can carry any other label too; the lead feed sends its own.</p>
        ${lst('Reasons a lead is lost (one per line)', G.leadLostReasons(), 'leadLostReasons')}
        ${lst('Fact labels to offer (one per line)', G.leadFactLabels(), 'leadFactLabels')}
        <button class="btn block">Save</button></form>`;
    },
    after(root) { const f = root.querySelector('#leadSetForm'); if (!f) return;
      f.onsubmit = async e => { e.preventDefault(); if (!(await G.unlockSpace('Leads settings'))) return;   // behind the Business settings door (owner, 10 Dec)
        const fd = new FormData(f), s = S(), lines = k => String(fd.get(k) || '').split('\n').map(x => x.trim()).filter(Boolean).filter((x, i, a) => a.indexOf(x) === i);
        if (fd.get('leadPhotos')) delete s.leadPhotos; else s.leadPhotos = false;
        const hrs = +fd.get('leadReplyHours'); if (hrs > 0) s.leadReplyHours = Math.round(hrs); else delete s.leadReplyHours;
        s.leadSources = lines('leadSources'); s.leadLostReasons = lines('leadLostReasons'); s.leadFactLabels = lines('leadFactLabels');
        if (!s.leadLostReasons.length) delete s.leadLostReasons;
        G.save(); G.render(); G.saved(G.$('#leadSetForm')); }; }
  };
})(window.G);

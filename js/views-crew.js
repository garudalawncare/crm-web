/* Crew mode, assignment and the held list (sync step 3, build 10, 27 Nov 2026).
   - Crew mode: a crew login's phone shows My visits — only their own visits, as the server's crew view gives them (migrations
     013 and 014: from 14 days back to 90 ahead) — and a visit page without prices, invoices, Reschedule, Skip or Delete.
     They tick the checklist, write notes, add photos and a customer signature (never remove or change one), clock in and out
     and complete a visit or set it back. No money anywhere: the server never sends it, and no money screen opens (app.js).
   - Assignment (owner, admin, office): a job's crew (several people) does all its visits; one visit can have its own crew
     instead (even nobody), or go back to the job's. Written as the job's or the visit's `crew`: a list of app ids, which the
     server's crew view reads.
   - Held from the crew (owner and admin): a crew change for a visit that had left their view (given to someone else, out of
     their days) waits on the server; here it is accepted (applied as theirs) or discarded.
   Nothing about one business is written here: names come from the server's team list. */
(function (G) {
  'use strict';
  const { h, fmtDate, fmtTime, badge } = G;
  const V = G.views;
  const P = () => G.phone();
  G.crewMode = () => G.role() === 'crew';

  // ---------- crew: My visits ----------
  const byWhen = (a, b) => a.date.localeCompare(b.date) || (a.time || '99').localeCompare(b.time || '99') || (+a.order || 0) - (+b.order || 0);
  V.crew_home = {
    title: 'My visits', tab: 'home',
    render() {
      const me = P().me || {}, sy = P().sync || {}, t = G.today();
      if (!G.syncOn()) return `<div class="card"><h3>My visits</h3><p class="small muted">Your visits come from the business’s server. Sign in and start sync on Account & sync.</p><a class="btn block" href="#/account">Account & sync</a></div>`;
      const vs = G.all('visits').slice().sort(byWhen), today = vs.filter(v => v.date === t), soon = vs.filter(v => v.date > t), before = vs.filter(v => v.date < t).reverse();
      const later = G.state.filter.crewLater === 'all', near = G.addDays(t, 14), shownSoon = later ? soon : soon.filter(v => v.date <= near);
      const days = list => { const out = []; let d = ''; list.forEach(v => { if (v.date !== d) { d = v.date; out.push([d, []]); } out[out.length - 1][1].push(v); }); return out; };
      const w = sy.crewWindow || {}, done = today.filter(v => v.status === 'done').length;
      const first = String(me.name || '').trim().split(/\s+/)[0];
      return `${G.timerBar()}<div class="card"><h3>${first ? 'Hi ' + h(first) : 'My visits'}</h3>
          <p class="small muted">${today.length ? `${today.length} visit${today.length > 1 ? 's' : ''} today · ${done} done` : 'No visits today'} · ${h(G.syncLine())}</p></div>
        <div class="section-h"><h2>Today</h2></div>${G.visitRows(G.doneLast(today), { empty: 'Nothing for you today.' })}
        <div class="section-h"><h2>Coming up</h2></div>${shownSoon.length ? days(shownSoon).map(([d, l]) => `<div class="small muted pad-l">${h(fmtDate(d))}</div>${G.visitRows(l)}`).join('') : G.empty(soon.length ? 'Nothing in the next two weeks.' : 'Nothing coming up for you yet.')}
        ${!later && soon.length > shownSoon.length ? `<p class="center"><a href="#" data-act="filter" data-key="crewLater" data-val="all">Show ${soon.length - shownSoon.length} later visit${soon.length - shownSoon.length > 1 ? 's' : ''}</a></p>` : ''}
        ${before.length ? `<div class="section-h"><h2>Earlier</h2></div>${G.visitRows(before, { date: true })}` : ''}
        <p class="small muted center">${w.from ? `Your visits from ${h(G.fmtShort(w.from))} to ${h(G.fmtShort(w.to))}, as the business gives them to you.` : ''}</p>`;
    }
  };

  // ---------- crew: one visit ----------
  V.crew_visit = {
    tab: 'home',
    render(id) {
      const v = G.get('visits', id); if (!v) return G.empty('This visit is not one of yours (any more). It may have been given to someone else.');
      const j = G.get('jobs', v.jobId) || {}, c = G.customer(j.customerId), prop = G.property(j.propertyId), addr = G.addressOf(j.propertyId, j.customerId);
      const tmr = G.timerFor(v), phone = c.phone2 || c.phone, photos = v.photos || [], checks = v.checks || [];
      const mine = G.all('timesheets').filter(t => t.visitId === v.id), logged = mine.reduce((a, t) => a + (+t.minutes || 0), 0);
      const instr = [c.jobInstructions, prop && prop.jobInstructions, j.notes].filter(Boolean);
      G.setTitle('Visit');
      const block = tag => `<div><small>${tag === 'before' ? 'Before' : 'After'}</small><div class="photos">${photos.filter(p => p.tag === tag || (tag === 'after' && p.tag !== 'before')).map(p => `<img data-photo="${h(p.id)}" data-act="crewPhoto" data-id="${h(p.id)}" alt="">`).join('')}<button type="button" class="addphoto" data-act="visitPhoto" data-id="${id}" data-tag="${tag}">＋📷</button></div></div>`;
      return `${G.arrivalBar ? G.arrivalBar(id) : ''}<div class="card visit-head">
          <div class="visit-cust"><b>${h(c.name)}</b></div>
          <div class="visit-addr wrap">${h(addr || 'No address')}</div>
          <div class="small muted mt">🕒 ${h([fmtDate(v.date), fmtTime(v.time)].filter(Boolean).join(' · '))}${j.title ? ' · ' + h(j.title) : ''}</div>
          <div class="mt">${badge(v.status)}</div>
          <div class="visit-acts">${addr ? `<a class="btn alt sm" href="${G.mapUrl(addr, prop)}" target="_blank" rel="noopener">🧭 Navigate</a>` : ''}${phone ? `<a class="btn alt sm" href="${G.tel(phone)}">📞 Call</a><a class="btn alt sm" href="${G.sms(phone, G.onMyWayText(c, addr))}">🚗 On my way</a>` : ''}</div></div>
        ${v.status === 'scheduled' ? `<div class="card clock-card"><div class="small muted">Time clock${logged ? ' · ' + G.fmtHours(logged) + ' logged' : ''}</div>
          ${tmr ? `<div class="clock-row"><div class="clock-live" data-timer-start="${tmr.start}">${G.clockText(tmr.start)}</div><button class="btn red" data-act="clockOut" data-id="${id}">Clock out</button></div>`
            : `<button class="btn clock-in" data-act="clockIn" data-id="${id}">Clock in</button>`}</div>` : ''}
        ${instr.length ? `<div class="section-h"><h2>Instructions</h2></div><div class="note">${instr.map(h).join('\n\n')}</div>` : ''}
        ${(j.checklist || []).length ? `<div class="section-h"><h2>Checklist</h2></div><div class="card">${j.checklist.map((x, i) => `<label class="checkline"><input type="checkbox" data-act-change="visitCheck" data-id="${id}" data-i="${i}" ${checks.includes(i) ? 'checked' : ''}> ${h(x)}</label>`).join('')}</div>` : ''}
        <div class="section-h"><h2>Notes</h2>${v.notes ? '' : `<a href="#" data-act="visitNote" data-id="${id}">+ Add</a>`}</div>
        ${v.notes ? `<a class="note block-link" href="#" data-act="visitNote" data-id="${id}">${h(v.notes)}</a>` : ''}
        <div class="section-h"><h2>Photos before / after</h2></div>
        <div class="card"><div class="photo-pair">${block('before')}${block('after')}</div></div>
        <div class="section-h"><h2>Customer signature</h2>${v.signatureId ? '' : `<a href="#" data-act="visitSign" data-id="${id}">+ Add</a>`}</div>
        ${v.signatureId ? `<div class="card"><img class="sig-img" data-photo="${h(v.signatureId)}" alt="Signature"></div>` : ''}
        <div class="section-h"><h2>My time${logged ? ' · ' + G.fmtHours(logged) : ''}</h2><a href="#" data-act="addTime" data-job="${h(v.jobId)}" data-visit="${id}">+ Time</a></div>
        ${mine.length ? `<div class="list">${mine.map(t => `<div class="row${t.edited ? ' edited' : ''}" data-act="editTime" data-id="${t.id}"><div class="avatar sm">⏱</div><div class="main"><b>${h(G.fmtHours(t.minutes))}${G.timeSpan(t) ? ' · ' + h(G.timeSpan(t)) : ''}</b><small>${h([G.fmtDateY(t.date), t.note, G.timeEditedNote(t)].filter(Boolean).join(' · '))}</small></div></div>`).join('')}</div>` : ''}
        <div class="bottom-bar">${v.status === 'scheduled'
          ? (v.date > G.today() ? `<button class="btn alt" data-act="futureVisit" data-id="${id}">For ${h(G.fmtShort(v.date))}</button>` : `<button class="btn" data-act="completeVisit" data-id="${id}">✓ Complete</button>`)
          : `<button class="btn alt" data-act="uncompleteVisit" data-id="${id}">Set back to scheduled</button>`}</div>`;
    }
  };
  // A crew photo is looked at, never deleted or shared off the phone.
  G.act('crewPhoto', async d => {
    const u = await G.photoURL(d.id);
    if (!u) { G.warn('This photo is on the server and shows when there is signal.'); return; }
    G.openSheet(`<img src="${u}" style="width:100%;border-radius:10px"><div class="actions"><button class="btn alt" data-act="close">Close</button></div>`);
  });

  // ---------- crew: More ----------
  V.crew_more = {
    title: 'More', tab: 'more',
    render() {
      const sy = P().sync || {}, S = G.db().settings;
      const row = ([href, ic, t, sub]) => `<a class="row" href="${href}"><div class="avatar sm">${ic}</div><div class="main"><b>${h(t)}</b>${sub ? `<small>${h(sub)}</small>` : ''}</div><span class="muted">›</span></a>`;
      return `<div class="list">${[
          ['#/', '📋', 'My visits', ''],
          ['#/timesheets', '⏱', 'My time', 'Hours you clocked or added'],
          ['#/account', '🔐', 'Account & sync', G.accountLine ? G.accountLine() : ''],
          ['#/display', '👁', 'Display & text size', ''],
          ['#/security', '🔒', 'App lock (PIN)', S.pinHash ? 'On' : 'Off']].map(row).join('')}</div>
        <p class="small muted center">Garuda CRM · crew${sy.businessName ? ' · ' + h(sy.businessName) : ''} · your own visits only</p>`;
    }
  };
  // What a crew login opens (anything else: not open to the role).
  G.CREW_VIEWS = new Set(['home', 'visit', 'more', 'account', 'display', 'security', 'timesheets', 'join']);

  // ---------- assignment (owner, admin, office) ----------
  const crewList = () => ((P().team || {}).members || []).filter(m => m.role === 'crew');
  const names = ids => (ids || []).map(id => G.userName(id)).join(', ');
  G.crewOf = v => { const j = G.get('jobs', v.jobId) || {}; return Array.isArray(v.crew) ? v.crew : (Array.isArray(j.crew) ? j.crew : []); };
  // The Crew section of a job or a visit page (shown once there is a team with crew in it, or someone is assigned already).
  G.crewSection = (col, rec) => {
    if (G.crewMode() || !rec) return '';
    const team = crewList(), j = col === 'visits' ? (G.get('jobs', rec.jobId) || {}) : rec, jc = Array.isArray(j.crew) ? j.crew : [];
    const own = col === 'visits' && Array.isArray(rec.crew);
    if (!team.length && !jc.length && !own) return '';
    const who = col === 'jobs' ? (jc.length ? names(jc) : 'Nobody yet') : own ? (rec.crew.length ? names(rec.crew) : 'Nobody on this visit') : (jc.length ? names(jc) : 'Nobody yet');
    const note = col === 'jobs' ? '' : own ? ' <span class="small muted">· this visit only</span>' : ' <span class="small muted">· the job’s crew</span>';
    const help = col === 'jobs' ? 'Crew see only the visits they are on, without prices.' : 'Crew see only the visits they are on.';
    return `<div class="section-h"><h2>Crew</h2><a href="#" data-act="crewPick" data-col="${col}" data-id="${h(rec.id)}">${col === 'jobs' ? 'Change' : 'Change for this visit'}</a></div>
      <div class="card"><div class="crew-line">👷 ${h(who)}${note}</div><p class="small muted">${help}</p>
      ${own ? `<a href="#" class="small" data-act="crewReset" data-id="${h(rec.id)}">Back to the job’s crew${jc.length ? ' (' + h(names(jc)) + ')' : ''}</a>` : ''}</div>`;
  };
  G.act('crewPick', d => {
    const rec = G.get(d.col, d.id); if (!rec) return;
    const cur = d.col === 'visits' ? G.crewOf(rec) : (Array.isArray(rec.crew) ? rec.crew : []);
    const team = crewList(), gone = cur.filter(id => !team.some(m => m.app_user_id === id));
    const opts = team.map(m => [m.app_user_id, m.name || 'Crew member']).concat(gone.map(id => [id, G.userName(id) + ' (no longer in the team)']));
    if (!opts.length) { G.warn('No crew in the team yet. The owner invites crew from More → Team.'); return; }
    G.openSheet(`<h2>${d.col === 'jobs' ? 'Crew for this job' : 'Crew for this visit'}</h2><form>
      ${opts.map(([id, n]) => `<label class="checkline"><input type="checkbox" name="crew" value="${h(id)}" ${cur.includes(id) ? 'checked' : ''}> ${h(n)}</label>`).join('')}
      <p class="small muted">${d.col === 'jobs' ? 'They do every visit of this job (a visit can have its own crew instead).' : 'Only this visit: the job’s other visits keep the job’s crew.'}</p>
      ${G.formEnd('Save')}</form>`, fd => {
      rec.crew = fd.getAll('crew').map(String);
      G.save(); G.render(); G.toast(rec.crew.length ? 'Crew: ' + names(rec.crew) : 'Nobody assigned');
    });
  });
  G.act('crewReset', d => { const v = G.get('visits', d.id); if (!v) return; delete v.crew; G.save(); G.render(); G.toast('The job’s crew does this visit'); });

  // ---------- held from the crew (owner, admin) ----------
  const ago = at => { const t = Date.parse(at); return t ? new Date(t).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''; };
  const heldWhat = it => {
    const d = it.data || {}, out = [];
    if (it.col === 'timesheets') { out.push(`${G.fmtHours(+d.minutes || 0)} on ${G.fmtDateY(d.date || '')}${d.edited ? ' (typed in or edited)' : ''}`); if (d.note) out.push(`Note: “${d.note}”`); return out; }
    const v = G.get('visits', it.rid), j = v && G.get('jobs', v.jobId), list = (j && j.checklist) || [];
    if (d.status === 'done') out.push('Marked done' + (d.completedAt ? ' (' + G.fmtDateY(d.completedAt) + ')' : ''));
    if (d.status === 'scheduled') out.push('Set back to scheduled');
    if (Array.isArray(d.checks)) { const have = (v && v.checks) || [], add = d.checks.filter(i => !have.includes(i)); if (add.length) out.push('Ticked: ' + add.map(i => list[i] || '#' + (i + 1)).join(', ')); }
    if ('notes' in d && (!v || d.notes !== (v.notes || ''))) out.push(d.notes ? `Note: “${d.notes}”` : 'Note cleared');
    const newp = (d.photos || []).filter(p => !((v && v.photos) || []).some(x => x.id === p.id)).length;
    if (newp) out.push(`${newp} photo${newp > 1 ? 's' : ''}`);
    if (d.signatureId && !(v && v.signatureId)) out.push('A customer signature');
    return out.length ? out : ['No change from what the visit holds now'];
  };
  const heldTitle = it => {
    const vid = it.col === 'visits' ? it.rid : (it.data || {}).visitId, v = vid && G.get('visits', vid), j = v && G.get('jobs', v.jobId);
    if (!v) return it.col === 'visits' ? 'A visit (not on this phone)' : 'Time for a visit (not on this phone)';
    const c = G.customer(j && j.customerId);
    return `${it.col === 'timesheets' ? 'Time · ' : ''}${c.name} · ${G.fmtDateY(v.date)}`;
  };
  V.held = {
    title: 'Held from the crew', tab: 'more',
    render() {
      if (!['owner', 'admin'].includes(G.role())) return G.empty('This list is for the owner and admin.');
      if (!G.syncOn()) return G.empty('Sync is off on this phone. The list is on the server.');
      const x = P().held, items = (x && x.items) || [];
      const card = it => { const vid = it.col === 'visits' ? it.rid : (it.data || {}).visitId, v = vid && G.get('visits', vid);
        return `<div class="card"><b>${h(heldTitle(it))}</b>
          <p class="small">From <b>${h(it.name || G.userName(it.app_user_id))}</b> · sent ${h(ago(it.held_at))}</p>
          <ul class="small">${heldWhat(it).map(s => `<li>${h(s)}</li>`).join('')}</ul>
          <p class="small muted">Held because ${h(it.why || 'the visit was no longer theirs')}.${v ? ' The visit is now with: ' + h(names(G.crewOf(v)) || 'nobody') + '.' : ''}</p>
          <div class="actions"><button class="btn alt" data-act="heldDiscard" data-id="${h(it.id)}">Discard</button><button class="btn" data-act="heldAccept" data-id="${h(it.id)}">Accept</button></div></div>`; };
      return `<p class="small muted pad-l">A crew member’s change for a visit that was no longer theirs (given to someone else, or out of their days) waits here instead of being lost. Accept puts it on the visit as theirs; Discard drops it.</p>
        ${items.length ? items.map(card).join('') : G.empty('Nothing held.')}
        <button class="btn alt block" data-act="heldCheck">Check again</button>
        <p class="small muted center">${x && x.at ? 'Checked ' + h(new Date(x.at).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' })) : ''}</p>`;
    }
  };
  let heldBusy = false;
  const decide = async (id, accept) => {
    if (heldBusy) return; heldBusy = true;
    try { const r = await G.heldDecide(id, accept);
      if (!r.ok) { G.warn((r.status === 0 ? 'No signal. ' : '') + (r.error || 'The server did not take it.')); await G.heldRefresh(); }
      else G.toast(accept ? 'Accepted: on the visit as theirs' : 'Discarded');
    } finally { heldBusy = false; G.render(); }
  };
  G.act('heldAccept', d => decide(d.id, true));
  G.act('heldDiscard', async d => { if (await G.confirm('Discard this change from the crew? It cannot be brought back.')) decide(d.id, false); });
  G.act('heldCheck', async () => { const ok = await G.heldRefresh(); G.render(); if (!ok) G.warn('Sync is off.'); });
})(window.G);

/* Garuda CRM — leads: the data layer (the owner's approved plan, server/DESIGN.md "Leads"; stage 2, 1 Dec 2026).
   Two collections, as the server holds them (migration 019):
     leads       one per person: the header people edit (name, phones, email, address, source label, what they asked, facts,
                 extra values, status, the quote's sent date and price as information, the lost reason, the links made at
                 Won, earlier rounds, a lead merged into another: mergedInto).
     leadEvents  the lead's history, append-only: an enquiry (by hand) or an intake (the lead feed), a message, a call, a
                 note, pictures added, a status change, a merge. Never changed and never deleted: only the owner's Remove
                 for good takes a lead and its history away (the server refuses anything else).
   A source is a label stored as data; nothing here branches on it. No money lives on a lead: the quoted price is a copy for
   the record. The same person is the same last 10 digits of a phone (the server's lead_intake rule), never a name.
   Nothing about one business is written here. */
(function (G) {
  'use strict';
  const S = () => G.db().settings;
  const now = () => Date.now();

  // ---------- the same person ----------
  // The last 10 digits of a phone number ('' when fewer): the server's lead_phone10.
  G.phone10 = p => { const d = String(p || '').replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : ''; };
  const keysOf = x => [G.phone10(x && x.phone), G.phone10(x && x.phone2)].filter(Boolean);
  // A lead merged into another counts as that one (a chain is followed; a loop or a missing lead stops it).
  G.leadRoot = lead => { let l = lead; const seen = new Set();
    while (l && l.mergedInto && !seen.has(l.id)) { seen.add(l.id); const nx = G.get('leads', l.mergedInto); if (!nx) break; l = nx; }
    return l || null; };
  // The leads people work with: not merged into another.
  G.leadsOpen = () => G.all('leads').filter(l => !l.mergedInto);
  // The lead for this phone (or second phone): the most recently changed lead with the same last 10 digits, as the one it
  // was merged into. None for a name alone, ever.
  G.leadByPhone = (phone, phone2, except) => {
    const ks = keysOf({ phone, phone2 }); if (!ks.length) return null;
    const hits = G.all('leads').filter(l => l.id !== except && keysOf(l).some(k => ks.includes(k)))
      .sort((a, b) => (+b.updatedAt || 0) - (+a.updatedAt || 0) || String(a.id).localeCompare(String(b.id)));
    const r = hits.length ? G.leadRoot(hits[0]) : null;
    return r && r.id !== except ? r : null; };
  // The customer with this phone: only when exactly one (not removed for good) has it — as the server links them.
  G.customerByPhone = (phone, phone2) => {
    const ks = keysOf({ phone, phone2 }); if (!ks.length) return null;
    const hits = G.all('customers').filter(c => !c.removed && keysOf(c).some(k => ks.includes(k)));
    return hits.length === 1 ? hits[0] : null; };

  // ---------- reading a lead ----------
  // The ids of a lead and of every lead merged into it.
  const family = lid => { const ids = new Set([lid]); let grew = true;
    while (grew) { grew = false; G.all('leads').forEach(l => { if (l.mergedInto && ids.has(l.mergedInto) && !ids.has(l.id)) { ids.add(l.id); grew = true; } }); }
    return ids; };
  G.leadFamily = lid => [...family(lid)];
  // Its history, oldest first (the leads merged into it included).
  G.leadEventsOf = lid => { const ids = family(lid);
    return G.all('leadEvents').filter(e => ids.has(e.leadId)).sort((a, b) => (+a.at || 0) - (+b.at || 0) || (+a.createdAt || 0) - (+b.createdAt || 0)); };
  // Its pictures, each once, in the order they came.
  G.leadPhotos = lid => { const seen = new Set(), out = [];
    G.leadEventsOf(lid).forEach(e => (e.photos || []).forEach(p => { if (p && p.id && !seen.has(p.id)) { seen.add(p.id); out.push(p); } }));
    return out; };
  // The conversation: what was said, by them and by us, in time order (an intake's own record of it, then messages and calls).
  G.leadConvo = lid => { const out = [];
    G.leadEventsOf(lid).forEach(e => {
      if (e.kind === 'intake' || e.kind === 'enquiry') {
        (e.convo || []).forEach(m => out.push({ at: +m.at || +e.at || 0, who: m.who, text: m.text, via: e.via || '' }));
        if (!(e.convo || []).length && e.asked) out.push({ at: +e.at || 0, who: 'them', text: e.asked, via: e.via || '' });
      } else if (e.kind === 'message' || e.kind === 'call' || e.kind === 'note') out.push({ at: +e.at || 0, who: e.who || 'us', text: e.text || '', via: e.via || '', kind: e.kind });
    });
    return out.sort((a, b) => a.at - b.at); };
  // Something from them after the lead was closed (won or lost): the person is back. A person reopens it (G.leadReopen).
  G.leadBackAgain = l => !!l && ['won', 'lost'].includes(l.status) && G.leadEventsOf(l.id).some(e => e.who === 'them' && (+e.at || 0) > (+l.statusAt || 0));
  // New activity since someone last opened it.
  G.leadUnseen = l => !!l && G.leadEventsOf(l.id).some(e => e.who === 'them' && (+e.createdAt || +e.at || 0) > (+l.seenAt || 0));
  // Waiting too long for a first reply: new, and older than the business's "Reply to a lead within … hours" (off when empty).
  G.leadOverdue = (l, t = now()) => { const h = +S().leadReplyHours || 0;
    return !!l && h > 0 && l.status === 'new' && !l.firstContactAt && t - (+l.created || +l.createdAt || t) > h * 3600000; };
  // "Collect pictures on leads" (a business setting; absent = on, as the server reads it).
  G.leadPhotosOn = () => S().leadPhotos !== false;

  // ---------- writing ----------
  // One history entry, appended (never changed afterwards). A reply, a call or a note from us is the first contact.
  G.leadEvent = (lid, kind, fields = {}) => {
    const l = G.get('leads', lid); if (!l) return null;
    const e = G.add('leadEvents', Object.assign({ leadId: lid, at: now(), kind, who: 'us' }, fields));
    // (A move back to New — reopening a lead that is back again — is not a contact: the new round waits for its first reply.)
    if (e.who === 'us' && ['message', 'call', 'note', 'status'].includes(kind) && !(kind === 'status' && fields.status === 'new') && !l.firstContactAt) l.firstContactAt = e.at;
    return e; };
  // A lead made by hand (or any enquiry the app records): the same person's lead takes it as a history entry; otherwise a new
  // lead (status new), linked to a customer with that phone. f: { name, phone, phone2, email, address, lat, lng, source,
  // asked, facts, extra, photos }. Answers { lead, added }.
  const HEAD = ['name', 'phone', 'phone2', 'email', 'address', 'lat', 'lng', 'latApprox'];
  G.leadAdd = (f = {}) => {
    const t = now(), src = String(f.source || '').trim(), asked = String(f.asked || '').trim();
    const photos = G.leadPhotosOn() ? (f.photos || []).filter(p => p && p.id).map(p => ({ id: p.id })) : [];
    const same = G.leadByPhone(f.phone, f.phone2);
    if (same) {
      const details = {}; HEAD.concat(['facts', 'extra']).forEach(k => { if (f[k] != null && f[k] !== '' && JSON.stringify(f[k]) !== JSON.stringify(same[k])) details[k] = f[k]; });
      G.leadEvent(same.id, 'enquiry', Object.assign({ who: 'them', via: src }, asked ? { asked } : {}, photos.length ? { photos } : {}, Object.keys(details).length ? { details } : {}));
      return { lead: same, added: true };
    }
    const c = G.customerByPhone(f.phone, f.phone2), head = {};
    HEAD.forEach(k => { if (f[k] != null && f[k] !== '') head[k] = typeof f[k] === 'string' ? f[k].trim() : f[k]; });
    const lead = G.add('leads', Object.assign(head, { source: src, status: 'new', statusAt: t, created: t, createdBy: G.userId() },
      asked ? { asked } : {}, (f.facts || []).length ? { facts: f.facts } : {}, f.extra && Object.keys(f.extra).length ? { extra: f.extra } : {}, c ? { customerId: c.id } : {}));
    G.leadEvent(lead.id, 'enquiry', Object.assign({ who: 'them', via: src }, asked ? { asked } : {}, photos.length ? { photos } : {}));
    return { lead, added: false }; };
  // Pictures added to a lead later (only while the business collects them).
  G.leadAddPhotos = (lid, photos) => { if (!G.leadPhotosOn() || !(photos || []).length) return null;
    return G.leadEvent(lid, 'photos', { photos: photos.filter(p => p && p.id).map(p => ({ id: p.id })) }); };
  G.LEAD_STATUSES = ['new', 'talking', 'quoted', 'won', 'lost'];
  // A status move, kept as a history entry too (the reports' timings). extra: fields set on the header with it (the quote's
  // sent date and price, the lost reason, the links made at Won).
  G.leadSetStatus = (lid, status, extra = {}) => {
    const l = G.get('leads', lid); if (!l || !G.LEAD_STATUSES.includes(status)) return null;
    const t = now(); Object.assign(l, extra, { status, statusAt: t });
    if (status !== 'new' && !l.firstContactAt) l.firstContactAt = t;
    G.leadEvent(lid, 'status', Object.assign({ status, at: t }, extra.lostReason ? { reason: extra.lostReason } : {}));
    return l; };
  // A person reopens a lead that is back again: the closed round is kept in `rounds`, and the new enquiry starts as new.
  G.leadReopen = lid => {
    const l = G.get('leads', lid); if (!l) return null;
    const last = G.leadEventsOf(lid).filter(e => e.who === 'them' && (+e.at || 0) > (+l.statusAt || 0) && e.asked).pop();
    (l.rounds || (l.rounds = [])).push(Object.assign({ opened: +l.openedAt || +l.created || 0, asked: l.asked || '', outcome: l.status, closed: +l.statusAt || 0 },
      l.quoteId ? { quoteId: l.quoteId } : {}, l.quotedPrice != null ? { quotedPrice: l.quotedPrice } : {}, l.quoteSentAt ? { quoteSentAt: l.quoteSentAt } : {},
      l.lostReason ? { reason: l.lostReason } : {}, l.firstContactAt ? { firstContactAt: l.firstContactAt } : {}));
    ['quoteId', 'quotedPrice', 'quoteSentAt', 'lostReason', 'lostNote', 'firstContactAt'].forEach(k => { delete l[k]; });
    l.openedAt = now(); if (last) l.asked = last.asked;
    return G.leadSetStatus(lid, 'new'); };
  // Two leads that are the same person (a person says so — never the app on a name): the one merged away stays, marked, and
  // its history shows under the one kept. Nothing is deleted or moved (history entries never change).
  G.leadMerge = (fromId, intoId) => {
    const a = G.get('leads', fromId), into = G.leadRoot(G.get('leads', intoId));
    if (!a || !into || a.id === into.id || family(a.id).has(into.id)) return null;
    a.mergedInto = into.id; G.leadEvent(into.id, 'merge', { from: a.id });
    return into; };

  // ---------- Remove for good (owner) ----------
  // The lead, the leads merged into it and their whole history go, for good, on every phone and the server (019 refuses any
  // other delete and never takes them back). Nothing is parked in Deleted items; copies of them in its Undo entries go too.
  // Pictures nothing else points to go (a picture on a property since Won stays with the property). Each id is kept in
  // settings.leadErasures (ids only) so a Restore of an older backup removes them again.
  G.leadRemoveForGood = (lid, opt = {}) => {
    const root = G.get('leads', lid) ? G.leadRoot(G.get('leads', lid)) : null;
    const ids = root ? family(root.id) : new Set([lid]);
    const cand = new Set(); G.all('leadEvents').forEach(e => { if (ids.has(e.leadId)) (e.photos || []).forEach(p => p && p.id && cand.add(p.id)); });
    const mine = (col, o) => o && ((col === 'leads' && ids.has(o.id)) || (col === 'leadEvents' && ids.has(o.leadId)));
    G.forGood(() => {
      G.remove('leadEvents', e => ids.has(e.leadId));
      G.remove('leads', l => ids.has(l.id));
      G.remove('deleted', e => (e.change || []).some(c => mine(c.col, c.before) || mine(c.col, c.after)) || Object.keys(e.items || {}).some(col => (e.items[col] || []).some(o => mine(col, o))));
    });
    const list = S().leadErasures || (S().leadErasures = []), at = opt.at || now(), by = opt.by || G.userId();
    ids.forEach(id => { if (!list.some(x => x.lid === id)) list.push({ lid: id, at, by }); });
    const left = G.photoRefs(), gone = [...cand].filter(id => !left.has(id));
    if (gone.length && G.photosGone) G.photosGone(gone);
    return ids.size; };
  // A customer removed for good: their leads (linked to them) go too — the same person asked to be forgotten.
  G.leadsOfCustomer = cid => G.all('leads').filter(l => l.customerId === cid).map(l => l.id);
  // After a Restore: leads removed for good on this phone are removed again (the backup may be from before).
  G.reapplyLeadErasures = list => (list || []).forEach(e => { if (G.get('leads', e.lid) || G.all('leadEvents').some(x => x.leadId === e.lid)) G.leadRemoveForGood(e.lid, e); });
})(window.G);

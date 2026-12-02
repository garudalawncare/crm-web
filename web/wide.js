/* Garuda CRM, web version — reports, More and the settings screens at desktop width (stage W6). Loaded last, web page
   only. Most of it is the stylesheet (desktop.css: forms at a readable width, reports wider, the report's PDF and Excel as
   buttons). Here: from 900 px the reports list and More put their sections side by side, two to a row — each heading
   with its list, in their own order; anything between them (the month's figures, the export buttons) stays full width. */
(function (G) {
  'use strict';
  if (!G.WEB) return;
  const V = G.views;
  const wide = () => window.matchMedia('(min-width: 900px)').matches;
  // Each heading followed by its list goes into one cell of a two-column grid; a run of such pairs is one grid.
  G.webPairUp = function (root, cls) {
    const kids = [...root.children]; let box = null;
    for (let i = 0; i < kids.length; i++) {
      const a = kids[i], b = kids[i + 1];
      if (a.classList.contains('section-h') && b && b.classList.contains('list')) {
        if (!box) { box = document.createElement('div'); box.className = cls; a.before(box); }
        const cell = document.createElement('div'); cell.className = 'sec-cell'; cell.append(a, b); box.appendChild(cell); i++;
      } else box = null;   // anything else ends the run
    }
  };
  [['reports', 'rep-sections'], ['more', 'more-sections']].forEach(([name, cls]) => {
    const v = V[name]; if (!v) return;
    const a0 = v.after;
    v.after = function (root, id) { if (a0) a0.apply(this, arguments); if (!id && wide()) G.webPairUp(root, cls); };
  });
})(window.G);

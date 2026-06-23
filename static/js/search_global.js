// Global full-text search: debounced query against /api/search, results grouped
// by document, each item deep-links to the section/figure/table anchor.
(function () {
  const inp = document.getElementById("globalSearch");
  const box = document.getElementById("searchResults");
  if (!inp || !box) return;
  let timer = null;

  const hide = () => { box.hidden = true; };

  function mark(s) {
    // FTS snippet markers [[ ]] -> <mark>; escape first.
    return esc(s || "").replace(/\[\[/g, "<mark>").replace(/\]\]/g, "</mark>");
  }

  async function run(q) {
    let hits = [];
    try { hits = await API.get("/api/search?q=" + encodeURIComponent(q)); } catch (e) { hits = []; }
    if (!hits.length) { box.innerHTML = '<div class="sr-empty">No matches</div>'; box.hidden = false; return; }
    const byDoc = {};
    hits.forEach(h => {
      (byDoc[h.document_id] = byDoc[h.document_id] || { title: h.doc_title, items: [] }).items.push(h);
    });
    let html = "";
    Object.keys(byDoc).forEach(did => {
      const g = byDoc[did];
      html += '<div class="sr-doc">' + esc(g.title) + "</div>";
      g.items.slice(0, 5).forEach(h => {
        const url = "/documents/" + did + (h.anchor ? "#" + h.anchor : "");
        const label = h.heading || ({ rich_text: "Text", table: "Table", image: "Figure", model: "Figure", doc: "Document" }[h.kind] || h.kind);
        html += '<a class="sr-item" href="' + url + '">' +
          '<span class="sr-h">' + esc(label) + "</span>" +
          (h.snippet ? '<span class="sr-s">' + mark(h.snippet) + "</span>" : "") + "</a>";
      });
    });
    box.innerHTML = html; box.hidden = false;
  }

  inp.addEventListener("input", () => {
    clearTimeout(timer);
    const q = inp.value.trim();
    if (!q) { hide(); return; }
    timer = setTimeout(() => run(q), 250);
  });
  inp.addEventListener("focus", () => { const q = inp.value.trim(); if (q) run(q); });
  document.addEventListener("click", (e) => { if (!e.target.closest(".appbar-search")) hide(); });
  inp.addEventListener("keydown", (e) => { if (e.key === "Escape") hide(); });
})();

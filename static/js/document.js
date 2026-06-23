"use strict";
(function () {
  const root = document.querySelector(".doc-layout");
  const docId = root.getAttribute("data-doc-id");
  const projectId = root.getAttribute("data-project-id");
  const outlineEl = document.getElementById("outline");
  const bodyEl = document.getElementById("docBody");
  const titleInput = document.getElementById("docTitle");
  const metaGrid = document.getElementById("metaGrid");
  const saveState = document.getElementById("saveState");
  const docLayout = document.getElementById("docLayout");
  const helpBody = document.getElementById("helpBody");
  const helpPin = document.getElementById("helpPin");
  let helpPinnedId = null;
  let aiFocusBlock = null, aiFocusBlockId = null, aiFocusSection = null;
  // Section-level focus (no specific block) — mutually exclusive with block focus.
  let aiFocusSectionId = null;
  document.getElementById("crumbProject").href = "/projects/" + projectId;

  let state = { title: "", meta: {}, content: [] };
  const svgCache = {};
  const collapsed = new Set();
  let refMap = {};
  let docTags = [];
  let draggingId = null;
  let history = [], hpos = -1, suppressHistory = false, recordTimer = null;
  const HISTORY_MAX = 80;

  function collectSectionIds(items, out) {
    items.forEach(b => { if (b.type === "section") { out.push(b.id); collectSectionIds(b.blocks || [], out); } });
    return out;
  }
  function ancestorsOf(items, id, trail) {
    for (const b of items) {
      if (b.type !== "section") continue;
      if (b.id === id) return trail.slice();
      const r = ancestorsOf(b.blocks || [], id, trail.concat(b.id));
      if (r) return r;
    }
    return null;
  }

  // ---------- tree move (pure) ----------
  function findLocation(content, id) {
    function rec(arr) {
      for (let i = 0; i < arr.length; i++) {
        if (arr[i].id === id) return { parentArr: arr, index: i, block: arr[i] };
        if (arr[i].type === "section") { const r = rec(arr[i].blocks || []); if (r) return r; }
      }
      return null;
    }
    return rec(content);
  }
  function findSectionById(content, id) {
    function rec(arr) {
      for (const b of arr) {
        if (b.type === "section") { if (b.id === id) return b; const r = rec(b.blocks || []); if (r) return r; }
      }
      return null;
    }
    return rec(content);
  }
  function descendantIds(block) {
    const s = new Set();
    (function rec(b) { s.add(b.id); if (b.type === "section") (b.blocks || []).forEach(rec); })(block);
    return s;
  }
  // Move dragId into targetParentId ("" = root) at targetIndex. Returns true if the
  // tree actually changed. Guards against dropping a section into itself/descendants.
  function moveBlock(content, dragId, targetParentId, targetIndex) {
    const loc = findLocation(content, dragId);
    if (!loc) return false;
    let tgtArr;
    if (!targetParentId) tgtArr = content;
    else {
      const sec = findSectionById(content, targetParentId);
      if (!sec) return false;
      if (!sec.blocks) sec.blocks = [];
      tgtArr = sec.blocks;
    }
    if (loc.block.type === "section") {
      if (dragId === targetParentId) return false;
      if (descendantIds(loc.block).has(targetParentId)) return false;
    }
    const srcArr = loc.parentArr, srcIndex = loc.index;
    srcArr.splice(srcIndex, 1);
    let idx = targetIndex;
    if (srcArr === tgtArr && srcIndex < idx) idx -= 1;
    if (idx < 0) idx = 0;
    if (idx > tgtArr.length) idx = tgtArr.length;
    if (srcArr === tgtArr && idx === srcIndex) { srcArr.splice(srcIndex, 0, loc.block); return false; }
    tgtArr.splice(idx, 0, loc.block);
    return true;
  }

  // ---------- undo / redo history ----------
  function snapshot() { return JSON.stringify({ title: state.title, meta: state.meta, content: state.content }); }
  function updateHistoryButtons() {
    const u = document.getElementById("btnUndo"), r = document.getElementById("btnRedo");
    if (u) u.disabled = hpos <= 0;
    if (r) r.disabled = hpos >= history.length - 1;
  }
  function resetHistory() { history = [snapshot()]; hpos = 0; updateHistoryButtons(); }
  function pushState() {
    const snap = snapshot();
    if (history[hpos] === snap) return;            // dedup: ignore no-op re-renders/saves
    history = history.slice(0, hpos + 1);
    history.push(snap);
    if (history.length > HISTORY_MAX) history.shift();
    hpos = history.length - 1;
    updateHistoryButtons();
  }
  function recordSoon() { clearTimeout(recordTimer); recordTimer = setTimeout(() => { recordTimer = null; pushState(); }, 500); }
  function applyState(snap) {
    const s = JSON.parse(snap);
    state.title = s.title; state.meta = s.meta; state.content = s.content;
    suppressHistory = true;
    titleInput.value = state.title;
    renderMeta(); renderBody();
    suppressHistory = false;
    scheduleSave();
  }
  function undo() {
    if (recordTimer) { clearTimeout(recordTimer); recordTimer = null; pushState(); }
    if (hpos > 0) { hpos--; applyState(history[hpos]); updateHistoryButtons(); }
  }
  function redo() {
    if (hpos < history.length - 1) { hpos++; applyState(history[hpos]); updateHistoryButtons(); }
  }

  // ---------- helpers ----------
  function h(tag, attrs, children) {
    const el = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      if (k === "class") el.className = attrs[k];
      else if (k === "html") el.innerHTML = attrs[k];
      else if (k.startsWith("on")) el[k] = attrs[k];
      else el.setAttribute(k, attrs[k]);
    }
    (children || []).forEach(c => { if (c) el.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return el;
  }
  function ensureIds(blocks) {
    blocks.forEach(b => { if (!b.id) b.id = uid("b"); if (b.type === "section") ensureIds(b.blocks || (b.blocks = [])); });
  }
  function letter(n) { let s = ""; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; }
  function numberPass(content) {
    const c = { n: 0, a: 0 };
    (function rec(items, prefix, mode) {
      let child = 0;
      for (const b of items) {
        if (b.type !== "section") continue;
        const numbering = b.numbering || "auto";
        if (mode === "none" || numbering === "none") { b._num = ""; rec(b.blocks || [], "", "none"); }
        else if (prefix === "" && numbering === "appendix") { c.a++; const lab = letter(c.a); b._num = lab; rec(b.blocks || [], lab, "num"); }
        else if (prefix === "") { c.n++; const lab = "" + c.n; b._num = lab; rec(b.blocks || [], lab, "num"); }
        else { child++; const lab = prefix + "." + child; b._num = lab; rec(b.blocks || [], lab, "num"); }
      }
    })(content, "", "num");
  }
  // Mirror render_model.resolve on the client: id -> {kind, number, label, anchor}
  function computeRefMap() {
    refMap = {};
    let fig = 0, tbl = 0;
    (function rec(items) {
      items.forEach(b => {
        if (b.type === "section") {
          const num = b._num || "";
          let label = "this section";
          if (num) label = (b.numbering === "appendix" && /^[A-Z]+$/.test(num)) ? "Appendix " + num : "Section " + num;
          refMap[b.id] = { kind: "section", number: num, label, anchor: "sec-" + b.id };
          rec(b.blocks || []);
        } else if (b.type === "image" || b.type === "model") {
          fig++; refMap[b.id] = { kind: "figure", number: "" + fig, label: "Figure " + fig, anchor: "fig-" + b.id };
        } else if (b.type === "table") {
          tbl++; refMap[b.id] = { kind: "table", number: "" + tbl, label: "Table " + tbl, anchor: "tbl-" + b.id };
        }
      });
    })(state.content);
  }
  function chipHTML(id, kind, doc, label) {
    return '<span class="xref" data-ref-id="' + id + '" data-ref-kind="' + kind +
      '" data-ref-doc="' + (doc || "") + '" contenteditable="false">' + esc(label) + "</span>";
  }
  function resolveChip(span) {
    span.setAttribute("contenteditable", "false");
    const id = span.getAttribute("data-ref-id");
    const kind = span.getAttribute("data-ref-kind");
    const doc = span.getAttribute("data-ref-doc") || "";
    if (kind === "document" || (doc && doc !== docId)) { span.classList.remove("xref-broken"); return; }
    const r = refMap[id];
    if (r) { span.textContent = r.label; span.classList.remove("xref-broken"); }
    else { span.textContent = "[broken reference]"; span.classList.add("xref-broken"); }
  }
  function refreshAllXrefs() { bodyEl.querySelectorAll("span.xref").forEach(resolveChip); }

  // ---------- save ----------
  let saveTimer = null;
  function scheduleSave() { saveState.textContent = "editing…"; clearTimeout(saveTimer); saveTimer = setTimeout(doSave, 800); recordSoon(); }
  async function doSave() {
    saveState.textContent = "saving…";
    try {
      await API.put("/api/documents/" + docId, { title: state.title, meta: state.meta, content: state.content });
      saveState.textContent = "saved";
    } catch (e) { saveState.textContent = "save failed"; }
  }

  // ---------- meta ----------
  function renderMeta() {
    const fields = [["subtitle", "Subtitle"], ["author", "Author"], ["version", "Version"], ["status", "Status"], ["date", "Date"]];
    metaGrid.innerHTML = "";
    fields.forEach(([k, label]) => {
      const inp = h("input", { type: "text", value: state.meta[k] || "" });
      inp.oninput = () => { state.meta[k] = inp.value; scheduleSave(); };
      metaGrid.appendChild(h("div", null, [h("label", null, [label]), inp]));
    });
  }

  // ---------- outline ----------
  function renderOutline() {
    numberPass(state.content);
    outlineEl.innerHTML = "";
    const collapseAll = h("button", { title: "Collapse all" }, ["Collapse all"]);
    const expandAll = h("button", { title: "Expand all" }, ["Expand all"]);
    collapseAll.onclick = () => { collectSectionIds(state.content, []).forEach(id => collapsed.add(id)); renderBody(); };
    expandAll.onclick = () => { collapsed.clear(); renderBody(); };
    outlineEl.appendChild(h("div", { class: "outline-head" }, [
      h("b", null, ["Outline"]),
      h("span", { class: "outline-actions" }, [collapseAll, expandAll]),
    ]));
    (function rec(items, depth) {
      items.forEach(b => {
        if (b.type !== "section") return;
        const item = h("div", { class: "outline-item", style: "padding-left:" + (6 + depth * 12) + "px" }, [
          h("span", { class: "outline-num" }, [b._num || ""]),
          h("span", null, [b.title || "Untitled"]),
        ]);
        item.onclick = () => {
          const anc = ancestorsOf(state.content, b.id, []) || [];
          let changed = false;
          anc.forEach(a => { if (collapsed.delete(a)) changed = true; });
          if (changed) renderBody();
          const t = document.getElementById("sec-" + b.id);
          if (t) t.scrollIntoView({ behavior: "smooth", block: "start" });
        };
        outlineEl.appendChild(item);
        rec(b.blocks || [], depth + 1);
      });
    })(state.content, 0);
  }
  function refreshNumbers() {
    numberPass(state.content);
    computeRefMap();
    (function rec(items) {
      items.forEach(b => { if (b.type === "section") { const s = document.getElementById("num-" + b.id); if (s) s.textContent = b._num || ""; rec(b.blocks || []); } });
    })(state.content);
    refreshAllXrefs();
    renderOutline();
  }

  // ---------- block toolbar ----------
  function toolbar(kindLabel, parentArr, idx, extra) {
    const block = parentArr[idx];
    const up = h("button", { class: "btn btn-sm btn-ghost", title: "Move up", html: "&uarr;" });
    const dn = h("button", { class: "btn btn-sm btn-ghost", title: "Move down", html: "&darr;" });
    const del = h("button", { class: "btn btn-sm btn-ghost", title: "Delete", html: "&#10005;" });
    up.onclick = () => { if (idx > 0) { [parentArr[idx - 1], parentArr[idx]] = [parentArr[idx], parentArr[idx - 1]]; renderBody(); scheduleSave(); } };
    dn.onclick = () => { if (idx < parentArr.length - 1) { [parentArr[idx + 1], parentArr[idx]] = [parentArr[idx], parentArr[idx + 1]]; renderBody(); scheduleSave(); } };
    del.onclick = () => { if (confirm("Delete this block?")) { if (block && aiFocusBlockId === block.id) clearBlockFocus(); parentArr.splice(idx, 1); renderBody(); scheduleSave(); } };
    const fb = h("button", { class: "btn btn-sm btn-ghost block-focus-btn" + (block && aiFocusBlockId === block.id ? " active" : ""),
      title: "Focus AI on this block (so it knows you're working here)",
      html: '<svg width="11" height="11" viewBox="0 0 12 12"><circle cx="6" cy="6" r="4.2" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="6" cy="6" r="1.5" fill="currentColor"/></svg>' });
    fb.onclick = (e) => { e.stopPropagation(); toggleBlockFocus(block, fb); };
    const kids = [dragHandle(block ? block.id : ""), h("span", { class: "block-kind" }, [kindLabel]), h("span", { class: "block-spacer" })];
    (extra || []).forEach(x => kids.push(x));
    kids.push(fb, up, dn, del);
    return h("div", { class: "block-bar" }, kids);
  }

  // ---------- add-block control ----------
  function addControl(parentArr, isRoot) {
    const wrap = h("div", { class: "add-block" });
    const btn = h("button", { class: "add-block-btn" }, ["+ Add content" + (isRoot ? " (start with a section)" : "")]);
    const menu = h("div", { class: "add-menu" });
    menu.style.display = "none";
    const types = [["section", "Sub-section"], ["rich_text", "Rich text"], ["image", "Image"], ["table", "Table"], ["model", "Model / diagram"]];
    types.forEach(([t, label]) => {
      const b = h("button", null, [label]);
      b.onclick = () => { addBlock(parentArr, t); menu.style.display = "none"; };
      menu.appendChild(b);
    });
    btn.onclick = () => { menu.style.display = menu.style.display === "none" ? "flex" : "none"; };
    wrap.appendChild(btn); wrap.appendChild(menu);
    return wrap;
  }
  function addBlock(parentArr, type) {
    let block = { id: uid("b"), type };
    if (type === "section") { block.title = "New section"; block.numbering = "auto"; block.blocks = []; }
    else if (type === "rich_text") block.html = "";
    else if (type === "image") { block.asset_id = null; block.caption = ""; }
    else if (type === "table") { block.columns = ["Column 1", "Column 2"]; block.rows = [["", ""], ["", ""]]; block.caption = ""; }
    else if (type === "model") { block.model_id = null; block.model_type = null; block.caption = ""; }
    parentArr.push(block);
    renderBody(); scheduleSave();
  }

  // ---------- drag & drop ----------
  function dragHandle(blockId) {
    const g = h("span", { class: "drag-handle", title: "Drag to move", draggable: "true" }, ["\u28FF"]);
    g.addEventListener("dragstart", (e) => {
      draggingId = blockId;
      if (e.dataTransfer) { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", blockId); }
      document.body.classList.add("dragging");
    });
    g.addEventListener("dragend", () => {
      draggingId = null;
      document.body.classList.remove("dragging");
      document.querySelectorAll(".drop-gap.over").forEach(x => x.classList.remove("over"));
    });
    return g;
  }
  function dropGap(parentId, index) {
    const g = h("div", { class: "drop-gap" });
    g.dataset.parent = parentId; g.dataset.index = String(index);
    g.addEventListener("dragover", (e) => {
      if (draggingId == null) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      g.classList.add("over");
    });
    g.addEventListener("dragleave", () => g.classList.remove("over"));
    g.addEventListener("drop", (e) => {
      e.preventDefault();
      g.classList.remove("over");
      const id = draggingId || (e.dataTransfer && e.dataTransfer.getData("text/plain"));
      draggingId = null;
      document.body.classList.remove("dragging");
      if (!id) return;
      if (moveBlock(state.content, id, g.dataset.parent, parseInt(g.dataset.index, 10))) {
        renderBody(); scheduleSave();
      }
    });
    return g;
  }
  function appendChildrenWithGaps(containerEl, parentArr, parentId, depth, counters) {
    parentArr.forEach((b, i) => {
      containerEl.appendChild(dropGap(parentId, i));
      containerEl.appendChild(renderBlock(b, depth, parentArr, i, counters));
    });
    containerEl.appendChild(dropGap(parentId, parentArr.length));
  }

  // ---------- body render ----------
  function renderBody() {
    numberPass(state.content);
    computeRefMap();
    bodyEl.innerHTML = "";
    const counters = { fig: 0, tbl: 0 };
    appendChildrenWithGaps(bodyEl, state.content, "", 1, counters);
    bodyEl.appendChild(addControl(state.content, true));
    renderOutline();
    refreshAllXrefs();
    if (!suppressHistory) pushState();
  }

  function renderBlock(block, depth, parentArr, idx, counters) {
    if (block.type === "section") return renderSection(block, depth, parentArr, idx, counters);
    if (block.type === "rich_text") return renderRich(block, parentArr, idx);
    if (block.type === "image") return renderImage(block, parentArr, idx, counters);
    if (block.type === "table") return renderTable(block, parentArr, idx, counters);
    if (block.type === "model") return renderModel(block, parentArr, idx, counters);
    return h("div", null, ["[unknown block]"]);
  }

  function renderSection(block, depth, parentArr, idx, counters) {
    const toggle = h("button", { class: "section-toggle", title: "Collapse / expand section",
      html: '<svg width="10" height="10" viewBox="0 0 10 10"><path d="M2 3.5L5 6.5L8 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' });
    const numSpan = h("span", { class: "section-num", id: "num-" + block.id }, [block._num || ""]);
    const titleInp = h("input", { class: "section-title-input", type: "text", value: block.title || "" });
    titleInp.oninput = () => { block.title = titleInp.value; refreshNumbers(); scheduleSave(); };
    const focusBtn = h("button", { class: "section-focus-btn" + (aiFocusSectionId === block.id ? " active" : ""),
      title: "Focus AI on this section — brainstorm, ask, or review it",
      html: '<svg width="11" height="11" viewBox="0 0 12 12"><circle cx="6" cy="6" r="4.2" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="6" cy="6" r="1.5" fill="currentColor"/></svg>' });
    focusBtn.onclick = (e) => { e.stopPropagation(); toggleSectionFocus(block, focusBtn); };
    const tools = h("span", { class: "section-tools" }, [focusBtn, sectionMoveBtns(parentArr, idx)]);
    if (block.help) {
      const hb = h("button", { class: "section-help-btn", title: "Show guidance" }, ["?"]);
      hb.onclick = (e) => { e.stopPropagation(); showHelpFor(block, true); };
      tools.insertBefore(hb, tools.firstChild);
    }
    const head = h("div", { class: "section-head" }, [dragHandle(block.id), toggle, numSpan, titleInp, tools]);
    if (block.help) head.title = plainSnippet(block.help);
    head.addEventListener("mouseenter", () => { if (!helpPinnedId) showHelpFor(block, false); });
    const children = h("div", { class: "section-children" });
    appendChildrenWithGaps(children, block.blocks, block.id, depth + 1, counters);
    children.appendChild(addControl(block.blocks, false));
    const wrap = h("div", { class: "section section-d" + Math.min(depth, 3), id: "sec-" + block.id }, [head, children]);
    if (collapsed.has(block.id)) wrap.classList.add("collapsed");
    toggle.onclick = () => {
      wrap.classList.toggle("collapsed");
      if (wrap.classList.contains("collapsed")) collapsed.add(block.id); else collapsed.delete(block.id);
    };
    return wrap;
  }
  function sectionMoveBtns(parentArr, idx) {
    const up = h("button", { class: "btn btn-sm btn-ghost", title: "Move up", html: "&uarr;" });
    const dn = h("button", { class: "btn btn-sm btn-ghost", title: "Move down", html: "&darr;" });
    const del = h("button", { class: "btn btn-sm btn-ghost", title: "Delete section", html: "&#10005;" });
    up.onclick = () => { if (idx > 0) { [parentArr[idx - 1], parentArr[idx]] = [parentArr[idx], parentArr[idx - 1]]; renderBody(); scheduleSave(); } };
    dn.onclick = () => { if (idx < parentArr.length - 1) { [parentArr[idx + 1], parentArr[idx]] = [parentArr[idx], parentArr[idx + 1]]; renderBody(); scheduleSave(); } };
    del.onclick = () => { if (confirm("Delete this section and everything in it?")) { parentArr.splice(idx, 1); renderBody(); scheduleSave(); } };
    const span = document.createDocumentFragment(); span.appendChild(up); span.appendChild(dn); span.appendChild(del);
    return span;
  }

  function renderRich(block, parentArr, idx) {
    const rt = makeRichText(block.html || "", (html) => { block.html = html; scheduleSave(); }, (insert) => openRefPicker(insert));
    return h("div", { class: "block" }, [toolbar("Rich text", parentArr, idx), rt]);
  }

  function renderImage(block, parentArr, idx, counters) {
    counters.fig++;
    const fign = counters.fig;
    let inner;
    if (block.asset_id) {
      const img = h("img", { class: "img-preview", src: "/api/assets/" + block.asset_id });
      inner = img;
    } else {
      const drop = h("div", { class: "img-drop" }, ["Click to upload an image"]);
      const file = h("input", { type: "file", accept: "image/*", style: "display:none" });
      drop.onclick = () => file.click();
      file.onchange = async () => {
        if (!file.files[0]) return;
        const fd = new FormData(); fd.append("file", file.files[0]);
        const r = await fetch("/api/projects/" + projectId + "/images", { method: "POST", body: fd });
        const d = await r.json(); block.asset_id = d.id; renderBody(); scheduleSave();
      };
      inner = h("div", null, [drop, file]);
    }
    const cap = h("input", { class: "caption-input", type: "text", value: block.caption || "", placeholder: "Caption (optional)" });
    cap.oninput = () => { block.caption = cap.value; scheduleSave(); };
    return h("div", { class: "block", id: "fig-" + block.id }, [toolbar("Image · Figure " + fign, parentArr, idx), inner, cap]);
  }

  // An auto-growing, wrapping table cell. Unlike <input>, a <textarea> wraps long
  // text; we grow its height to fit so the full cell content is always visible.
  function autoCell(initial, onChange) {
    const ta = h("textarea", { class: "tbl-cell", rows: "1", spellcheck: "false" });
    ta.value = initial != null ? initial : "";
    const grow = () => { ta.style.height = "auto"; ta.style.height = ta.scrollHeight + "px"; };
    ta.addEventListener("input", () => { onChange(ta.value); grow(); });
    requestAnimationFrame(grow);   // size once it is in the DOM (scrollHeight needs layout)
    return ta;
  }

  function renderTable(block, parentArr, idx, counters) {
    counters.tbl++;
    const tableEl = h("table");
    const thead = h("tr");
    block.columns.forEach((c, ci) => {
      const cell = autoCell(c, (v) => { block.columns[ci] = v; scheduleSave(); });
      thead.appendChild(h("th", null, [cell]));
    });
    tableEl.appendChild(thead);
    block.rows.forEach((row, ri) => {
      const tr = h("tr");
      block.columns.forEach((_, ci) => {
        const cell = autoCell(row[ci], (v) => { block.rows[ri][ci] = v; scheduleSave(); });
        tr.appendChild(h("td", null, [cell]));
      });
      tableEl.appendChild(tr);
    });
    const addRow = h("button", { class: "btn btn-sm" }, ["+ Row"]);
    const addCol = h("button", { class: "btn btn-sm" }, ["+ Column"]);
    const delRow = h("button", { class: "btn btn-sm btn-ghost" }, ["− Row"]);
    const delCol = h("button", { class: "btn btn-sm btn-ghost" }, ["− Column"]);
    addRow.onclick = () => { block.rows.push(block.columns.map(() => "")); renderBody(); scheduleSave(); };
    addCol.onclick = () => { block.columns.push("Column " + (block.columns.length + 1)); block.rows.forEach(r => r.push("")); renderBody(); scheduleSave(); };
    delRow.onclick = () => { if (block.rows.length > 1) { block.rows.pop(); renderBody(); scheduleSave(); } };
    delCol.onclick = () => { if (block.columns.length > 1) { block.columns.pop(); block.rows.forEach(r => r.pop()); renderBody(); scheduleSave(); } };
    const cap = h("input", { class: "caption-input", type: "text", value: block.caption || "", placeholder: "Caption (optional)" });
    cap.oninput = () => { block.caption = cap.value; scheduleSave(); };
    return h("div", { class: "block", id: "tbl-" + block.id }, [
      toolbar("Table " + counters.tbl, parentArr, idx),
      h("div", { class: "tbl-editor" }, [tableEl]),
      h("div", { class: "tbl-controls" }, [addRow, addCol, delRow, delCol]),
      cap,
    ]);
  }

  function renderModel(block, parentArr, idx, counters) {
    counters.fig++;
    const fign = counters.fig;
    let inner;
    if (block.model_id) {
      const prev = h("div", { class: "model-preview" }, [h("div", { class: "model-empty" }, ["Loading model…"])]);
      prev.onclick = () => openModel(block);
      loadModelSvg(block.model_id, prev);
      inner = prev;
    } else {
      const chooser = h("div", { class: "add-menu" });
      window.MODEL_TYPE_LIST.forEach(t => {
        const b = h("button", null, [t.label]);
        b.onclick = () => { block.model_type = t.id; openModel(block); };
        chooser.appendChild(b);
      });
      inner = h("div", { class: "model-preview" }, [h("div", { class: "model-empty" }, ["Choose a model type:"]), chooser]);
    }
    const cap = h("input", { class: "caption-input", type: "text", value: block.caption || "", placeholder: "Caption (optional)" });
    cap.oninput = () => { block.caption = cap.value; scheduleSave(); };
    return h("div", { class: "block", id: "fig-" + block.id, "data-model-block": block.id }, [toolbar("Model · Figure " + fign, parentArr, idx), inner, cap]);
  }

  function loadModelSvg(mid, container) {
    if (svgCache[mid]) { container.innerHTML = svgCache[mid]; return; }
    fetch("/api/models/" + mid + "/svg").then(r => r.text()).then(svg => {
      svgCache[mid] = svg; container.innerHTML = svg;
    }).catch(() => { container.innerHTML = '<div class="model-empty">Could not load preview.</div>'; });
  }

  // ---------- model modal ----------
  const modal = document.getElementById("modal");
  const modalBody = document.getElementById("modalBody");
  const modalTitle = document.getElementById("modalTitle");
  let controller = null, editingBlock = null, nameInput = null;

  function modelOriginContext(block, title) {
    const section = findParentSection(state.content, block.id, null);
    return {
      projectId, projectName: (document.getElementById("crumbProject").textContent || "").trim(),
      documentId: docId, documentTitle: state.title || "",
      sectionId: section ? section.id : null,
      sectionNumber: section ? (section._num || "") : "",
      sectionTitle: section ? (section.title || "") : "",
      contentBlockId: block.id, contentBlockAnchor: "fig-" + block.id,
      modelId: block.model_id || null, modelType: block.model_type,
      modelTitle: title || ""
    };
  }

  function modelHostBridge(block, title) {
    const context = modelOriginContext(block, title);
    return window.ModelPluginHost.createBridge({
      context,
      actions: {
        requestSave: () => saveCurrentModel(),
        requestClose: () => requestModelClose(false),
        returnToOrigin: () => requestModelClose(true, context.contentBlockAnchor),
        toast
      },
      ai: {
        run: async (skill, message, modelText) => {
          try {
            return await API.post("/api/ai/ask", {
              skill, message: (message || "").trim(),
              project_id: projectId, document_id: docId,
              section_id: context.sectionId, block_id: context.contentBlockId,
              model_type: block.model_type, model_text: modelText || ""
            });
          } catch (e) { return { status: "error", answer: "The AI request failed." }; }
        },
        history: async (scope, limit) => {
          if (!docId) return [];
          const requested = Math.max(1, Math.min(Number(limit) || 12, 200));
          const response = await API.get("/api/ai/thread/th_" + docId + "?limit=" + (scope === "process" ? 200 : requested));
          let turns = (response && response.turns) || [];
          if (scope === "process") turns = turns.filter(turn => turn.focus_block_id === context.contentBlockId);
          return turns.slice(-requested);
        },
        feedback: (interactionId, verdict, kept) => sendFeedback(interactionId, verdict, kept)
      },
      services: {
        layoutCanvas: (spec) => window.layoutCanvas ? window.layoutCanvas(spec, {}) : spec
      }
    });
  }

  async function openModel(block) {
    editingBlock = block;
    const type = block.model_type;
    const plugin = window.ModelPluginKernel.get(type);
    if (!plugin) { toast("Unknown model type"); return; }
    modalTitle.textContent = plugin.label;
    let spec, title = "";
    if (block.model_id) {
      const m = await API.get("/api/models/" + block.model_id);
      spec = m.spec; title = window.ModelPluginHost.resolveTitle(plugin, block, m);
    } else {
      spec = plugin.createEmpty();
      title = window.ModelPluginHost.resolveTitle(plugin, block, null);
    }
    modalBody.innerHTML = "";
    let host;
    if (plugin.shellMode === "full") {
      nameInput = null;
      host = h("div", { style: "width:100%;height:100%;overflow:hidden;min-height:0" });
      modalBody.appendChild(host);
    } else {
      const col = h("div", { style: "display:flex;flex-direction:column;height:100%" });
      const bar = h("div", { style: "padding:8px 14px;border-bottom:1px solid var(--line);background:var(--surface)" }, [
        h("label", { style: "font-size:11px;color:var(--ink-soft);margin-right:8px" }, ["Model name"]),
      ]);
      nameInput = h("input", { type: "text", value: title, placeholder: plugin.label, style: "width:320px;padding:5px 8px;border:1px solid var(--line);border-radius:6px;background:var(--bg)" });
      bar.appendChild(nameInput);
      host = h("div", { style: "flex:1;overflow:hidden;min-height:0" });
      col.appendChild(bar);
      if (plugin.ai && aiStatus && aiStatus.ai_enabled && aiStatus.configured) {
        const row = h("div", { style: "flex:1;display:flex;overflow:hidden;min-height:0" });
        row.appendChild(host);
        row.appendChild(buildModelAiPanel(block, plugin));
        col.appendChild(row);
      } else col.appendChild(host);
      modalBody.appendChild(col);
    }
    modal.classList.toggle("plugin-full-shell", plugin.shellMode === "full");
    modal.hidden = false;
    try { controller = window.ModelPluginKernel.mount(plugin, host, spec, modelHostBridge(block, title)); }
    catch (e) {
      modal.classList.remove("plugin-full-shell");
      host.innerHTML = '<div class="mm-error" style="margin:20px">Could not start this model editor.</div>';
      toast("Could not initialize the model editor"); return;
    }
    controller.ready.catch(() => toast("Could not initialize the model editor"));
  }

  function closeModal() {
    const active = controller;
    controller = null; editingBlock = null;
    modal.classList.remove("plugin-full-shell"); modal.hidden = true;
    if (active) active.destroy().catch(() => {});
  }
  async function requestModelClose(returnToOrigin, anchor) {
    let dirty = false;
    try { dirty = !!(controller && await controller.isDirty()); } catch (e) { dirty = false; }
    if (dirty && !confirm("Discard unsaved model changes?")) return false;
    if (editingBlock && !editingBlock.model_id) { editingBlock.model_type = null; renderBody(); }
    closeModal();
    if (returnToOrigin && anchor) {
      if (location.hash === "#" + anchor) handleHash(); else location.hash = anchor;
    }
    return true;
  }
  document.getElementById("modalCancel").onclick = () => requestModelClose(false);
  async function saveCurrentModel() {
    if (!controller || !editingBlock) return;
    let editorState;
    try { await controller.ready; editorState = await controller.getState(); }
    catch (e) { toast("Could not read the model editor state"); return; }
    const spec = editorState.spec;
    const svg = editorState.preview || "";
    if (!svg) { toast("Nothing to save yet (check the diagram for errors)"); return; }
    let png = null;
    try { png = await window.svgToPng(svg); } catch (e) { png = null; }
    const title = editorState.title || (nameInput && nameInput.value) || "";
    const plugin = window.ModelPluginKernel.get(editingBlock.model_type);
    const payload = { model_type: editingBlock.model_type, title, spec, svg, png };
    try {
      if (editingBlock.model_id) {
        await API.put("/api/models/" + editingBlock.model_id, payload);
      } else {
        const r = await API.post("/api/projects/" + projectId + "/models", payload);
        editingBlock.model_id = r.id;
      }
      window.ModelPluginHost.applyTitle(plugin, editingBlock, title);
      await controller.markSaved();
      svgCache[editingBlock.model_id] = svg;
      closeModal(); renderBody(); scheduleSave(); toast("Model saved");
    } catch (e) { toast("Could not save model"); }
  }
  document.getElementById("modalSave").onclick = saveCurrentModel;

  // ---------- AI inside the model editor (per-plugin skill pack) ----------
  function modelSpecToText(spec) {
    if (!spec) return "";
    if (typeof spec.code === "string") return spec.code;        // Mermaid family
    if (Array.isArray(spec.nodes)) return canvasSpecToText(spec); // Canvas family (semantics only)
    if (typeof spec.xml === "string") return window.bpmnXmlToText ? window.bpmnXmlToText(spec.xml) : ""; // BPMN
    try { return JSON.stringify(spec); } catch (e) { return ""; }
  }
  function canvasSpecToText(spec) {
    const nodes = (spec.nodes || []).filter(n => n.type !== "container");
    const id2title = {}; nodes.forEach(n => { id2title[n.id] = n.title || n.id; });
    const lines = [];
    if (nodes.length) {
      lines.push("Components:");
      nodes.forEach(n => {
        let s = "- " + (n.title || n.id);
        if (n.subtitle) s += " (" + n.subtitle + ")";
        if (n.group) s += " [in " + n.group + "]";
        lines.push(s);
      });
    }
    const edges = spec.edges || [];
    if (edges.length) {
      lines.push("Connections:");
      edges.forEach(ed => {
        let s = "- " + (id2title[ed.from] || ed.from) + " -> " + (id2title[ed.to] || ed.to);
        if (ed.label) s += ": " + ed.label;
        if (ed.style === "dashed") s += " (dashed)";
        lines.push(s);
      });
    }
    return lines.join("\n");
  }
  function aiThumbs(bar, iid) {
    const up = h("button", { class: "btn btn-sm", title: "Helpful" }, ["👍"]);
    const dn = h("button", { class: "btn btn-sm", title: "Not helpful" }, ["👎"]);
    up.onclick = () => { sendFeedback(iid, "rated_up"); up.disabled = dn.disabled = true; };
    dn.onclick = () => { sendFeedback(iid, "rated_down"); up.disabled = dn.disabled = true; };
    bar.appendChild(up); bar.appendChild(dn);
  }
  function buildModelAiPanel(block, plugin) {
    const panel = h("div", { class: "model-ai" });
    panel.appendChild(h("div", { class: "model-ai-head" }, ["AI assistant"]));
    const prompt = h("textarea", { class: "model-ai-input",
      placeholder: "Describe a change, e.g. add a cache between App and DB" });
    panel.appendChild(prompt);
    const actions = h("div", { class: "model-ai-actions" });
    const result = h("div", { class: "model-ai-result", hidden: true });
    (plugin.ai.skills || []).forEach((skill) => {
      const b = h("button", { class: "btn btn-sm" + (skill.kind === "model" ? " btn-primary" : "") }, [skill.label]);
      b.onclick = () => runModelAI(block, plugin, skill, prompt, result, actions);
      actions.appendChild(b);
    });
    panel.appendChild(actions);
    panel.appendChild(result);
    return panel;
  }
  async function runModelAI(block, plugin, skill, promptEl, resultEl, actionsEl) {
    const btns = actionsEl.querySelectorAll("button");
    btns.forEach((b) => { b.disabled = true; });
    resultEl.hidden = false; resultEl.innerHTML = "";
    resultEl.appendChild(h("div", { class: "ai-loading" }, ["Thinking…"]));
    let r;
    try {
      const section = findParentSection(state.content, block.id, null);
      const spec = (controller && controller.getSpec) ? await controller.getSpec() : null;
      r = await API.post("/api/ai/ask", {
        skill: skill.id, message: (promptEl.value || "").trim(),
        project_id: projectId, document_id: docId,
        section_id: section ? section.id : null,
        model_type: block.model_type, model_text: modelSpecToText(spec),
      });
    } catch (e) {
      resultEl.innerHTML = ""; resultEl.appendChild(h("div", { class: "ai-error" }, ["Request failed."]));
      btns.forEach((b) => { b.disabled = false; }); return;
    }
    btns.forEach((b) => { b.disabled = false; });
    resultEl.innerHTML = "";
    if (!r || r.status !== "ok") {
      resultEl.appendChild(h("div", { class: "ai-error" }, [(r && r.answer) || "The AI could not complete that."]));
      return;
    }
    if (skill.kind === "model" && r.model_proposal && r.model_proposal.spec) {
      const spec = r.model_proposal.spec;
      resultEl.appendChild(h("div", { class: "model-ai-cap" }, [r.answer || "Proposed diagram"]));
      const preview = h("div", { class: "model-ai-preview" });
      resultEl.appendChild(preview);
      let rendered = true;
      try { await plugin.ai.renderProposal(spec, preview); }
      catch (err) {
        rendered = false; preview.remove();
        resultEl.appendChild(h("div", { class: "ai-error" },
          ["Couldn't render the proposed diagram: " + ((err && err.message) || err) + ". Not applying."]));
      }
      const bar = h("div", { class: "ai-fb" });
      if (rendered) {
        const apply = h("button", { class: "btn btn-sm btn-primary" }, ["Apply to editor"]);
        apply.onclick = () => {
          plugin.ai.apply(controller, spec);
          sendFeedback(r.interaction_id, "accepted", modelSpecToText(spec));
          bar.remove(); toast("Applied — review it, then Save");
        };
        bar.appendChild(apply);
      }
      aiThumbs(bar, r.interaction_id);
      resultEl.appendChild(bar);
    } else {
      const ans = h("div", { class: "ai-answer" }); ans.textContent = r.answer || "";
      resultEl.appendChild(ans);
      const bar = h("div", { class: "ai-fb" }); aiThumbs(bar, r.interaction_id); resultEl.appendChild(bar);
    }
  }

  // ---------- cross-reference picker ----------
  async function openRefPicker(insert) {
    computeRefMap();
    let dlg;
    const body = document.createElement("div");
    const secs = [], figs = [], tbls = [];
    (function rec(items) {
      items.forEach(b => {
        const r = refMap[b.id] || {};
        if (b.type === "section") { secs.push({ id: b.id, label: r.label || b.title, title: b.title || "" }); rec(b.blocks || []); }
        else if (b.type === "image" || b.type === "model") { figs.push({ id: b.id, label: r.label, title: b.caption || "" }); }
        else if (b.type === "table") { tbls.push({ id: b.id, label: r.label, title: b.caption || "" }); }
      });
    })(state.content);
    function group(title, arr, kind) {
      if (!arr.length) return;
      body.appendChild(h("div", { class: "ref-group" }, [title]));
      const list = h("div", { class: "ref-list" });
      arr.forEach(item => {
        const row = h("div", { class: "ref-row" }, [h("span", { class: "ref-n" }, [item.label || ""]), h("span", null, [item.title || ""])]);
        row.onclick = () => { insert(chipHTML(item.id, kind, "", refMap[item.id] ? refMap[item.id].label : item.label)); dlg.close(); };
        list.appendChild(row);
      });
      body.appendChild(list);
    }
    group("Sections", secs, "section");
    group("Figures", figs, "figure");
    group("Tables", tbls, "table");
    let docs = [];
    try { docs = (await API.get("/api/projects/" + projectId + "/documents")).filter(d => d.id !== docId); } catch (e) { docs = []; }
    if (docs.length) {
      body.appendChild(h("div", { class: "ref-group" }, ["Other documents"]));
      const list = h("div", { class: "ref-list" });
      docs.forEach(d => {
        const row = h("div", { class: "ref-row" }, [h("span", { class: "ref-n" }, ["Doc"]), h("span", null, [d.title])]);
        row.onclick = () => { insert(chipHTML(d.id, "document", d.id, d.title)); dlg.close(); };
        list.appendChild(row);
      });
      body.appendChild(list);
    }
    if (!secs.length && !figs.length && !tbls.length && !docs.length)
      body.appendChild(h("div", { class: "sr-empty" }, ["Nothing to reference yet — add sections, figures, or tables first."]));
    dlg = dialog("Insert cross-reference", body, []);
  }

  // ---------- tags ----------
  function renderDocTags() {
    const c = document.getElementById("docTags"); c.innerHTML = "";
    docTags.forEach(t => c.appendChild(h("span", { class: "tag-chip readonly" }, [t])));
    const edit = h("button", { class: "btn btn-sm btn-ghost" }, [docTags.length ? "edit tags" : "+ add tags"]);
    edit.onclick = openTagsEditor; c.appendChild(edit);
  }
  async function openTagsEditor() {
    let all = []; try { all = await API.get("/api/tags"); } catch (e) { all = []; }
    let working = docTags.slice();
    const body = document.createElement("div");
    const chips = h("div", { class: "doc-tags" });
    function paint() {
      chips.innerHTML = "";
      working.forEach((t, i) => {
        const chip = h("span", { class: "tag-chip" }, [t]);
        const x = h("button", null, ["×"]); x.onclick = () => { working.splice(i, 1); paint(); };
        chip.appendChild(x); chips.appendChild(chip);
      });
      if (!working.length) chips.appendChild(h("span", { class: "sr-empty" }, ["No tags yet."]));
    }
    paint();
    const dl = h("datalist", { id: "tagOptions" }); all.forEach(t => dl.appendChild(h("option", { value: t.name })));
    const input = h("input", { type: "text", placeholder: "Add a tag…", list: "tagOptions" });
    const add = h("button", { class: "btn btn-sm" }, ["Add"]);
    function commit() { const v = input.value.trim(); if (v && !working.includes(v)) { working.push(v); paint(); } input.value = ""; input.focus(); }
    add.onclick = commit; input.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } };
    body.appendChild(chips); body.appendChild(dl);
    body.appendChild(h("div", { class: "tag-input-row" }, [input, add]));
    dialog("Tags", body, [
      { label: "Cancel", onClick: (c) => c() },
      { label: "Save", primary: true, onClick: async (c) => {
        await API.put("/api/documents/" + docId + "/tags", { tags: working });
        docTags = working.slice(); renderDocTags(); c(); toast("Tags updated");
      } },
    ]);
  }

  // ---------- versions / history ----------
  async function saveVersion() {
    const label = prompt("Version label (optional)", "");
    if (label === null) return false;
    await doSave();
    await API.post("/api/documents/" + docId + "/versions", { label: label || "" });
    toast("Version saved"); return true;
  }
  function flattenBlocks(content) { const out = []; (function rec(items) { items.forEach(b => { out.push(b); if (b.type === "section") rec(b.blocks || []); }); })(content); return out; }
  function comparable(b) {
    const o = { type: b.type };
    ["title", "html", "caption", "numbering", "model_id", "asset_id"].forEach(k => { if (b[k] !== undefined) o[k] = b[k]; });
    if (b.type === "table") { o.columns = b.columns; o.rows = b.rows; }
    return JSON.stringify(o);
  }
  function describe(b) {
    if (b.type === "section") return "Section: " + (b.title || "Untitled");
    if (b.type === "rich_text") return "Text: " + (b.html || "").replace(/<[^>]+>/g, "").slice(0, 50);
    if (b.type === "table") return "Table: " + (b.caption || "(untitled)");
    if (b.type === "image") return "Image: " + (b.caption || "(untitled)");
    if (b.type === "model") return "Model: " + (b.caption || "(untitled)");
    return b.type;
  }
  async function compareVersion(vid) {
    const v = await API.get("/api/versions/" + vid);
    const cur = flattenBlocks(state.content), old = flattenBlocks(v.content || []);
    const oldMap = {}; old.forEach(b => oldMap[b.id] = b);
    const curMap = {}; cur.forEach(b => curMap[b.id] = b);
    const lines = [];
    cur.forEach(b => { if (!oldMap[b.id]) lines.push(["add", describe(b)]); else if (comparable(b) !== comparable(oldMap[b.id])) lines.push(["mod", describe(b)]); });
    old.forEach(b => { if (!curMap[b.id]) lines.push(["del", describe(b)]); });
    const body = document.createElement("div");
    if (!lines.length) body.appendChild(h("div", { class: "sr-empty" }, ["No structural differences from the current document."]));
    lines.forEach(([k, txt]) => {
      const cls = k === "add" ? "diff-add" : k === "del" ? "diff-del" : "diff-mod";
      const pre = k === "add" ? "+ " : k === "del" ? "− " : "~ ";
      body.appendChild(h("div", { class: "diff-line " + cls }, [pre + txt]));
    });
    dialog("Changes vs current", body, [{ label: "Close", onClick: (c) => c() }]);
  }
  async function openHistory() {
    let dlg;
    const versions = await API.get("/api/documents/" + docId + "/versions");
    const body = document.createElement("div");
    const saveBtn = h("button", { class: "btn btn-sm btn-primary" }, ["Save current as a version"]);
    saveBtn.onclick = async () => { if (await saveVersion()) { dlg.close(); openHistory(); } };
    body.appendChild(h("div", { style: "margin-bottom:12px" }, [saveBtn]));
    if (!versions.length) body.appendChild(h("div", { class: "sr-empty" }, ["No versions saved yet."]));
    const list = h("div", { class: "ver-list" });
    versions.forEach(v => {
      const meta = h("div", { class: "ver-meta" }, [
        h("b", null, [v.label || "(untitled)"]),
        h("div", { class: "ver-sub" }, [new Date(v.created_at * 1000).toLocaleString() + " · " + (v.title || "")]),
      ]);
      const cmp = h("button", { class: "btn btn-sm btn-ghost" }, ["Compare"]);
      const res = h("button", { class: "btn btn-sm" }, ["Restore"]);
      const del = h("button", { class: "btn btn-sm btn-ghost", title: "Delete", html: "&#10005;" });
      cmp.onclick = () => compareVersion(v.id);
      res.onclick = async () => { if (confirm("Restore this version? The current state is snapshotted first.")) { await API.post("/api/documents/" + docId + "/restore/" + v.id, {}); await reload(); dlg.close(); toast("Restored"); } };
      del.onclick = async () => { if (confirm("Delete this version?")) { await API.del("/api/versions/" + v.id); dlg.close(); openHistory(); } };
      list.appendChild(h("div", { class: "ver-row" }, [meta, h("span", { class: "ver-badge" }, [v.kind]), cmp, res, del]));
    });
    body.appendChild(list);
    dlg = dialog("Version history", body, []);
  }

  // ---------- help sidebar ----------
  function plainSnippet(html) {
    const tmp = document.createElement("div"); tmp.innerHTML = html || "";
    const t = (tmp.textContent || "").replace(/\s+/g, " ").trim();
    return t.length > 180 ? t.slice(0, 180) + "…" : t;
  }
  let aiCtxBlock = null;
  function showHelpFor(block, pin) {
    aiCtxBlock = block;
    if (pin) helpPinnedId = block.id;
    helpBody.innerHTML = '<div class="help-section-title"></div>';
    helpBody.firstChild.textContent = block.title || "Section";
    helpBody.insertAdjacentHTML("beforeend",
      block.help || '<p class="help-empty">No guidance was provided for this section in the template.</p>');
    helpPin.hidden = !helpPinnedId;
  }
  function clearHelpPin() { helpPinnedId = null; helpPin.hidden = true; }
  helpPin.onclick = clearHelpPin;

  // ---------- Ask AI (human-in-the-loop) ----------
  const aiQ = document.getElementById("aiQuestion");
  const aiResult = document.getElementById("aiResult");
  const aiNote = document.getElementById("aiNote");
  const aiBtns = ["aiAsk", "aiBrainstorm", "aiReview", "aiReviewDoc", "aiTable"]
    .map((id) => document.getElementById(id)).filter(Boolean);
  let aiStatus = null;

  async function loadAiStatus() {
    try { aiStatus = await API.get("/api/ai/status"); }
    catch (e) { aiStatus = { ai_enabled: false }; }
    if (!aiStatus.ai_enabled) {
      aiNote.textContent = "AI features are turned off in the configuration.";
      aiBtns.forEach((b) => { b.disabled = true; });
      return;
    }
    if (!aiStatus.configured) {
      aiNote.textContent = "Set OPENAI_API_KEY to enable " + aiStatus.model + ".";
    } else {
      aiNote.textContent = "Model: " + aiStatus.model + " · $" +
        (aiStatus.today_cost_usd || 0).toFixed(2) + " today / $" +
        (aiStatus.daily_cost_cap_usd || 0).toFixed(2) + " cap";
    }
  }

  function sendFeedback(iid, verdict, keptText) {
    if (!iid) return;
    API.post("/api/ai/feedback", { interaction_id: iid, verdict, kept_text: keptText || "" }).catch(() => {});
  }
  // Minimal, safe Markdown → HTML for AI output. Escapes first (no raw HTML gets
  // through), then renders bold, italics, inline code, links, bulleted/numbered
  // lists, headings and paragraphs — so chat shows formatting, not literal "**".
  function mdInline(s) {
    return s
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/__([^_]+)__/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
               '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  }
  function mdToHtml(text) {
    const lines = String(text == null ? "" : text).replace(/\r\n?/g, "\n").split("\n");
    const out = []; let para = [];
    const flush = () => { if (para.length) { out.push("<p>" + para.map((l) => mdInline(esc(l))).join("<br>") + "</p>"); para = []; } };
    for (let i = 0; i < lines.length;) {
      const line = lines[i];
      const head = /^(#{1,4})\s+(.*)$/.exec(line);
      const isUl = /^\s*[-*+]\s+/.test(line);
      const isOl = /^\s*\d+[.)]\s+/.test(line);
      if (head) { flush(); const lvl = Math.min(6, head[1].length + 2); out.push("<h" + lvl + ">" + mdInline(esc(head[2])) + "</h" + lvl + ">"); i++; continue; }
      if (isUl || isOl) {
        flush();
        const tag = isUl ? "ul" : "ol";
        const re = isUl ? /^\s*[-*+]\s+(.*)$/ : /^\s*\d+[.)]\s+(.*)$/;
        const items = [];
        while (i < lines.length) {
          const m = re.exec(lines[i]);
          if (!m) break;
          items.push("<li>" + mdInline(esc(m[1])) + "</li>");
          i++;
        }
        out.push("<" + tag + ">" + items.join("") + "</" + tag + ">");
        continue;
      }
      if (line.trim() === "") { flush(); i++; continue; }
      para.push(line); i++;
    }
    flush();
    return out.join("");
  }
  function aiTextHtml(t) { return mdToHtml(t); }

  // Render a proposed table (shared by the live preview and the chat history).
  function aiTablePreview(table) {
    const wrap = h("div", { class: "ai-answer" });
    const cols = table.columns || [];
    const rows = table.rows || [];
    wrap.appendChild(h("div", { class: "ai-table-cap" },
      ["Proposed table · " + cols.length + " column" + (cols.length === 1 ? "" : "s") +
       " × " + rows.length + " row" + (rows.length === 1 ? "" : "s")]));
    const tbl = h("table", { class: "ai-preview-table" });
    const thead = h("thead"); const htr = h("tr");
    cols.forEach((c) => htr.appendChild(h("th", null, [c])));
    thead.appendChild(htr); tbl.appendChild(thead);
    const tbody = h("tbody");
    rows.forEach((row) => {
      const tr = h("tr");
      for (let i = 0; i < cols.length; i++) tr.appendChild(h("td", null, [(row && row[i]) || ""]));
      tbody.appendChild(tr);
    });
    tbl.appendChild(tbody); wrap.appendChild(tbl);
    return wrap;
  }

  // Render the full proposed content so the user can review BEFORE choosing an action.
  function aiPreview(r) {
    if (r.kind === "table" && r.table) return aiTablePreview(r.table);
    const ans = h("div", { class: "ai-answer ai-md" }); ans.innerHTML = mdToHtml(r.answer || "");
    return ans;
  }

  function aiInsertBar(r, skill, section) {
    const bar = h("div", { class: "ai-fb" });
    const insertable = (skill === "answer" || skill === "generate_table");
    const isTable = r.kind === "table" && !!r.table;
    const answerText = r.answer || "";
    const newTextBlock = () => ({ id: uid("b"), type: "rich_text", html: aiTextHtml(answerText) });
    const newTableBlock = () => Object.assign({}, r.table, { id: uid("b") });
    const newAnswerBlock = () => (isTable ? newTableBlock() : newTextBlock());
    const keptDesc = isTable ? ("table:" + r.table.columns.join(",")) : answerText;

    function commit(fn, msg) {
      fn(); sendFeedback(r.interaction_id, "accepted", keptDesc);
      renderBody(); scheduleSave(); bar.remove(); toast(msg);
    }
    function addBtn(label, fn, msg, primary) {
      const b = h("button", { class: "btn btn-sm" + (primary ? " btn-primary" : "") }, [label]);
      b.onclick = () => commit(fn, msg);
      bar.appendChild(b);
    }

    if (insertable) {
      // resolve the focused block/section by id against the CURRENT tree (robust to re-renders)
      const fs = aiFocusBlockId ? findParentSection(state.content, aiFocusBlockId, null) : null;
      const fb = (fs && Array.isArray(fs.blocks)) ? fs.blocks.find((b) => b.id === aiFocusBlockId) : null;
      if (fb && fs) {
        const at = () => fs.blocks.findIndex((b) => b.id === aiFocusBlockId);
        // Above/Below add a sibling of the answer's natural type (never converts the focused block).
        addBtn("Insert above", () => fs.blocks.splice(at(), 0, newAnswerBlock()), "Inserted above");
        addBtn("Insert below", () => fs.blocks.splice(at() + 1, 0, newAnswerBlock()), "Inserted below");
        // Replace / Insert-into preserve the focused block's TYPE.
        if (fb.type === "rich_text" && !isTable) {
          addBtn("Insert into", () => { fb.html = (fb.html || "") + aiTextHtml(answerText); }, "Added to this block");
          addBtn("Replace", () => { fb.html = aiTextHtml(answerText); }, "Replaced this block", true);
        } else if (fb.type === "table" && isTable) {
          addBtn("Replace", () => { const t = newTableBlock(); t.id = fb.id; fs.blocks.splice(at(), 1, t); }, "Replaced this table", true);
        } else if (fb.type === "image" || fb.type === "model") {
          addBtn("Set caption", () => { fb.caption = answerText; }, "Caption updated", true);
          addBtn("Append to caption", () => { fb.caption = (fb.caption ? fb.caption + " " : "") + answerText; }, "Caption updated");
        }
        // else: answer/type mismatch — only Above/Below, which keeps the focused block's type intact.
      } else if (section) {
        addBtn("Insert as draft", () => { (section.blocks || (section.blocks = [])).push(newAnswerBlock()); }, "Inserted", true);
      }
    }

    const up = h("button", { class: "btn btn-sm", title: "Helpful" }, ["👍"]);
    const dn = h("button", { class: "btn btn-sm", title: "Not helpful" }, ["👎"]);
    up.onclick = () => { sendFeedback(r.interaction_id, "rated_up"); up.disabled = dn.disabled = true; };
    dn.onclick = () => { sendFeedback(r.interaction_id, "rated_down"); up.disabled = dn.disabled = true; };
    bar.appendChild(up); bar.appendChild(dn);
    return bar;
  }

  // ---------- AI focus (section-level and block-level) ----------
  function findParentSection(items, blockId, parentSection) {
    for (const b of items) {
      if (b.type === "section") {
        const hit = findParentSection(b.blocks || [], blockId, b);
        if (hit) return hit;
      } else if (b.id === blockId) {
        return parentSection || null;
      }
    }
    return null;
  }
  function sectionLabel(s) {
    return ((s._num ? s._num + " " : "") + (s.title || "")).trim() || "section";
  }
  // The section the AI should target: a focused block's parent, else a section
  // focused on its own, else nothing (callers fall back to the hovered/pinned section).
  function focusedSection() {
    if (aiFocusBlock && aiFocusSection) return aiFocusSection;
    if (aiFocusSectionId) return findSectionById(state.content, aiFocusSectionId);
    return null;
  }
  function blockKindLabel(b) {
    return ({ rich_text: "Rich text", table: "Table", model: "Diagram", image: "Image" })[b && b.type] || "Block";
  }
  function toggleBlockFocus(block, btn) {
    if (!block) return;
    if (aiFocusBlockId === block.id) { clearBlockFocus(); return; }
    if (aiFocusSectionId) clearSectionFocus();   // block focus supersedes section focus
    document.querySelectorAll(".block-focus-btn.active").forEach((b) => b.classList.remove("active"));
    aiFocusBlock = block; aiFocusBlockId = block.id;
    aiFocusSection = findParentSection(state.content, block.id, null);
    if (btn) btn.classList.add("active");
    if (aiFocusSection) showHelpFor(aiFocusSection, true);
    updateAiFocus();
  }
  function clearBlockFocus() {
    aiFocusBlock = aiFocusBlockId = aiFocusSection = null;
    document.querySelectorAll(".block-focus-btn.active").forEach((b) => b.classList.remove("active"));
    updateAiFocus();
  }
  function toggleSectionFocus(section, btn) {
    if (!section) return;
    if (aiFocusSectionId === section.id && !aiFocusBlock) { clearSectionFocus(); return; }
    if (aiFocusBlockId) clearBlockFocus();       // section focus supersedes block focus
    aiFocusSectionId = section.id;
    document.querySelectorAll(".section-focus-btn.active").forEach((b) => b.classList.remove("active"));
    if (btn) btn.classList.add("active");
    showHelpFor(section, true);                  // pin guidance to this section
    updateAiFocus();
  }
  function clearSectionFocus() {
    aiFocusSectionId = null;
    document.querySelectorAll(".section-focus-btn.active").forEach((b) => b.classList.remove("active"));
    updateAiFocus();
  }
  function updateAiFocus() {
    const el = document.getElementById("aiFocus");
    if (!el) return;
    el.innerHTML = "";
    if (aiFocusBlock) {
      el.hidden = false;
      const sec = aiFocusSection ? sectionLabel(aiFocusSection) : "";
      el.appendChild(h("span", null, ["Focused on this " + blockKindLabel(aiFocusBlock).toLowerCase() + (sec ? " · " + sec : "")]));
      addFocusClear(el, clearBlockFocus);
      return;
    }
    if (aiFocusSectionId) {
      const s = findSectionById(state.content, aiFocusSectionId);
      el.hidden = false;
      el.appendChild(h("span", null, ["Focused on section " + (s ? sectionLabel(s) : "")]));
      addFocusClear(el, clearSectionFocus);
      return;
    }
    el.hidden = true;
  }
  function addFocusClear(el, fn) {
    const x = h("button", { class: "x", title: "Clear focus" }, ["✕"]);
    x.onclick = fn;
    el.appendChild(x);
  }

  // ---------- chat transcript (per-document thread) ----------
  const aiThreadId = docId ? ("th_" + docId) : null;

  function findBlockById(items, id) {
    for (const b of items) {
      if (b.id === id) return b;
      if (b.type === "section") { const hit = findBlockById(b.blocks || [], id); if (hit) return hit; }
    }
    return null;
  }
  // What the user was focused on for a turn (resolved against the current document).
  function turnFocusLabel(turn) {
    if (turn.model_type) return "Model · " + turn.model_type;
    if (turn.focus_block_id) {
      const blk = findBlockById(state.content, turn.focus_block_id);
      const sec = findParentSection(state.content, turn.focus_block_id, null);
      const kind = blk ? blockKindLabel(blk).toLowerCase() : "block";
      return "Focused on this " + kind + (sec ? " · " + sectionLabel(sec) : "");
    }
    if (turn.section_id) {
      const sec = findSectionById(state.content, turn.section_id);
      if (sec) return "Section " + sectionLabel(sec);
    }
    return null;
  }
  function fmtTime(ts) {
    if (!ts) return "";
    try { return new Date(ts * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); }
    catch (e) { return ""; }
  }
  function turnMetaText(ts, tokens, cost) {
    const bits = [];
    const t = fmtTime(ts); if (t) bits.push(t);
    if (tokens != null) bits.push(tokens.toLocaleString() + " tokens");
    if (cost != null && cost > 0) bits.push("$" + Number(cost).toFixed(4));
    return bits.join(" · ");
  }

  // Build one turn node. `live` (optional) carries the fresh result so the latest
  // turn shows its live preview + insert/feedback actions and live token counts.
  function renderTurn(turn, live) {
    const wrap = h("div", { class: "ai-turn " + (turn.role === "user" ? "user" : "assistant") });
    if (turn.role === "user") {
      const body = h("div", { class: "ai-turn-text" });
      body.innerHTML = esc(turn.content).replace(/\n/g, "<br>");
      wrap.appendChild(body);
      const fl = turnFocusLabel(turn);
      if (fl) wrap.appendChild(h("div", { class: "ai-turn-focus" }, [fl]));
      const meta = turnMetaText(turn.ts, null, null);
      if (meta) wrap.appendChild(h("div", { class: "ai-turn-meta" }, [meta]));
      return wrap;
    }
    // assistant
    if (live) {
      wrap.appendChild(aiPreview(live.r));
      wrap.appendChild(aiInsertBar(live.r, live.skill, live.section));
    } else if (turn.table) {
      wrap.appendChild(aiTablePreview(turn.table));
    } else {
      const body = h("div", { class: "ai-md" });
      body.innerHTML = mdToHtml(turn.content);
      wrap.appendChild(body);
    }
    let tokens = null, cost = null, ts = turn.ts;
    if (live && live.r && live.r.usage) {
      tokens = (live.r.usage.input_tokens || 0) + (live.r.usage.output_tokens || 0);
      cost = live.r.cost; ts = Date.now() / 1000;
    } else if (turn.tokens) {
      tokens = (turn.tokens.input || 0) + (turn.tokens.output || 0); cost = turn.cost;
    }
    const meta = turnMetaText(ts, tokens, cost);
    if (meta) wrap.appendChild(h("div", { class: "ai-turn-meta" }, [meta]));
    return wrap;
  }

  async function fetchTurns(limit) {
    if (!aiThreadId) return [];
    try { const t = await API.get("/api/ai/thread/" + aiThreadId + "?limit=" + limit); return (t && t.turns) || []; }
    catch (e) { return []; }
  }
  // Render recent turns. When `currentR` is set, the latest assistant turn is shown
  // live (preview + insert/feedback actions) instead of from stored text.
  async function renderAiTranscript(currentR, skill, section) {
    if (!aiResult) return;
    let turns = await fetchTurns(12);
    let liveTurn = null;
    if (currentR && turns.length && turns[turns.length - 1].role === "assistant") liveTurn = turns.pop();
    if (!turns.length && !currentR) { aiResult.hidden = true; aiResult.innerHTML = ""; return; }
    aiResult.hidden = false; aiResult.innerHTML = "";
    const chat = h("div", { class: "ai-chat" });
    turns.forEach((t) => chat.appendChild(renderTurn(t)));
    if (currentR) chat.appendChild(renderTurn(liveTurn || { role: "assistant" }, { r: currentR, skill, section }));
    aiResult.appendChild(chat);
    aiResult.scrollTop = aiResult.scrollHeight;
  }
  async function openAiHistory() {
    const body = document.createElement("div");
    const turns = await fetchTurns(200);
    if (!turns.length) {
      body.appendChild(h("div", { class: "sr-empty" }, ["No conversation yet for this document."]));
    } else {
      const chat = h("div", { class: "ai-chat ai-chat-full" });
      turns.forEach((t) => chat.appendChild(renderTurn(t)));
      body.appendChild(chat);
    }
    dialog("Conversation history", body, [{ label: "Close", onClick: (c) => c() }]);
  }

  async function runAI(skill, message) {
    if (!aiStatus || !aiStatus.ai_enabled) { toast("AI is turned off"); return; }
    const needsSection = skill !== "review_document";
    const section = focusedSection() || aiCtxBlock;
    if (needsSection && !section) { toast("Focus a section or content block, or hover one, first"); return; }
    // optimistic: keep prior turns visible, append this prompt and a pending state
    await renderAiTranscript(null, skill, section);
    aiResult.hidden = false;
    let chat = aiResult.querySelector(".ai-chat");
    if (!chat) { chat = h("div", { class: "ai-chat" }); aiResult.innerHTML = ""; aiResult.appendChild(chat); }
    if (message) {
      const u = h("div", { class: "ai-turn user" });
      const ub = h("div", { class: "ai-turn-text" }); ub.innerHTML = esc(message).replace(/\n/g, "<br>");
      u.appendChild(ub); chat.appendChild(u);
    }
    const pending = h("div", { class: "ai-turn assistant" }, [h("div", { class: "ai-loading" }, ["Thinking…"])]);
    chat.appendChild(pending);
    aiResult.scrollTop = aiResult.scrollHeight;
    aiBtns.forEach((b) => { b.disabled = true; });
    let r;
    try {
      r = await API.post("/api/ai/ask", {
        skill, message: message || "", project_id: projectId, document_id: docId,
        section_id: needsSection && section ? section.id : null,
        block_id: aiFocusBlock ? aiFocusBlock.id : null,
      });
    } catch (e) { r = { status: "error", answer: "Request failed." }; }
    aiBtns.forEach((b) => { b.disabled = false; });
    if (!r || r.status !== "ok") {
      pending.innerHTML = "";
      pending.appendChild(h("div", { class: "ai-msg" }, [(r && r.answer) || "Unavailable."]));
      loadAiStatus();
      return;
    }
    aiQ.value = "";
    await renderAiTranscript(r, skill, section);
    loadAiStatus();
  }

  if (aiResult && aiNote && document.getElementById("aiAsk")) {
    document.getElementById("aiAsk").onclick = () => runAI("answer", aiQ.value.trim());
    const aiBS = document.getElementById("aiBrainstorm");
    if (aiBS) aiBS.onclick = () => runAI("brainstorm", aiQ.value.trim());
    document.getElementById("aiReview").onclick = () => runAI("review_section", "");
    document.getElementById("aiTable").onclick = () => runAI("generate_table", aiQ.value.trim());
    const aiRD = document.getElementById("aiReviewDoc");
    if (aiRD) aiRD.onclick = () => runAI("review_document", "");
    const aiH = document.getElementById("aiHistory");
    if (aiH) aiH.onclick = openAiHistory;
    loadAiStatus();
  }

  // ---------- resizable panes ----------
  const PANE_KEY = "docufons-panes";
  const LEGACY_PANE_KEY = "documan-panes";
  const helpPanelEl = document.getElementById("helpPanel");
  function savePanes() {
    try {
      localStorage.setItem(PANE_KEY, JSON.stringify({
        left: docLayout.style.getPropertyValue("--left"),
        right: docLayout.style.getPropertyValue("--right"),
        aiH: helpPanelEl ? helpPanelEl.style.getPropertyValue("--ai-h") : "",
      }));
    } catch (e) { /* ignore */ }
  }
  function loadPanes() {
    try {
      const p = JSON.parse(localStorage.getItem(PANE_KEY) || localStorage.getItem(LEGACY_PANE_KEY) || "{}");
      if (p.left) docLayout.style.setProperty("--left", p.left);
      if (p.right) docLayout.style.setProperty("--right", p.right);
      if (p.aiH && helpPanelEl) helpPanelEl.style.setProperty("--ai-h", p.aiH);
    } catch (e) { /* ignore */ }
  }
  function setupSplitter(el, side) {
    el.addEventListener("mousedown", (e) => {
      e.preventDefault();
      el.classList.add("active"); document.body.classList.add("col-resizing");
      const startX = e.clientX;
      const cs = getComputedStyle(docLayout);
      const startLeft = parseInt(cs.getPropertyValue("--left")) || 270;
      const startRight = parseInt(cs.getPropertyValue("--right")) || 330;
      function move(ev) {
        const dx = ev.clientX - startX;
        if (side === "left") {
          docLayout.style.setProperty("--left", Math.min(520, Math.max(180, startLeft + dx)) + "px");
        } else {
          docLayout.style.setProperty("--right", Math.min(620, Math.max(220, startRight - dx)) + "px");
        }
      }
      function up() {
        document.removeEventListener("mousemove", move);
        document.removeEventListener("mouseup", up);
        el.classList.remove("active"); document.body.classList.remove("col-resizing");
        savePanes();
      }
      document.addEventListener("mousemove", move);
      document.addEventListener("mouseup", up);
    });
  }
  setupSplitter(document.getElementById("splitL"), "left");
  setupSplitter(document.getElementById("splitR"), "right");
  function setupVSplitter(el) {
    if (!el || !helpPanelEl) return;
    el.addEventListener("mousedown", (e) => {
      e.preventDefault();
      el.classList.add("active"); document.body.classList.add("row-resizing");
      const startY = e.clientY;
      const startH = parseInt(getComputedStyle(helpPanelEl).getPropertyValue("--ai-h")) || 300;
      const panelH = helpPanelEl.clientHeight;
      function move(ev) {
        const dy = ev.clientY - startY;            // drag down -> smaller chat area
        const hh = Math.min(panelH - 130, Math.max(150, startH - dy));
        helpPanelEl.style.setProperty("--ai-h", hh + "px");
      }
      function up() {
        document.removeEventListener("mousemove", move);
        document.removeEventListener("mouseup", up);
        el.classList.remove("active"); document.body.classList.remove("row-resizing");
        savePanes();
      }
      document.addEventListener("mousemove", move);
      document.addEventListener("mouseup", up);
    });
  }
  setupVSplitter(document.getElementById("helpVSplit"));
  loadPanes();

  // ---------- save as template ----------
  async function saveAsTemplate() {
    const name = prompt("Template name", state.title || "Untitled template");
    if (!name) return;
    await doSave();
    await API.post("/api/templates", { name, content: state.content, meta: state.meta });
    toast("Saved as template");
  }

  // ---------- title, tags, export, deep-link ----------
  titleInput.oninput = () => { state.title = titleInput.value; scheduleSave(); };
  document.getElementById("btnTags").onclick = openTagsEditor;
  document.getElementById("btnHistory").onclick = openHistory;
  document.getElementById("btnTemplate").onclick = saveAsTemplate;
  document.getElementById("btnUndo").onclick = undo;
  document.getElementById("btnRedo").onclick = redo;

  // Keyboard undo/redo when focus isn't inside a text field (so native text
  // editing keeps its own undo). Buttons work everywhere.
  document.addEventListener("keydown", (e) => {
    const key = e.key.toLowerCase();
    if (!(e.ctrlKey || e.metaKey) || (key !== "z" && key !== "y")) return;
    const t = e.target;
    const editing = t && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA");
    if (editing) return;
    e.preventDefault();
    if (key === "y" || (key === "z" && e.shiftKey)) redo(); else undo();
  });

  const exportMenu = document.getElementById("exportMenu");
  document.getElementById("btnExport").onclick = (e) => { e.stopPropagation(); exportMenu.hidden = !exportMenu.hidden; };
  document.addEventListener("click", (e) => { if (!e.target.closest(".menu-wrap")) exportMenu.hidden = true; });
  exportMenu.querySelectorAll("button").forEach(b => {
    b.onclick = async () => { exportMenu.hidden = true; await doSave(); window.location.href = "/api/documents/" + docId + "/export." + b.getAttribute("data-fmt"); };
  });

  function sectionTrailTo(items, id, trail) {
    for (const b of items) {
      if (b.id === id) return trail.slice();
      if (b.type === "section") { const r = sectionTrailTo(b.blocks || [], id, trail.concat(b.id)); if (r) return r; }
    }
    return null;
  }
  function handleHash() {
    const hash = location.hash.slice(1);
    if (!hash) return;
    const id = hash.replace(/^(sec|fig|tbl)-/, "");
    const trail = sectionTrailTo(state.content, id, []) || [];
    let changed = false; trail.forEach(a => { if (collapsed.delete(a)) changed = true; });
    if (changed) renderBody();
    const el = document.getElementById(hash) || (trail.length ? document.getElementById("sec-" + trail[trail.length - 1]) : null);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  window.addEventListener("hashchange", handleHash);

  // ---------- reload + boot ----------
  async function reload() {
    const d = await API.get("/api/documents/" + docId);
    state.title = d.title || ""; state.meta = d.meta || {}; state.content = d.content || [];
    docTags = d.tags || [];
    ensureIds(state.content);
    titleInput.value = state.title;
    suppressHistory = true;
    renderMeta(); renderDocTags(); renderBody();
    suppressHistory = false;
    resetHistory();
  }
  (async function () {
    await reload();
    renderAiTranscript(null);   // prior conversation, after content is loaded (so focus refs resolve)
    if (location.hash) setTimeout(handleHash, 60);
  })();
})();

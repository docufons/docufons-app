"use strict";
const root = document.querySelector(".page");
const pid = root.getAttribute("data-project-id");
const grid = document.getElementById("docGrid");
const empty = document.getElementById("docsEmpty");
const tagFilter = document.getElementById("tagFilter");

let docs = [];
let activeTag = null;

function renderFilter() {
  const all = new Set();
  docs.forEach(d => (d.tags || []).forEach(t => all.add(t)));
  tagFilter.innerHTML = "";
  if (!all.size) return;
  const mk = (label, tag) => {
    const p = document.createElement("button");
    p.className = "pill" + (activeTag === tag ? " active" : "");
    p.textContent = label;
    p.onclick = () => { activeTag = tag; renderFilter(); renderCards(); };
    return p;
  };
  tagFilter.appendChild(mk("All", null));
  Array.from(all).sort().forEach(t => tagFilter.appendChild(mk(t, t)));
}

function renderCards() {
  const items = activeTag ? docs.filter(d => (d.tags || []).includes(activeTag)) : docs;
  empty.hidden = docs.length > 0;
  grid.innerHTML = items.map(d => `
    <div class="card" data-id="${d.id}">
      <button class="btn btn-sm btn-ghost card-del" data-del="${d.id}" title="Delete">✕</button>
      <h3>${esc(d.title)}</h3>
      <p>Updated ${new Date((d.updated_at || 0) * 1000).toLocaleString()}</p>
      ${(d.tags || []).length ? `<div class="card-tags">${d.tags.map(t => `<span class="tag-chip readonly">${esc(t)}</span>`).join("")}</div>` : ""}
    </div>`).join("");
  grid.querySelectorAll(".card").forEach(c => {
    c.onclick = (e) => { if (e.target.closest("[data-del]")) return; location.href = "/documents/" + c.getAttribute("data-id"); };
  });
  grid.querySelectorAll("[data-del]").forEach(b => {
    b.onclick = async (e) => {
      e.stopPropagation();
      if (!confirm("Delete this document?")) return;
      await API.del("/api/documents/" + b.getAttribute("data-del"));
      load();
    };
  });
}

async function load() {
  docs = await API.get(`/api/projects/${pid}/documents`);
  if (activeTag && !docs.some(d => (d.tags || []).includes(activeTag))) activeTag = null;
  renderFilter();
  renderCards();
}

// ---- new document with optional template ----
async function openNewDocDialog() {
  let templates = [];
  try { templates = await API.get("/api/templates"); } catch (e) { templates = []; }
  const body = document.createElement("div");
  const titleInput = document.createElement("input");
  titleInput.type = "text"; titleInput.placeholder = "Document title"; titleInput.value = "New document";
  titleInput.style.cssText = "width:100%;padding:8px 10px;border:1px solid var(--line);border-radius:6px;margin-bottom:12px";
  body.appendChild(titleInput);
  body.appendChild(Object.assign(document.createElement("div"), { className: "ref-group", textContent: "Start from" }));
  const list = document.createElement("div"); list.className = "ref-list";
  const create = async (templateId) => {
    const payload = { title: titleInput.value || "New document" };
    if (templateId) payload.template_id = templateId;
    const r = await API.post(`/api/projects/${pid}/documents`, payload);
    location.href = "/documents/" + r.id;
  };
  const blank = document.createElement("div"); blank.className = "ref-row";
  blank.innerHTML = '<span class="ref-n">Blank</span><span>Empty document</span>';
  blank.onclick = () => create(null);
  list.appendChild(blank);
  templates.forEach(t => {
    const row = document.createElement("div"); row.className = "ref-row";
    row.innerHTML = `<span class="ref-n">${t.kind === "builtin" ? "Built-in" : "Template"}</span><span>${esc(t.name)}</span>`;
    row.onclick = () => create(t.id);
    list.appendChild(row);
  });
  const fileInput = document.createElement("input");
  fileInput.type = "file"; fileInput.accept = ".docx"; fileInput.style.display = "none";
  const importRow = document.createElement("div"); importRow.className = "ref-row";
  importRow.innerHTML = '<span class="ref-n">Import</span><span>From a Word .docx file…</span>';
  importRow.onclick = () => fileInput.click();
  fileInput.onchange = async () => {
    if (!fileInput.files[0]) return;
    importRow.querySelector("span:last-child").textContent = "Importing…";
    const fd = new FormData(); fd.append("file", fileInput.files[0]);
    try {
      const r = await fetch(`/api/projects/${pid}/documents/import`, { method: "POST", body: fd });
      if (!r.ok) throw new Error(await r.text());
      const j = await r.json();
      location.href = "/documents/" + j.id;
    } catch (e) {
      importRow.querySelector("span:last-child").textContent = "Import failed — try another file.";
    }
  };
  list.appendChild(importRow);
  body.appendChild(list);
  body.appendChild(fileInput);
  dialog("New document", body, []);
  setTimeout(() => titleInput.focus(), 30);
}
document.getElementById("btnNewDoc").onclick = openNewDocDialog;

// ---- project export menu ----
const pem = document.getElementById("projectExportMenu");
document.getElementById("btnProjectExport").onclick = (e) => { e.stopPropagation(); pem.hidden = !pem.hidden; };
document.addEventListener("click", (e) => { if (!e.target.closest(".menu-wrap")) pem.hidden = true; });
pem.querySelectorAll("button").forEach(b => {
  b.onclick = () => { pem.hidden = true; window.location.href = `/api/projects/${pid}/export.` + b.getAttribute("data-fmt"); };
});

load();

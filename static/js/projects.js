"use strict";
const grid = document.getElementById("projectGrid");
const empty = document.getElementById("projectsEmpty");

async function load() {
  const items = await API.get("/api/projects");
  empty.hidden = items.length > 0;
  grid.innerHTML = items.map(p => `
    <div class="card" data-id="${p.id}">
      <button class="btn btn-sm btn-ghost card-del" data-del="${p.id}" title="Delete">✕</button>
      <h3>${esc(p.name)}</h3>
      <p>${esc(p.description || "No description")}</p>
    </div>`).join("");
  grid.querySelectorAll(".card").forEach(c => {
    c.onclick = (e) => {
      if (e.target.closest("[data-del]")) return;
      location.href = "/projects/" + c.getAttribute("data-id");
    };
  });
  grid.querySelectorAll("[data-del]").forEach(b => {
    b.onclick = async (e) => {
      e.stopPropagation();
      if (!confirm("Delete this project and all its documents?")) return;
      await API.del("/api/projects/" + b.getAttribute("data-del"));
      load();
    };
  });
}

document.getElementById("btnNewProject").onclick = async () => {
  const name = prompt("Project name", "New project");
  if (name === null) return;
  const description = prompt("Short description (optional)", "") || "";
  const r = await API.post("/api/projects", { name, description });
  location.href = "/projects/" + r.id;
};

load();

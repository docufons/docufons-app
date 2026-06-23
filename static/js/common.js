"use strict";
window.API = {
  async get(url) { const r = await fetch(url); if (!r.ok) throw new Error(r.status); return r.json(); },
  async post(url, body) {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
    if (!r.ok) throw new Error(r.status); return r.json();
  },
  async put(url, body) {
    const r = await fetch(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
    if (!r.ok) throw new Error(r.status); return r.json();
  },
  async del(url) { const r = await fetch(url, { method: "DELETE" }); if (!r.ok) throw new Error(r.status); return r.json(); },
};
window.esc = (s) => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
let _toastTimer = null;
window.toast = function (msg) {
  let t = document.querySelector(".toast");
  if (!t) { t = document.createElement("div"); t.className = "toast"; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add("show");
  clearTimeout(_toastTimer); _toastTimer = setTimeout(() => t.classList.remove("show"), 1500);
};
window.uid = (p) => p + Math.random().toString(36).slice(2, 9);

window.dialog = function (title, bodyNode, buttons) {
  const back = document.createElement("div"); back.className = "dialog-backdrop";
  const card = document.createElement("div"); card.className = "dialog-card";
  const head = document.createElement("div"); head.className = "dialog-head";
  head.innerHTML = "<b>" + esc(title) + "</b>";
  const x = document.createElement("button"); x.className = "btn btn-sm btn-ghost"; x.innerHTML = "&#10005;";
  head.appendChild(x);
  const body = document.createElement("div"); body.className = "dialog-body";
  if (typeof bodyNode === "string") body.innerHTML = bodyNode; else if (bodyNode) body.appendChild(bodyNode);
  const foot = document.createElement("div"); foot.className = "dialog-foot";
  const close = () => back.remove();
  (buttons || []).forEach(b => {
    const btn = document.createElement("button");
    btn.className = "btn" + (b.primary ? " btn-primary" : "") + (b.danger ? " btn-danger" : "");
    btn.textContent = b.label; btn.onclick = () => b.onClick(close); foot.appendChild(btn);
  });
  x.onclick = close;
  back.onclick = (e) => { if (e.target === back) close(); };
  card.appendChild(head); card.appendChild(body);
  if ((buttons || []).length) card.appendChild(foot);
  back.appendChild(card); document.body.appendChild(back);
  return { close, body };
};

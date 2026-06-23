"use strict";
// Reusable architecture/IaC canvas editor. new CanvasEditor(host, spec, opts).
// opts.defaultColor sets the color for newly added boxes.
(function () {
  const PALETTE = {
    teal:   { fill: "#E1F5EE", stroke: "#0F6E56", title: "#085041", sub: "#0F6E56" },
    coral:  { fill: "#FAECE7", stroke: "#993C1D", title: "#712B13", sub: "#993C1D" },
    purple: { fill: "#EEEDFE", stroke: "#534AB7", title: "#3C3489", sub: "#534AB7" },
    amber:  { fill: "#FAEEDA", stroke: "#854F0B", title: "#633806", sub: "#854F0B" },
    blue:   { fill: "#E6F1FB", stroke: "#185FA5", title: "#0C447C", sub: "#185FA5" },
    green:  { fill: "#EAF3DE", stroke: "#3B6D11", title: "#27500A", sub: "#3B6D11" },
    pink:   { fill: "#FBEAF0", stroke: "#993556", title: "#72243E", sub: "#993556" },
    gray:   { fill: "#F1EFE8", stroke: "#5F5E5A", title: "#444441", sub: "#5F5E5A" },
    red:    { fill: "#FCEBEB", stroke: "#A32D2D", title: "#791F1F", sub: "#791F1F" },
  };
  const ORDER = ["teal", "coral", "purple", "blue", "amber", "green", "pink", "red", "gray"];
  const EDGE = "#73726c", CSTROKE = "#73726c", CLABEL = "#444441", ACCENT = "#1D9E75", GRID = 10;
  const FONT = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
  const e = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const snap = (v) => Math.round(v / GRID) * GRID;

  class CanvasEditor {
    constructor(host, spec, opts) {
      this.host = host;
      this.opts = opts || {};
      this.spec = spec && spec.nodes ? JSON.parse(JSON.stringify(spec))
        : { width: 680, height: 360, nodes: [], edges: [] };
      this.sel = null; this.mode = "select"; this.connectFrom = null;
      this.drag = { active: false };
      this._build();
      this.render();
      this._onKey = (ev) => this._key(ev);
      document.addEventListener("keydown", this._onKey);
    }
    destroy() { document.removeEventListener("keydown", this._onKey); }

    _build() {
      this.host.innerHTML = `
        <div class="ce-layout">
          <div class="ce-tools">
            <button class="tool" data-act="box">Add box</button>
            <button class="tool" data-act="container">Add container</button>
            <button class="tool" data-act="connect">Connect</button>
            <button class="tool" data-act="delete">Delete</button>
            <p class="hint">Drag to move. In Connect, click two boxes to link. Del removes the selection.</p>
          </div>
          <div class="ce-canvas-wrap"><div class="ce-canvas"></div></div>
          <div class="ce-panel"></div>
        </div>`;
      this.canvas = this.host.querySelector(".ce-canvas");
      this.panel = this.host.querySelector(".ce-panel");
      this.host.querySelectorAll(".ce-tools .tool").forEach(b => {
        b.onclick = () => this._tool(b.getAttribute("data-act"));
      });
      this.canvas.addEventListener("mousedown", (ev) => this._down(ev));
      document.addEventListener("mousemove", this._mm = (ev) => this._move(ev));
      document.addEventListener("mouseup", this._mu = () => { this.drag.active = false; });
    }

    getSpec() { return JSON.parse(JSON.stringify(this.spec)); }
    getSVG() { return this._svg(false); }
    setSpec(spec) {
      if (!spec || !spec.nodes) return;
      this.spec = JSON.parse(JSON.stringify(spec));
      this.sel = null; this.connectFrom = null; this.mode = "select";
      this.render();
    }

    // geometry
    _border(n, tx, ty) {
      const cx = n.x + n.w / 2, cy = n.y + n.h / 2, dx = tx - cx, dy = ty - cy;
      if (!dx && !dy) return [cx, cy];
      const sx = dx ? (n.w / 2) / Math.abs(dx) : Infinity, sy = dy ? (n.h / 2) / Math.abs(dy) : Infinity;
      const s = Math.min(sx, sy); return [cx + dx * s, cy + dy * s];
    }
    _byId(id) { return this.spec.nodes.find(n => n.id === id); }

    _svg(interactive) {
      const W = Math.max(this.spec.width || 680, 100), H = Math.max(this.spec.height || 360, 100);
      const map = {}; this.spec.nodes.forEach(n => map[n.id] = n);
      let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}">`;
      s += `<defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M2 1L8 5L2 9" fill="none" stroke="${EDGE}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>`;
      if (!interactive) s += `<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>`;
      this.spec.nodes.forEach(n => { if (n.type === "container") s += this._container(n, interactive); });
      this.spec.edges.forEach(ed => { const a = map[ed.from], b = map[ed.to]; if (a && b) s += this._edge(ed, a, b, interactive); });
      this.spec.nodes.forEach(n => { if (n.type !== "container") s += this._node(n, interactive); });
      if (interactive && this.sel) s += this._overlay();
      return s + "</svg>";
    }
    _node(n, it) {
      const c = PALETTE[n.color] || PALETTE.gray, cx = n.x + n.w / 2, cy = n.y + n.h / 2;
      const h = it ? ` class="node-hit" data-id="${n.id}" data-kind="node"` : "";
      let g = `<g${h}><rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="8" fill="${c.fill}" stroke="${c.stroke}" stroke-width="0.75"/>`;
      if (n.subtitle) {
        g += `<text x="${cx}" y="${cy - 9}" text-anchor="middle" dominant-baseline="central" font-size="14" font-weight="500" fill="${c.title}" pointer-events="none">${e(n.title)}</text>`;
        g += `<text x="${cx}" y="${cy + 9}" text-anchor="middle" dominant-baseline="central" font-size="12" fill="${c.sub}" pointer-events="none">${e(n.subtitle)}</text>`;
      } else {
        g += `<text x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central" font-size="14" font-weight="500" fill="${c.title}" pointer-events="none">${e(n.title)}</text>`;
      }
      return g + "</g>";
    }
    _container(n, it) {
      const h = it ? ` data-id="${n.id}" data-kind="container"` : "";
      let g = `<g><rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="14" fill="none" stroke="${CSTROKE}" stroke-width="0.75" stroke-dasharray="6 4"${it ? "" : ""}/>`;
      if (it) g += `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="26" fill="transparent"${h}/>`;
      if (n.title) g += `<text x="${n.x + 16}" y="${n.y + 18}" font-size="14" font-weight="500" dominant-baseline="central" fill="${CLABEL}" pointer-events="none">${e(n.title)}</text>`;
      return g + "</g>";
    }
    _edge(ed, a, b, it) {
      const p1 = this._border(a, b.x + b.w / 2, b.y + b.h / 2), p2 = this._border(b, a.x + a.w / 2, a.y + a.h / 2);
      let dx = p2[0] - p1[0], dy = p2[1] - p1[1]; const L = Math.hypot(dx, dy) || 1;
      const ex = p2[0] - dx / L * 8, ey = p2[1] - dy / L * 8;
      const dash = ed.style === "dashed" ? ` stroke-dasharray="6 4"` : "";
      const isSel = it && this.sel && this.sel.kind === "edge" && this.sel.id === ed.id;
      const col = isSel ? ACCENT : EDGE;
      let g = "";
      if (it) g += `<line x1="${p1[0]}" y1="${p1[1]}" x2="${ex}" y2="${ey}" stroke="transparent" stroke-width="14" class="edge-hit" data-id="${ed.id}" data-kind="edge"/>`;
      g += `<line x1="${p1[0].toFixed(1)}" y1="${p1[1].toFixed(1)}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}" stroke="${col}" stroke-width="1.5"${dash} marker-end="url(#arrow)" pointer-events="none"/>`;
      if (ed.label) {
        const mx = (p1[0] + p2[0]) / 2, my = (p1[1] + p2[1]) / 2, wl = ed.label.length * 6.5 + 10;
        g += `<rect x="${(mx - wl / 2).toFixed(1)}" y="${(my - 10).toFixed(1)}" width="${wl.toFixed(1)}" height="18" rx="4" fill="#ffffff" pointer-events="none"/>`;
        g += `<text x="${mx.toFixed(1)}" y="${my.toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-size="12" fill="${col}" pointer-events="none">${e(ed.label)}</text>`;
      }
      return g;
    }
    _overlay() {
      if (this.sel.kind === "edge") return "";
      const n = this._byId(this.sel.id); if (!n) return "";
      let g = `<rect x="${n.x - 3}" y="${n.y - 3}" width="${n.w + 6}" height="${n.h + 6}" rx="10" fill="none" stroke="${ACCENT}" stroke-width="1.5" stroke-dasharray="4 3" pointer-events="none"/>`;
      g += `<rect x="${n.x + n.w - 5}" y="${n.y + n.h - 5}" width="10" height="10" rx="2" fill="#fff" stroke="${ACCENT}" stroke-width="1.5" class="node-hit" data-handle="resize" data-id="${n.id}" style="cursor:nwse-resize"/>`;
      return g;
    }

    render() { this.canvas.innerHTML = this._svg(true); this._panel(); }
    _draw() { this.canvas.innerHTML = this._svg(true); }  // redraw canvas without rebuilding the inspector (keeps input focus)
    _pt(ev) { const r = this.canvas.querySelector("svg").getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; }

    _down(ev) {
      const el = ev.target.closest("[data-id]");
      if (!el) { this.sel = null; this.render(); return; }
      const id = el.getAttribute("data-id"), kind = el.getAttribute("data-kind"), handle = el.getAttribute("data-handle");
      if (this.mode === "connect" && kind && kind !== "edge") { this._connect(id); return; }
      if (handle === "resize") {
        const n = this._byId(id); this.sel = { kind: n.type === "container" ? "container" : "node", id };
        this.drag = { active: true, kind: "resize", id, sx: ev.clientX, sy: ev.clientY, ow: n.w, oh: n.h };
        ev.preventDefault(); return;
      }
      if (kind === "edge") { this.sel = { kind: "edge", id }; this.render(); return; }
      const n = this._byId(id); if (!n) return;
      this.sel = { kind: n.type === "container" ? "container" : "node", id };
      const p = this._pt(ev);
      this.drag = { active: true, kind: "move", id, ox: p.x - n.x, oy: p.y - n.y };
      this.render(); ev.preventDefault();
    }
    _move(ev) {
      if (!this.drag.active) return;
      const n = this._byId(this.drag.id); if (!n) return;
      if (this.drag.kind === "move") { const p = this._pt(ev); n.x = snap(p.x - this.drag.ox); n.y = snap(p.y - this.drag.oy); }
      else if (this.drag.kind === "resize") {
        n.w = Math.max(80, snap(this.drag.ow + (ev.clientX - this.drag.sx)));
        n.h = Math.max(n.type === "container" ? 60 : 40, snap(this.drag.oh + (ev.clientY - this.drag.sy)));
      }
      this.render();
    }
    _connect(id) {
      const n = this._byId(id); if (!n || n.type === "container") return;
      if (!this.connectFrom) { this.connectFrom = id; this.sel = { kind: "node", id }; this.render(); return; }
      if (this.connectFrom !== id) this.spec.edges.push({ id: "e" + Math.random().toString(36).slice(2, 8), from: this.connectFrom, to: id, label: "", style: "solid" });
      this.connectFrom = null; this._tool("select-off");
      this.sel = { kind: "edge", id: this.spec.edges[this.spec.edges.length - 1].id }; this.render();
    }
    _key(ev) {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
      if (ev.key === "Escape") { this.connectFrom = null; this.mode = "select"; this.sel = null; this._setActive(); this.render(); }
      else if ((ev.key === "Delete" || ev.key === "Backspace") && this.sel && !typing) { ev.preventDefault(); this._del(); }
    }
    _tool(act) {
      if (act === "box") {
        const n = { id: "n" + Math.random().toString(36).slice(2, 8), type: "node", x: 80, y: 80, w: 180, h: 56,
          color: this.opts.defaultColor || ORDER[this.spec.nodes.filter(x => x.type === "node").length % ORDER.length],
          title: "New box", subtitle: "" };
        this.spec.nodes.push(n); this.sel = { kind: "node", id: n.id };
      } else if (act === "container") {
        const n = { id: "c" + Math.random().toString(36).slice(2, 8), type: "container", x: 60, y: 60, w: 320, h: 220, title: "Container" };
        this.spec.nodes.unshift(n); this.sel = { kind: "container", id: n.id };
      } else if (act === "connect") { this.mode = this.mode === "connect" ? "select" : "connect"; this.connectFrom = null; }
      else if (act === "delete") { this._del(); }
      this._setActive(); this.render();
    }
    _setActive() {
      const b = this.host.querySelector('[data-act="connect"]');
      if (b) b.classList.toggle("active", this.mode === "connect");
    }
    _del() {
      if (!this.sel) return;
      if (this.sel.kind === "edge") this.spec.edges = this.spec.edges.filter(x => x.id !== this.sel.id);
      else { this.spec.nodes = this.spec.nodes.filter(n => n.id !== this.sel.id); this.spec.edges = this.spec.edges.filter(x => x.from !== this.sel.id && x.to !== this.sel.id); }
      this.sel = null; this.render();
    }

    _panel() {
      if (!this.sel) {
        this.panel.innerHTML = `<h3>Canvas</h3>
          <div class="ce-row"><div class="ce-field"><label>Width</label><input id="cW" type="number" value="${this.spec.width}"></div>
          <div class="ce-field"><label>Height</label><input id="cH" type="number" value="${this.spec.height}"></div></div>
          <p class="hint">Select a box, container or arrow to edit it.</p>`;
        this.panel.querySelector("#cW").oninput = (ev) => { this.spec.width = Math.max(100, +ev.target.value || 100); this._draw(); };
        this.panel.querySelector("#cH").oninput = (ev) => { this.spec.height = Math.max(100, +ev.target.value || 100); this._draw(); };
        return;
      }
      if (this.sel.kind === "edge") {
        const ed = this.spec.edges.find(x => x.id === this.sel.id);
        this.panel.innerHTML = `<h3>Arrow</h3>
          <div class="ce-field"><label>Label</label><input id="eL" type="text" value="${e(ed.label || "")}"></div>
          <div class="ce-field"><label>Style</label><select id="eS"><option value="solid"${ed.style !== "dashed" ? " selected" : ""}>Solid</option><option value="dashed"${ed.style === "dashed" ? " selected" : ""}>Dashed</option></select></div>`;
        this.panel.querySelector("#eL").oninput = (ev) => { ed.label = ev.target.value; this._draw(); };
        this.panel.querySelector("#eS").onchange = (ev) => { ed.style = ev.target.value; this._draw(); };
        return;
      }
      const n = this._byId(this.sel.id), isC = n.type === "container";
      let html = `<h3>${isC ? "Container" : "Box"}</h3><div class="ce-field"><label>Title</label><input id="nT" type="text" value="${e(n.title || "")}"></div>`;
      if (!isC) html += `<div class="ce-field"><label>Subtitle</label><input id="nS" type="text" value="${e(n.subtitle || "")}"></div>
        <div class="ce-field"><label>Color</label><div class="ce-swatches">${ORDER.map(k => `<div class="ce-swatch ${n.color === k ? "sel" : ""}" data-c="${k}" style="background:${PALETTE[k].fill};${n.color === k ? "border-color:" + PALETTE[k].stroke : ""}"></div>`).join("")}</div></div>`;
      html += `<div class="ce-row"><div class="ce-field"><label>X</label><input id="nX" type="number" value="${n.x}"></div><div class="ce-field"><label>Y</label><input id="nY" type="number" value="${n.y}"></div></div>
        <div class="ce-row"><div class="ce-field"><label>Width</label><input id="nW" type="number" value="${n.w}"></div><div class="ce-field"><label>Height</label><input id="nH" type="number" value="${n.h}"></div></div>`;
      this.panel.innerHTML = html;
      const bind = (id, fn) => { const el = this.panel.querySelector(id); if (el) el.oninput = (ev) => { fn(ev.target.value); this._draw(); }; };
      bind("#nT", v => n.title = v); bind("#nS", v => n.subtitle = v);
      bind("#nX", v => n.x = snap(+v || 0)); bind("#nY", v => n.y = snap(+v || 0));
      bind("#nW", v => n.w = Math.max(40, snap(+v || 0))); bind("#nH", v => n.h = Math.max(30, snap(+v || 0)));
      this.panel.querySelectorAll(".ce-swatch").forEach(s => s.onclick = () => { n.color = s.getAttribute("data-c"); this.render(); });
    }
  }
  // Render any spec to a clean, non-interactive SVG without building an editor
  // (used by the AI proposal preview / render gate).
  CanvasEditor.toSVG = function (spec) {
    const stub = Object.create(CanvasEditor.prototype);
    stub.spec = (spec && spec.nodes) ? spec : { width: 680, height: 360, nodes: [], edges: [] };
    stub.sel = null;
    return stub._svg(false);
  };
  window.CanvasEditor = CanvasEditor;
})();

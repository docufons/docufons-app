"use strict";
// Auto-layout for canvas specs. The AI proposes *semantics only*:
//   { nodes:[{id,title,subtitle?,color?,group?}], edges:[{from,to,label?,style?}] }
// layoutCanvas() turns that into a full, positioned canvas spec the editor can
// render: { width, height, nodes:[positioned + group containers], edges:[+ids] }.
//
// Strategy: a layered (Sugiyama-lite) left-to-right layout. Layers come from a
// longest-path ranking on a cycle-broken DAG; rows are banded by `group` so each
// group occupies its own horizontal lane and becomes a tidy, non-overlapping
// container box. Deterministic: same input -> same output.
(function () {
  const PALETTE_KEYS = ["teal", "coral", "purple", "blue", "amber", "green", "pink", "red", "gray"];
  const NH = 56, VGAP = 26, HGAP = 92, MARGIN = 40, BANDGAP = 36, CPAD = 22, CTOP = 30;

  function nodeWidth(n) {
    const chars = Math.max(String(n.title || "").length, String(n.subtitle || "").length);
    return Math.max(150, Math.min(240, Math.round(chars * 8.2 + 30)));
  }

  function layoutCanvas(spec, opts) {
    opts = opts || {};
    const inNodes = (spec && Array.isArray(spec.nodes)) ? spec.nodes : [];
    const inEdges = (spec && Array.isArray(spec.edges)) ? spec.edges : [];

    const nodes = inNodes
      .filter(n => n && n.id != null && n.type !== "container")
      .map(n => ({
        id: String(n.id), type: "node",
        title: n.title != null ? String(n.title) : String(n.id),
        subtitle: n.subtitle != null ? String(n.subtitle) : "",
        color: PALETTE_KEYS.indexOf(n.color) >= 0 ? n.color : null,
        group: (n.group != null && String(n.group).trim()) ? String(n.group).trim() : "",
        w: 0, h: NH, x: 0, y: 0,
      }));
    if (!nodes.length) return { width: 680, height: 360, nodes: [], edges: [] };
    nodes.forEach(n => { n.w = nodeWidth(n); });
    const byId = {}; nodes.forEach(n => byId[n.id] = n);

    const edges = inEdges
      .filter(ed => ed && byId[String(ed.from)] && byId[String(ed.to)] && String(ed.from) !== String(ed.to))
      .map((ed, i) => ({
        id: ed.id ? String(ed.id) : ("e" + (i + 1)),
        from: String(ed.from), to: String(ed.to),
        label: ed.label != null ? String(ed.label) : "",
        style: ed.style === "dashed" ? "dashed" : "solid",
      }));

    // ----- layering: break cycles (DFS), then longest-path rank (Kahn) -----
    const adj = {}; const indeg = {};
    nodes.forEach(n => { adj[n.id] = []; indeg[n.id] = 0; });
    const state = {}; const keep = [];
    function dfs(u) {
      state[u] = 1;
      edges.forEach(ed => {
        if (ed.from !== u) return;
        if (state[ed.to] === 1) return;            // back-edge -> ignore for ranking
        keep.push(ed);
        if (state[ed.to] == null) dfs(ed.to);
      });
      state[u] = 2;
    }
    nodes.forEach(n => { if (state[n.id] == null) dfs(n.id); });
    keep.forEach(ed => { adj[ed.from].push(ed.to); indeg[ed.to]++; });

    const layer = {}; nodes.forEach(n => layer[n.id] = 0);
    const ind = Object.assign({}, indeg);
    const q = nodes.filter(n => ind[n.id] === 0).map(n => n.id);
    while (q.length) {
      const u = q.shift();
      adj[u].forEach(v => {
        if (layer[v] < layer[u] + 1) layer[v] = layer[u] + 1;
        if (--ind[v] === 0) q.push(v);
      });
    }
    const maxLayer = nodes.reduce((m, n) => Math.max(m, layer[n.id]), 0);

    // ----- bands by group (first-appearance order) -----
    const bandOrder = []; nodes.forEach(n => { if (bandOrder.indexOf(n.group) < 0) bandOrder.push(n.group); });
    const hasGroups = bandOrder.some(g => g);
    const order = {}; nodes.forEach((n, i) => order[n.id] = i);

    const layers = []; for (let L = 0; L <= maxLayer; L++) layers.push([]);
    nodes.forEach(n => layers[layer[n.id]].push(n));
    layers.forEach(arr => arr.sort((a, b) => {
      const d = bandOrder.indexOf(a.group) - bandOrder.indexOf(b.group);
      return d !== 0 ? d : order[a.id] - order[b.id];
    }));

    // reserve a vertical slot per band = max members of that band in any layer
    const bandMax = {}; bandOrder.forEach(g => bandMax[g] = 0);
    layers.forEach(arr => {
      const c = {}; bandOrder.forEach(g => c[g] = 0);
      arr.forEach(n => c[n.group]++);
      bandOrder.forEach(g => { if (c[g] > bandMax[g]) bandMax[g] = c[g]; });
    });
    const slotH = {}, bandY0 = {};
    let yCur = MARGIN + (hasGroups ? CTOP : 0);
    bandOrder.forEach(g => {
      slotH[g] = Math.max(1, bandMax[g]) * (NH + VGAP) - VGAP;
      bandY0[g] = yCur;
      yCur += slotH[g] + BANDGAP + (g ? CPAD : 0);
    });
    const totalH = yCur - BANDGAP + MARGIN;

    // ----- columns -----
    const colW = nodes.reduce((m, n) => Math.max(m, n.w), 0);
    const x0 = MARGIN + (hasGroups ? CPAD : 0);
    const layerX = []; for (let L = 0; L <= maxLayer; L++) layerX.push(x0 + L * (colW + HGAP));
    const totalW = x0 + (maxLayer + 1) * (colW + HGAP) - HGAP + MARGIN + (hasGroups ? CPAD : 0);

    // ----- coordinates: stack each band's nodes centered in its slot -----
    layers.forEach((arr, L) => {
      const byBand = {}; bandOrder.forEach(g => byBand[g] = []);
      arr.forEach(n => byBand[n.group].push(n));
      bandOrder.forEach(g => {
        const list = byBand[g];
        const used = list.length * (NH + VGAP) - VGAP;
        let y = bandY0[g] + Math.max(0, (slotH[g] - used) / 2);
        list.forEach(n => { n.x = Math.round(layerX[L] + (colW - n.w) / 2); n.y = Math.round(y); y += NH + VGAP; });
      });
    });

    // ----- colors: consistent per group, else round-robin / default -----
    let ci = 0; const gColor = {};
    nodes.forEach(n => {
      if (n.color) return;
      if (n.group) {
        if (!gColor[n.group]) gColor[n.group] = PALETTE_KEYS[(ci++) % PALETTE_KEYS.length];
        n.color = gColor[n.group];
      } else if (opts.defaultColor && PALETTE_KEYS.indexOf(opts.defaultColor) >= 0) {
        n.color = opts.defaultColor;
      } else {
        n.color = PALETTE_KEYS[(ci++) % PALETTE_KEYS.length];
      }
    });

    // ----- group containers (bounding box of members) -----
    const containers = [];
    bandOrder.filter(g => g).forEach(g => {
      const mem = nodes.filter(n => n.group === g);
      if (!mem.length) return;
      const minX = Math.min.apply(null, mem.map(n => n.x)) - CPAD;
      const minY = Math.min.apply(null, mem.map(n => n.y)) - CPAD - 6;
      const maxX = Math.max.apply(null, mem.map(n => n.x + n.w)) + CPAD;
      const maxY = Math.max.apply(null, mem.map(n => n.y + n.h)) + CPAD;
      containers.push({
        id: "c_" + (g.replace(/[^a-z0-9]+/gi, "_").toLowerCase() || "g"),
        type: "container", title: g,
        x: Math.round(minX), y: Math.round(minY), w: Math.round(maxX - minX), h: Math.round(maxY - minY),
      });
    });

    const outNodes = containers.concat(nodes.map(n => ({
      id: n.id, type: "node", x: n.x, y: n.y, w: n.w, h: NH,
      color: n.color, title: n.title, subtitle: n.subtitle,
    })));
    return { width: Math.round(totalW), height: Math.round(totalH), nodes: outNodes, edges: edges };
  }

  window.layoutCanvas = layoutCanvas;
})();

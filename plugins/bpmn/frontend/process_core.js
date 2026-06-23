"use strict";
(function (root) {
  const PROFILE = "business-process-core";
  const KINDS = ["event", "activity", "gateway", "artifact"];
  const FLOW_KINDS = ["sequence", "message", "association"];
  const ROUTES = ["elbow", "stepped", "straight", "curved"];
  const VARIANTS = { event: ["start", "intermediate", "end"], activity: ["task", "subprocess"],
    gateway: ["exclusive", "parallel", "inclusive"], artifact: ["message", "data", "annotation"] };
  const MARKERS = { event: ["", "message", "timer", "error", "terminate"],
    activity: ["", "user", "service", "manual", "send", "receive", "script"], gateway: [""], artifact: [""] };
  const ID_RE = /^[A-Za-z_][A-Za-z0-9_-]*$/;
  const DEFAULT_WIDTH = 1180, DEFAULT_HEIGHT = 760, MIN_WIDTH = 600, MIN_HEIGHT = 400, CANVAS_PADDING = 40;
  const clone = value => JSON.parse(JSON.stringify(value));
  const finite = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;

  function defaultsFor(kind, variant) {
    if (kind === "activity") return { width: 150, height: 66 };
    if (kind === "gateway") return { width: 56, height: 56 };
    if (kind === "artifact" && variant === "message") return { width: 84, height: 52 };
    if (kind === "artifact" && variant === "data") return { width: 60, height: 80 };
    if (kind === "artifact" && variant === "annotation") return { width: 132, height: 46 };
    return { width: 44, height: 44 };
  }
  function defaultAppearance(kind) {
    if (kind === "message") return { lineStyle: "dashed", arrowhead: "open" };
    if (kind === "association") return { lineStyle: "dashed", arrowhead: "none" };
    return { lineStyle: "solid", arrowhead: "solid" };
  }
  function emptySpec() {
    return { schemaVersion: 2, profile: PROFILE, width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT, orientation: "horizontal",
      lanes: [{ id: "participant", label: "Participant", tag: "", color: "#e6f1fb", width: 230, height: 152 }],
      nodes: [{ id: "start", label: "Start", tag: "", lane: "participant", kind: "event", variant: "start", marker: "", x: 72, y: 66, width: 44, height: 44 }], flows: [] };
  }
  function validAnchor(a) {
    return a && finite(a.nx, -1) >= 0 && finite(a.nx, 2) <= 1 && finite(a.ny, -1) >= 0 && finite(a.ny, 2) <= 1
      ? { nx: Number(a.nx), ny: Number(a.ny) } : null;
  }
  function validPoints(points) {
    return Array.isArray(points) ? points.filter(p => Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)))
      .map(p => ({ x: Number(p.x), y: Number(p.y) })) : [];
  }
  function normalize(input) {
    if (!input || input.schemaVersion !== 2 || input.profile !== PROFILE || !Array.isArray(input.nodes)) return emptySpec();
    const out = { schemaVersion: 2, profile: PROFILE, width: Math.round(Math.max(MIN_WIDTH, finite(input.width, DEFAULT_WIDTH))),
      height: Math.round(Math.max(MIN_HEIGHT, finite(input.height, DEFAULT_HEIGHT))), orientation: input.orientation === "vertical" ? "vertical" : "horizontal", lanes: [], nodes: [], flows: [] };
    (Array.isArray(input.lanes) ? input.lanes : []).forEach((lane, i) => out.lanes.push({
      id: String(lane.id || ("lane" + (i + 1))), label: String(lane.label || "Lane"), tag: String(lane.tag || ""),
      color: String(lane.color || ""), width: Math.max(80, finite(lane.width, 230)), height: Math.max(80, finite(lane.height, 152))
    }));
    if (!out.lanes.length) out.lanes.push(emptySpec().lanes[0]);
    input.nodes.forEach((node, i) => {
      const kind = KINDS.includes(node.kind) ? node.kind : "activity", variants = VARIANTS[kind];
      const variant = variants.includes(node.variant) ? node.variant : variants[0];
      const marker = MARKERS[kind].includes(node.marker || "") ? (node.marker || "") : "", size = defaultsFor(kind, variant);
      out.nodes.push({ id: String(node.id || ("node" + (i + 1))), label: String(node.label || "Step"), tag: String(node.tag || ""),
        lane: String(node.lane || out.lanes[0].id), kind, variant, marker, x: finite(node.x, 0), y: finite(node.y, 0),
        width: Math.max(28, finite(node.width, size.width)), height: Math.max(28, finite(node.height, size.height)) });
    });
    (Array.isArray(input.flows) ? input.flows : []).forEach((flow, i) => {
      const kind = FLOW_KINDS.includes(flow.kind) ? flow.kind : "sequence";
      const appearance = Object.assign(defaultAppearance(kind), flow.appearance || {});
      out.flows.push({ id: String(flow.id || ("flow" + (i + 1))), from: String(flow.from || ""), to: String(flow.to || ""),
        label: String(flow.label || ""), tag: String(flow.tag || ""), kind, routing: ROUTES.includes(flow.routing) ? flow.routing : "elbow",
        sourceAnchor: validAnchor(flow.sourceAnchor), targetAnchor: validAnchor(flow.targetAnchor), waypoints: validPoints(flow.waypoints),
        appearance: { lineStyle: appearance.lineStyle === "dashed" ? "dashed" : "solid",
          arrowhead: ["none", "open", "solid"].includes(appearance.arrowhead) ? appearance.arrowhead : defaultAppearance(kind).arrowhead } });
    });
    const needed = minimumCanvasSize(out);
    out.width = Math.max(out.width, needed.width);
    out.height = Math.max(out.height, needed.height);
    return out;
  }
  function minimumCanvasSize(spec, padding) {
    const pad = Number.isFinite(Number(padding)) ? Number(padding) : CANVAS_PADDING;
    let right = 0, bottom = 0;
    (spec.nodes || []).forEach(n => { right = Math.max(right, finite(n.x, 0) + finite(n.width, 0)); bottom = Math.max(bottom, finite(n.y, 0) + finite(n.height, 0)); });
    (spec.flows || []).forEach(f => (f.waypoints || []).forEach(p => { right = Math.max(right, finite(p.x, 0)); bottom = Math.max(bottom, finite(p.y, 0)); }));
    const laneSpan = (spec.lanes || []).reduce((sum, lane) => sum + Math.max(80, finite(spec.orientation === "vertical" ? lane.width : lane.height, spec.orientation === "vertical" ? 230 : 152)), 12);
    if (spec.orientation === "vertical") right = Math.max(right, laneSpan); else bottom = Math.max(bottom, laneSpan);
    return { width: Math.max(MIN_WIDTH, Math.ceil((right + pad) / 20) * 20), height: Math.max(MIN_HEIGHT, Math.ceil((bottom + pad) / 20) * 20) };
  }
  function fitCanvas(spec) {
    const out = normalize(spec), size = minimumCanvasSize(out);
    out.width = size.width; out.height = size.height;
    return out;
  }
  function validate(spec) {
    const errors = [], warnings = [], ids = new Set(), lanes = new Set(), nodes = new Set(), pairs = new Set();
    spec.lanes.forEach((x, i) => { if (!ID_RE.test(x.id)) errors.push(`Lane ${i + 1}: invalid id "${x.id}"`);
      if (ids.has(x.id)) errors.push(`Duplicate id "${x.id}"`); ids.add(x.id); lanes.add(x.id); });
    spec.nodes.forEach((x, i) => { if (!ID_RE.test(x.id)) errors.push(`Step ${i + 1}: invalid id "${x.id}"`);
      if (ids.has(x.id)) errors.push(`Duplicate id "${x.id}"`); ids.add(x.id); nodes.add(x.id);
      if (!lanes.has(x.lane)) errors.push(`Step "${x.id}" references missing lane "${x.lane}"`); });
    spec.flows.forEach((x, i) => { if (!ID_RE.test(x.id)) errors.push(`Flow ${i + 1}: invalid id "${x.id}"`);
      if (ids.has(x.id)) errors.push(`Duplicate id "${x.id}"`); ids.add(x.id);
      if (!nodes.has(x.from) || !nodes.has(x.to)) errors.push(`Flow "${x.id}" has a missing endpoint`);
      if (x.from === x.to) errors.push(`Flow "${x.id}" cannot connect a step to itself`);
      const key = x.from + ">" + x.to + ">" + x.kind;
      if (pairs.has(key)) errors.push(`Duplicate ${x.kind} flow ${x.from} → ${x.to}`); pairs.add(key); });
    if (!spec.nodes.some(x => x.kind === "event" && x.variant === "start")) warnings.push("Add a start event.");
    if (!spec.nodes.some(x => x.kind === "event" && x.variant === "end")) warnings.push("Add an end event.");
    spec.nodes.forEach(n => { const incoming = spec.flows.some(f => f.to === n.id), outgoing = spec.flows.some(f => f.from === n.id);
      if (n.kind === "event" && n.variant === "start" && incoming) warnings.push(`Start event "${n.label}" has an incoming flow.`);
      if (n.kind === "event" && n.variant === "end" && outgoing) warnings.push(`End event "${n.label}" has an outgoing flow.`);
      if (!(n.kind === "event" && n.variant === "start") && !incoming) warnings.push(`"${n.label}" is disconnected from the incoming process.`);
      if (n.kind === "gateway" && spec.flows.filter(f => f.from === n.id).length < 2) warnings.push(`Gateway "${n.label}" has fewer than two branches.`); });
    return { errors, warnings };
  }
  function pad(s, n) { s = String(s); while (s.length < n) s += " "; return s; }
  function typeToken(n) { return [n.kind, n.variant, n.marker].filter(Boolean).join("."); }
  function serialize(spec) {
    spec = normalize(spec);
    const width = Math.max(6, ...spec.lanes.concat(spec.nodes).map(x => x.id.length)) + 1, steps = [`canvas ${spec.width} x ${spec.height}`];
    spec.lanes.forEach(l => { let s = `${pad(l.id, width)}: ${l.label} | lane`; if (l.tag) s += ` | #${l.tag}`; steps.push(s); });
    spec.nodes.forEach(n => { let s = `${pad(n.id, width)}: ${n.label} | ${typeToken(n)}`; if (n.tag) s += ` | #${n.tag}`; s += ` | in ${n.lane}`; steps.push(s); });
    const flows = spec.flows.map(f => { let s = `${f.id} : ${f.from} -> ${f.to} | ${f.label || ""} | ${f.kind} | ${f.routing}`; if (f.tag) s += ` | #${f.tag}`; return s; });
    return { steps: steps.join("\n"), flows: flows.join("\n") };
  }
  function parse(stepsText, flowsText, previous) {
    const errors = [], lanes = [], nodes = [], flows = [], old = normalize(previous || emptySpec());
    let canvasWidth = old.width, canvasHeight = old.height, sawCanvas = false;
    const oldLane = Object.fromEntries(old.lanes.map(x => [x.id, x])), oldNode = Object.fromEntries(old.nodes.map(x => [x.id, x])), oldFlow = Object.fromEntries(old.flows.map(x => [x.id, x]));
    String(stepsText || "").split(/\r?\n/).forEach((raw, index) => {
      const line = raw.trim(); if (!line || line.startsWith("//")) return;
      if (/^canvas\b/i.test(line)) { const match = line.match(/^canvas\s+(\d+)\s*x\s*(\d+)$/i); if (!match) errors.push(`Steps line ${index + 1}: expected canvas width x height`);
        else if (sawCanvas) errors.push(`Steps line ${index + 1}: duplicate canvas declaration`);
        else { canvasWidth = Number(match[1]); canvasHeight = Number(match[2]); sawCanvas = true; if (canvasWidth < MIN_WIDTH || canvasHeight < MIN_HEIGHT) errors.push(`Steps line ${index + 1}: canvas must be at least ${MIN_WIDTH} x ${MIN_HEIGHT}`); } return; }
      const colon = line.indexOf(":");
      if (colon < 1) { errors.push(`Steps line ${index + 1}: expected id : label`); return; }
      const id = line.slice(0, colon).trim(); if (!ID_RE.test(id)) { errors.push(`Steps line ${index + 1}: invalid id "${id}"`); return; }
      const parts = line.slice(colon + 1).split("|").map(x => x.trim()), label = parts.shift() || id, type = parts.shift() || ""; let tag = "", lane = "";
      parts.forEach(t => { if (t.startsWith("#")) tag = t.slice(1).trim(); else if (/^in\s+/i.test(t)) lane = t.replace(/^in\s+/i, "").trim(); else if (t) errors.push(`Steps line ${index + 1}: unknown token "${t}"`); });
      if (type === "lane") { const p = oldLane[id] || {}; lanes.push(Object.assign({}, p, { id, label, tag, color: p.color || "", width: p.width || 230, height: p.height || 152 })); return; }
      const bits = type.split("."), kind = bits[0], variant = bits[1] || "", marker = bits[2] || "";
      if (!KINDS.includes(kind) || !VARIANTS[kind].includes(variant) || !MARKERS[kind].includes(marker)) { errors.push(`Steps line ${index + 1}: unsupported type "${type}"`); return; }
      const p = oldNode[id] || {}, size = defaultsFor(kind, variant);
      nodes.push(Object.assign({}, p, { id, label, tag, lane, kind, variant, marker, x: finite(p.x, 0), y: finite(p.y, 0), width: finite(p.width, size.width), height: finite(p.height, size.height) }));
    });
    String(flowsText || "").split(/\r?\n/).forEach((raw, index) => {
      const line = raw.trim(); if (!line || line.startsWith("//")) return; const colon = line.indexOf(":"), arrow = line.indexOf("->", colon + 1);
      if (colon < 1 || arrow < 0) { errors.push(`Flows line ${index + 1}: expected id : from -> to`); return; }
      const id = line.slice(0, colon).trim(), from = line.slice(colon + 1, arrow).trim(), parts = line.slice(arrow + 2).split("|").map(x => x.trim()), to = parts.shift();
      if (!ID_RE.test(id) || !ID_RE.test(from) || !ID_RE.test(to)) { errors.push(`Flows line ${index + 1}: invalid id or endpoint`); return; }
      const label = parts.shift() || "", kind = parts.shift() || "sequence", routing = parts.shift() || "elbow"; let tag = "";
      parts.forEach(t => { if (t.startsWith("#")) tag = t.slice(1).trim(); else if (t) errors.push(`Flows line ${index + 1}: unknown token "${t}"`); });
      if (!FLOW_KINDS.includes(kind) || !ROUTES.includes(routing)) { errors.push(`Flows line ${index + 1}: unsupported kind or route`); return; }
      const p = oldFlow[id] || {};
      flows.push(Object.assign({}, p, { id, from, to, label, tag, kind, routing, sourceAnchor: p.sourceAnchor || null, targetAnchor: p.targetAnchor || null,
        waypoints: p.waypoints || [], appearance: p.appearance || defaultAppearance(kind) }));
    });
    const rawCandidate = { schemaVersion: 2, profile: PROFILE, width: canvasWidth, height: canvasHeight, orientation: old.orientation, lanes, nodes, flows };
    const needed = minimumCanvasSize(rawCandidate), candidate = normalize(rawCandidate), checked = validate(candidate);
    if (sawCanvas && (canvasWidth < needed.width || canvasHeight < needed.height)) errors.push(`Canvas ${canvasWidth} x ${canvasHeight} is smaller than the required ${needed.width} x ${needed.height}`);
    return { spec: candidate, errors: errors.concat(checked.errors), warnings: checked.warnings };
  }
  function center(n) { return { x: n.x + n.width / 2, y: n.y + n.height / 2 }; }
  function anchorPoint(n, a) { return { x: n.x + a.nx * n.width, y: n.y + a.ny * n.height,
    side: a.nx <= 0 ? "w" : a.nx >= 1 ? "e" : a.ny <= 0 ? "n" : "s" }; }
  function sideAnchor(side) { return side === "e" ? { nx: 1, ny: .5 } : side === "w" ? { nx: 0, ny: .5 } : side === "n" ? { nx: .5, ny: 0 } : { nx: .5, ny: 1 }; }
  function borderPoint(n, toward) { const c = center(n), dx = toward.x - c.x, dy = toward.y - c.y;
    if (Math.abs(dy) * n.width > Math.abs(dx) * n.height) { const s = Math.sign(dy) || 1; return { x: c.x + dx * (n.height / 2) / Math.max(1, Math.abs(dy)), y: c.y + s * n.height / 2, side: s > 0 ? "s" : "n" }; }
    const s = Math.sign(dx) || 1; return { x: c.x + s * n.width / 2, y: c.y + dy * (n.width / 2) / Math.max(1, Math.abs(dx)), side: s > 0 ? "e" : "w" }; }
  function dedupe(points) { const first = []; points.forEach(p => { const last = first[first.length - 1]; if (!last || Math.abs(last.x-p.x)>.5 || Math.abs(last.y-p.y)>.5) first.push({x:p.x,y:p.y,side:p.side}); });
    return first.filter((p,i,a) => !(i && i<a.length-1 && ((Math.abs(a[i-1].x-p.x)<.5&&Math.abs(p.x-a[i+1].x)<.5)||(Math.abs(a[i-1].y-p.y)<.5&&Math.abs(p.y-a[i+1].y)<.5)))); }
  function orthize(points) { const out=[points[0]]; for(let i=1;i<points.length;i++){const p=out[out.length-1],c=points[i];if(Math.abs(p.x-c.x)<.5||Math.abs(p.y-c.y)<.5)out.push(c);else out.push({x:c.x,y:p.y},c);}return dedupe(out); }
  function route(flow, aNode, bNode) {
    if (!aNode || !bNode) return null; const sa=flow.sourceAnchor&&anchorPoint(aNode,flow.sourceAnchor), ta=flow.targetAnchor&&anchorPoint(bNode,flow.targetAnchor);
    if(flow.routing==="straight"||flow.routing==="curved"){const a=sa||borderPoint(aNode,ta||center(bNode)),b=ta||borderPoint(bNode,sa||center(aNode));return{start:a,end:b,points:[a,b]};}
    if(flow.waypoints&&flow.waypoints.length){const a=sa||borderPoint(aNode,flow.waypoints[0]),b=ta||borderPoint(bNode,flow.waypoints[flow.waypoints.length-1]);return{start:a,end:b,points:orthize([a].concat(flow.waypoints,[b]))};}
    if(flow.routing==="stepped"){const a=sa||borderPoint(aNode,center(bNode)),b=ta||borderPoint(bNode,center(aNode));const p=(a.side==="e"||a.side==="w")?[a,{x:(a.x+b.x)/2,y:a.y},{x:(a.x+b.x)/2,y:b.y},b]:[a,{x:a.x,y:(a.y+b.y)/2},{x:b.x,y:(a.y+b.y)/2},b];return{start:a,end:b,points:dedupe(p)};}
    if(sa||ta){const a=sa||borderPoint(aNode,ta||center(bNode)),b=ta||borderPoint(bNode,sa||center(aNode));return{start:a,end:b,points:dedupe((a.side==="e"||a.side==="w")?[a,{x:b.x,y:a.y},b]:[a,{x:a.x,y:b.y},b])};}
    const ca=center(aNode),cb=center(bNode),dx=cb.x-ca.x,dy=cb.y-ca.y;let a,b,p;
    if(Math.abs(dx)>=Math.abs(dy)){a=anchorPoint(aNode,sideAnchor(dx>=0?"e":"w"));b=anchorPoint(bNode,sideAnchor(dy>=0?"n":"s"));p=[a,{x:b.x,y:a.y},b];}
    else{a=anchorPoint(aNode,sideAnchor(dy>=0?"s":"n"));b=anchorPoint(bNode,sideAnchor(dx>=0?"w":"e"));p=[a,{x:a.x,y:b.y},b];}
    return{start:a,end:b,points:dedupe(p)};
  }
  function moveSegment(points,index,value,orientation){let p=points.map(x=>({x:x.x,y:x.y})),last=p.length-1;if(index<0||index>=last)return dedupe(p);const perp=orientation==="h"?"y":"x",along=orientation==="h"?"x":"y";
    if(last===1){const a={},b={};a[along]=p[0][along];a[perp]=value;b[along]=p[1][along];b[perp]=value;return dedupe([p[0],a,b,p[1]]);}
    if(index===0){const j={};j[along]=p[0][along];j[perp]=value;p[1][perp]=value;p.splice(1,0,j);}else if(index+1===last){const j={};j[along]=p[last][along];j[perp]=value;p[last-1][perp]=value;p.splice(last,0,j);}else{p[index][perp]=value;p[index+1][perp]=value;}return dedupe(p);}
  function midpoint(points){let total=0,lengths=[];for(let i=0;i<points.length-1;i++){const d=Math.hypot(points[i+1].x-points[i].x,points[i+1].y-points[i].y);lengths.push(d);total+=d;}let half=total/2;for(let i=0;i<lengths.length;i++){if(half<=lengths[i]){const t=lengths[i]?half/lengths[i]:0;return{x:points[i].x+(points[i+1].x-points[i].x)*t,y:points[i].y+(points[i+1].y-points[i].y)*t};}half-=lengths[i];}return points[0]||{x:0,y:0};}

  root.BusinessProcessCore = { PROFILE, KINDS, FLOW_KINDS, ROUTES, VARIANTS, MARKERS, DEFAULT_WIDTH, DEFAULT_HEIGHT, MIN_WIDTH, MIN_HEIGHT, clone, emptySpec, normalize, validate, serialize, parse, minimumCanvasSize, fitCanvas,
    defaultsFor, defaultAppearance, center, borderPoint, anchorPoint, sideAnchor, route, dedupe, orthize, moveSegment, midpoint };
  if (typeof module !== "undefined" && module.exports) module.exports = root.BusinessProcessCore;
})(typeof window !== "undefined" ? window : globalThis);

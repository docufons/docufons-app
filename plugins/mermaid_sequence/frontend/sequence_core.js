"use strict";
(function (root) {
  const COLORS = ["#ffffff", "#e6f1fb", "#e1f5ee", "#eef2ff", "#fff7ed", "#fef2f2", "#f8fafc"];
  const KIND_SET = new Set(["actor", "participant", "boundary", "control", "entity", "database"]);
  const MESSAGE_SET = new Set(["sync", "async", "return", "create", "destroy"]);
  const STEP_KIND_SET = new Set(["message", "note", "fragment", "separator"]);
  const FRAGMENT_SET = new Set(["alt", "opt", "loop", "par"]);
  const NOTE_SET = new Set(["left", "right", "over"]);
  const DEFAULT_SPEC = {
    schemaVersion: 2,
    profile: "sequence-core",
    width: 1180,
    height: 760,
    participantSpacing: 190,
    messageSpacing: 58,
    participants: [
      { id: "user", label: "User", tag: "", kind: "actor", order: 1, color: "#e1f5ee" },
      { id: "app", label: "App", tag: "", kind: "participant", order: 2, color: "#e6f1fb" }
    ],
    steps: [
      { id: "m1", kind: "message", from: "user", to: "app", label: "request", tag: "", messageType: "sync", y: 120 }
    ]
  };

  function clone(value) { return JSON.parse(JSON.stringify(value || null)); }
  function cleanId(raw, fallback) {
    let id = String(raw || "").trim().replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
    if (!id) id = fallback || "id";
    if (/^[0-9]/.test(id)) id = "_" + id;
    return id;
  }
  function labelToId(label, prefix, used) {
    const base = cleanId(String(label || prefix).toLowerCase(), prefix);
    let id = base, i = 1;
    while (used.has(id)) id = base + (++i);
    used.add(id);
    return id;
  }
  function nextId(prefix, items) {
    const used = new Set((items || []).map(x => String(x.id)));
    let n = 1, id = prefix + n;
    while (used.has(id)) id = prefix + (++n);
    return id;
  }
  function asNum(value, fallback, min, max) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min == null ? -Infinity : min, Math.min(max == null ? Infinity : max, n));
  }
  function stripTag(value) {
    const v = String(value || "").trim();
    return v.replace(/^#/, "");
  }
  function participantById(spec) {
    const map = new Map();
    (spec.participants || []).forEach(p => map.set(p.id, p));
    return map;
  }
  function normalize(input) {
    const raw = clone(input && typeof input === "object" ? input : DEFAULT_SPEC);
    if (raw && raw.code && !raw.schemaVersion) {
      const parsed = parseMermaid(raw.code, DEFAULT_SPEC);
      return parsed.spec || clone(DEFAULT_SPEC);
    }
    const out = {
      schemaVersion: 2,
      profile: "sequence-core",
      width: asNum(raw.width, raw.canvas && raw.canvas.width || DEFAULT_SPEC.width, 520, 4000),
      height: asNum(raw.height, raw.canvas && raw.canvas.height || DEFAULT_SPEC.height, 360, 4000),
      participantSpacing: asNum(raw.participantSpacing, DEFAULT_SPEC.participantSpacing, 100, 420),
      messageSpacing: asNum(raw.messageSpacing, DEFAULT_SPEC.messageSpacing, 32, 160),
      participants: [],
      steps: []
    };
    const usedP = new Set();
    (Array.isArray(raw.participants) ? raw.participants : []).forEach((p, idx) => {
      const id = cleanId(p.id || p.label, "p" + (idx + 1));
      if (usedP.has(id)) return;
      usedP.add(id);
      out.participants.push({
        id,
        label: String(p.label || id),
        tag: stripTag(p.tag),
        kind: KIND_SET.has(p.kind) ? p.kind : "participant",
        order: asNum(p.order, idx + 1, 1, 999),
        color: /^#[0-9a-f]{6}$/i.test(String(p.color || "")) ? p.color : COLORS[idx % COLORS.length]
      });
    });
    if (!out.participants.length) out.participants = clone(DEFAULT_SPEC.participants);
    out.participants.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)).forEach((p, i) => p.order = i + 1);
    const pids = new Set(out.participants.map(p => p.id));
    const usedS = new Set();
    (Array.isArray(raw.steps) ? raw.steps : []).forEach((s, idx) => {
      const id = cleanId(s.id, "s" + (idx + 1));
      if (usedS.has(id)) return;
      usedS.add(id);
      const kind = STEP_KIND_SET.has(s.kind) ? s.kind : "message";
      const base = { id, kind, label: String(s.label || ""), tag: stripTag(s.tag), y: asNum(s.y, 120 + idx * out.messageSpacing, 40, 10000) };
      if (kind === "message") {
        const from = pids.has(s.from) ? s.from : out.participants[0].id;
        const to = pids.has(s.to) ? s.to : (out.participants[1] || out.participants[0]).id;
        out.steps.push(Object.assign(base, {
          from, to,
          label: base.label || "message",
          messageType: MESSAGE_SET.has(s.messageType) ? s.messageType : "sync"
        }));
      } else if (kind === "note") {
        out.steps.push(Object.assign(base, {
          participant: pids.has(s.participant) ? s.participant : out.participants[0].id,
          placement: NOTE_SET.has(s.placement) ? s.placement : "right",
          label: base.label || "Note"
        }));
      } else if (kind === "fragment") {
        out.steps.push(Object.assign(base, {
          fragmentType: FRAGMENT_SET.has(s.fragmentType) ? s.fragmentType : "alt",
          condition: String(s.condition || s.label || ""),
          endY: asNum(s.endY, base.y + out.messageSpacing * 2, base.y + 30, 10000)
        }));
      } else {
        out.steps.push(Object.assign(base, { label: base.label || "----" }));
      }
    });
    out.steps.sort((a, b) => a.y - b.y || a.id.localeCompare(b.id));
    out.steps.forEach((s, i) => s.y = asNum(s.y, 120 + i * out.messageSpacing, 40, 10000));
    out.height = Math.max(out.height, 180 + out.steps.length * out.messageSpacing);
    return out;
  }
  function migrate(value, previous) {
    if (value && value.schemaVersion === 2 && value.profile === "sequence-core") return normalize(value);
    if (value && typeof value.code === "string") {
      const parsed = parseMermaid(value.code, previous || DEFAULT_SPEC);
      if (parsed.spec) return normalize(parsed.spec);
    }
    if (typeof value === "string") {
      const parsed = parseMermaid(value, previous || DEFAULT_SPEC);
      if (parsed.spec) return normalize(parsed.spec);
    }
    return normalize(value || DEFAULT_SPEC);
  }
  function modelText(spec, title) {
    return toMermaid(spec, title);
  }
  function emitSource(input) {
    const spec = normalize(input);
    const parts = ["PARTICIPANTS"];
    spec.participants.forEach(p => parts.push(`${p.id} : ${p.label} | ${p.kind}${p.tag ? " | #" + p.tag : ""}`));
    parts.push("", "STEPS");
    spec.steps.forEach(s => {
      if (s.kind === "message") {
        parts.push(`${s.id} : ${s.from} -> ${s.to} | ${s.label} | ${s.messageType}${s.tag ? " | #" + s.tag : ""}`);
      } else if (s.kind === "note") {
        parts.push(`${s.id} : note ${s.placement} of ${s.participant} | ${s.label}${s.tag ? " | #" + s.tag : ""}`);
      } else if (s.kind === "fragment") {
        parts.push(`${s.id} : ${s.fragmentType} | ${s.condition || s.label}${s.tag ? " | #" + s.tag : ""}`);
      } else {
        parts.push(`${s.id} : separator | ${s.label}`);
      }
    });
    return parts.join("\n");
  }
  function parseSource(text, previous) {
    const prev = normalize(previous || DEFAULT_SPEC);
    const oldP = new Map(prev.participants.map(p => [p.id, p]));
    const oldS = new Map(prev.steps.map(s => [s.id, s]));
    const lines = String(text || "").replace(/\r/g, "").split("\n");
    let section = "", errors = [], participants = [], steps = [], y = 120;
    lines.forEach((line, index) => {
      const raw = line.trim();
      if (!raw || raw.startsWith("//") || raw.startsWith("# ")) return;
      const upper = raw.toUpperCase();
      if (upper === "PARTICIPANTS" || upper === "[PARTICIPANTS]") { section = "participants"; return; }
      if (upper === "STEPS" || upper === "[STEPS]") { section = "steps"; return; }
      if (!section) { errors.push({ line: index + 1, message: "Expected PARTICIPANTS or STEPS section" }); return; }
      const m = raw.match(/^([A-Za-z0-9_-]+)\s*:\s*(.+)$/);
      if (!m) { errors.push({ line: index + 1, message: "Expected id : value" }); return; }
      const id = cleanId(m[1], "id");
      const cols = m[2].split("|").map(x => x.trim());
      if (section === "participants") {
        const label = cols[0] || id;
        const kind = KIND_SET.has(cols[1]) ? cols[1] : "participant";
        const tag = stripTag((cols.find(c => c.startsWith("#")) || "").slice(1));
        const old = oldP.get(id) || {};
        participants.push({ id, label, kind, tag, order: participants.length + 1, color: old.color || COLORS[participants.length % COLORS.length] });
      } else {
        const head = cols[0] || "";
        const tag = stripTag((cols.find(c => c.startsWith("#")) || "").slice(1));
        const old = oldS.get(id) || {};
        let mm = head.match(/^([A-Za-z0-9_-]+)\s*[-.]*>\s*([A-Za-z0-9_-]+)$/);
        if (mm) {
          steps.push({ id, kind: "message", from: mm[1], to: mm[2], label: cols[1] || "message", messageType: MESSAGE_SET.has(cols[2]) ? cols[2] : "sync", tag, y: old.y || y });
        } else if ((mm = head.match(/^note\s+(left|right|over)\s+of\s+([A-Za-z0-9_-]+)$/i))) {
          steps.push({ id, kind: "note", placement: mm[1].toLowerCase(), participant: mm[2], label: cols[1] || "Note", tag, y: old.y || y });
        } else if (FRAGMENT_SET.has(head)) {
          steps.push({ id, kind: "fragment", fragmentType: head, condition: cols[1] || "", label: cols[1] || head, tag, y: old.y || y, endY: old.endY || y + 120 });
        } else if (head === "separator") {
          steps.push({ id, kind: "separator", label: cols[1] || "----", tag, y: old.y || y });
        } else {
          errors.push({ line: index + 1, message: "Unknown step syntax" });
        }
        y += prev.messageSpacing || DEFAULT_SPEC.messageSpacing;
      }
    });
    if (!participants.length) errors.push({ line: 1, message: "At least one participant is required" });
    const pids = new Set(participants.map(p => p.id));
    steps.forEach(s => {
      if (s.kind === "message" && (!pids.has(s.from) || !pids.has(s.to))) errors.push({ line: 1, message: `Message ${s.id} references a missing participant` });
      if (s.kind === "note" && !pids.has(s.participant)) errors.push({ line: 1, message: `Note ${s.id} references a missing participant` });
    });
    if (errors.length) return { errors };
    return { spec: normalize(Object.assign({}, prev, { participants, steps })), errors: [] };
  }
  function arrowForType(type) {
    if (type === "return") return "-->>";
    if (type === "async") return "-)";
    if (type === "create") return "->>";
    if (type === "destroy") return "-x";
    return "->>";
  }
  function typeForArrow(arrow) {
    if (/-->>|-->|--x/.test(arrow)) return "return";
    if (/\-\)/.test(arrow)) return "async";
    if (/\-x/.test(arrow)) return "destroy";
    return "sync";
  }
  function parseMessageLine(raw) {
    const colon = raw.indexOf(":");
    if (colon < 0) return null;
    const head = raw.slice(0, colon).trim(), label = raw.slice(colon + 1).trim();
    const arrows = ["-->>", "->>", "--x", "-x", "--)", "-)", "-->", "->"];
    for (const arrow of arrows) {
      const at = head.indexOf(arrow);
      if (at > 0) {
        const from = head.slice(0, at).trim();
        const to = head.slice(at + arrow.length).trim();
        if (/^[A-Za-z0-9_-]+$/.test(from) && /^[A-Za-z0-9_-]+$/.test(to)) return { from, to, arrow, label };
      }
    }
    return null;
  }
  function toMermaid(input, title) {
    const spec = normalize(input);
    const lines = [];
    if (title) lines.push("---", "title: " + String(title).replace(/\n/g, " "), "---");
    lines.push("sequenceDiagram");
    spec.participants.forEach(p => {
      const decl = p.kind === "actor" ? "actor" : "participant";
      lines.push(`  ${decl} ${p.id} as ${p.label}`);
    });
    spec.steps.forEach(s => {
      if (s.kind === "message") lines.push(`  ${s.from}${arrowForType(s.messageType)}${s.to}: ${s.label}`);
      else if (s.kind === "note") lines.push(`  Note ${s.placement} of ${s.participant}: ${s.label}`);
      else if (s.kind === "fragment") lines.push(`  ${s.fragmentType} ${s.condition || s.label || ""}`.trimEnd(), "  end");
      else if (s.kind === "separator") lines.push(`  %% ${s.label}`);
    });
    return lines.join("\n");
  }
  function parseMermaid(text, previous) {
    const prev = normalize(previous || DEFAULT_SPEC);
    const oldP = new Map(prev.participants.map(p => [p.id, p]));
    const oldS = new Map(prev.steps.map(s => [s.id, s]));
    const usedP = new Set(), usedS = new Set();
    const participants = [], steps = [], errors = [], warnings = [];
    let title = "", inFront = false, frontDone = false, seen = false, y = 120, pendingFragment = null;
    const lines = String(text || "").replace(/\r/g, "").split("\n");
    lines.forEach((line, index) => {
      const rawLine = line;
      const raw = rawLine.trim();
      if (!raw) return;
      if (raw === "---" && !frontDone && !seen) { inFront = !inFront; if (!inFront) frontDone = true; return; }
      if (inFront) { const m = raw.match(/^title\s*:\s*(.+)$/i); if (m) title = m[1].trim(); return; }
      if (raw.startsWith("%%")) return;
      if (!seen) {
        if (/^sequenceDiagram\b/i.test(raw)) { seen = true; return; }
        errors.push({ line: index + 1, message: "Expected sequenceDiagram" }); return;
      }
      let m = raw.match(/^(actor|participant)\s+([A-Za-z0-9_-]+)(?:\s+as\s+(.+))?$/i);
      if (m) {
        const id = cleanId(m[2], "p" + (participants.length + 1));
        if (usedP.has(id)) { errors.push({ line: index + 1, message: "Duplicate participant " + id }); return; }
        usedP.add(id);
        const old = oldP.get(id) || {};
        participants.push({ id, label: (m[3] || m[2]).trim(), kind: m[1].toLowerCase() === "actor" ? "actor" : (old.kind || "participant"), tag: old.tag || "", order: participants.length + 1, color: old.color || COLORS[participants.length % COLORS.length] });
        return;
      }
      const msg = parseMessageLine(raw);
      if (msg) {
        [msg.from, msg.to].forEach(label => { if (!usedP.has(label)) { usedP.add(label); participants.push({ id: label, label, kind: "participant", tag: "", order: participants.length + 1, color: COLORS[participants.length % COLORS.length] }); } });
        const semantic = `${msg.from}:${msg.to}:${msg.label}`;
        let old = Array.from(oldS.values()).find(s => s.kind === "message" && `${s.from}:${s.to}:${s.label}` === semantic) || {};
        const id = old.id && !usedS.has(old.id) ? old.id : nextId("m", steps.concat(Array.from(usedS).map(id => ({ id }))));
        usedS.add(id);
        steps.push({ id, kind: "message", from: msg.from, to: msg.to, label: msg.label || "message", tag: old.tag || "", messageType: typeForArrow(msg.arrow), y: old.y || y });
        y += prev.messageSpacing || DEFAULT_SPEC.messageSpacing;
        return;
      }
      m = raw.match(/^Note\s+(left|right|over)\s+of\s+([A-Za-z0-9_-]+)\s*:\s*(.*)$/i);
      if (m) {
        if (!usedP.has(m[2])) { usedP.add(m[2]); participants.push({ id: m[2], label: m[2], kind: "participant", tag: "", order: participants.length + 1, color: COLORS[participants.length % COLORS.length] }); }
        const old = Array.from(oldS.values()).find(s => s.kind === "note" && s.participant === m[2] && s.label === m[3]) || {};
        const id = old.id && !usedS.has(old.id) ? old.id : nextId("n", steps.concat(Array.from(usedS).map(id => ({ id }))));
        usedS.add(id);
        steps.push({ id, kind: "note", participant: m[2], placement: m[1].toLowerCase(), label: m[3].trim() || "Note", tag: old.tag || "", y: old.y || y });
        y += prev.messageSpacing || DEFAULT_SPEC.messageSpacing;
        return;
      }
      m = raw.match(/^(alt|opt|loop|par)\b\s*(.*)$/i);
      if (m) {
        const old = Array.from(oldS.values()).find(s => s.kind === "fragment" && s.fragmentType === m[1].toLowerCase() && s.condition === m[2]) || {};
        const id = old.id && !usedS.has(old.id) ? old.id : nextId("f", steps.concat(Array.from(usedS).map(id => ({ id }))));
        usedS.add(id);
        pendingFragment = { id, kind: "fragment", fragmentType: m[1].toLowerCase(), condition: m[2].trim(), label: m[2].trim(), tag: old.tag || "", y: old.y || y, endY: old.endY || y + 120 };
        steps.push(pendingFragment);
        y += prev.messageSpacing || DEFAULT_SPEC.messageSpacing;
        return;
      }
      if (/^(else|and)\b/i.test(raw)) { warnings.push({ line: index + 1, message: "Operand labels are preserved only as fragment text in this version" }); return; }
      if (/^end$/i.test(raw)) { if (pendingFragment) pendingFragment.endY = Math.max(pendingFragment.y + 80, y); pendingFragment = null; return; }
      errors.push({ line: index + 1, message: "Unsupported Mermaid sequence syntax" });
    });
    if (!seen) errors.push({ line: 1, message: "Missing sequenceDiagram header" });
    if (!participants.length) {
      participants.push(...clone(DEFAULT_SPEC.participants));
      warnings.push({ line: 1, message: "No participants found; inserted defaults" });
    }
    if (errors.length) return { errors, warnings, title };
    return { spec: normalize(Object.assign({}, prev, { participants, steps })), title, warnings, errors: [] };
  }
  function validate(input) {
    const spec = normalize(input), pids = new Set(spec.participants.map(p => p.id));
    const errors = [], warnings = [];
    const seenP = new Set(), seenS = new Set();
    spec.participants.forEach(p => { if (seenP.has(p.id)) errors.push("Duplicate participant id " + p.id); seenP.add(p.id); if (!p.label.trim()) warnings.push("Participant " + p.id + " has no label"); });
    spec.steps.forEach(s => {
      if (seenS.has(s.id)) errors.push("Duplicate step id " + s.id); seenS.add(s.id);
      if (s.kind === "message") {
        if (!pids.has(s.from) || !pids.has(s.to)) errors.push("Message " + s.id + " references a missing participant");
        if (!s.label.trim()) warnings.push("Message " + s.id + " has no label");
        if (s.from === s.to) warnings.push("Message " + s.id + " is a self-message; make sure it is intentional");
      }
      if (s.kind === "fragment" && !String(s.condition || "").trim()) warnings.push("Fragment " + s.id + " has no condition");
    });
    return { ok: !errors.length, errors, warnings };
  }
  function participantX(spec, id) {
    const p = spec.participants.find(x => x.id === id);
    const idx = Math.max(0, spec.participants.indexOf(p));
    return 110 + idx * spec.participantSpacing;
  }
  function escapeXml(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c])); }
  function svg(input, title) {
    const spec = normalize(input);
    const w = Math.max(spec.width, 230 + Math.max(0, spec.participants.length - 1) * spec.participantSpacing);
    const h = Math.max(spec.height, 180 + spec.steps.length * spec.messageSpacing);
    const defs = `<defs><marker id="seqArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#475569"/></marker><marker id="seqOpen" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M1,1 L9,5 L1,9" fill="none" stroke="#475569" stroke-width="1.8"/></marker></defs>`;
    const parts = spec.participants.map(p => {
      const x = participantX(spec, p.id), y = 54, fill = p.color || "#fff";
      return `<g><rect x="${x - 60}" y="${y}" width="120" height="42" rx="8" fill="${fill}" stroke="#475569"/><text x="${x}" y="${y + 25}" text-anchor="middle" font-weight="600">${escapeXml(p.label)}</text><text x="${x}" y="${y + 39}" text-anchor="middle" font-size="9" fill="#64748b">${escapeXml(p.kind)}</text><line x1="${x}" y1="${y + 42}" x2="${x}" y2="${h - 34}" stroke="#94a3b8" stroke-dasharray="5 5"/></g>`;
    }).join("");
    const steps = spec.steps.map(s => {
      const y = s.y;
      if (s.kind === "message") {
        const x1 = participantX(spec, s.from), x2 = participantX(spec, s.to);
        const dashed = s.messageType === "return" ? " stroke-dasharray=\"6 5\"" : "";
        const marker = s.messageType === "async" ? "seqOpen" : "seqArrow";
        const mid = (x1 + x2) / 2;
        return `<g><line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="#475569" stroke-width="1.7"${dashed} marker-end="url(#${marker})"/><rect x="${mid - Math.max(32, s.label.length * 3.2)}" y="${y - 19}" width="${Math.max(64, s.label.length * 6.4)}" height="17" rx="4" fill="#fff" stroke="#e5e7eb"/><text x="${mid}" y="${y - 6}" text-anchor="middle" font-size="11">${escapeXml(s.label)}</text></g>`;
      }
      if (s.kind === "note") {
        const x = participantX(spec, s.participant) + (s.placement === "left" ? -150 : s.placement === "right" ? 30 : -70);
        return `<g><rect x="${x}" y="${y - 24}" width="140" height="46" rx="6" fill="#fff7ed" stroke="#d97706"/><text x="${x + 8}" y="${y + 3}" font-size="11">${escapeXml(s.label)}</text></g>`;
      }
      if (s.kind === "fragment") {
        return `<g><rect x="38" y="${y - 22}" width="${w - 76}" height="${Math.max(80, (s.endY || y + 100) - y)}" rx="6" fill="none" stroke="#64748b"/><path d="M38 ${y - 22} h110 l-18 24 h-92 z" fill="#f8fafc" stroke="#64748b"/><text x="48" y="${y - 5}" font-weight="600" font-size="11">${escapeXml(s.fragmentType)} ${escapeXml(s.condition || "")}</text></g>`;
      }
      return `<g><line x1="50" y1="${y}" x2="${w - 50}" y2="${y}" stroke="#cbd5e1" stroke-dasharray="2 4"/><text x="${w / 2}" y="${y - 5}" text-anchor="middle" font-size="11" fill="#64748b">${escapeXml(s.label)}</text></g>`;
    }).join("");
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${defs}<rect width="100%" height="100%" fill="#fff"/>${title ? `<text x="20" y="28" font-size="14" font-weight="600">${escapeXml(title)}</text>` : ""}${parts}${steps}</svg>`;
  }
  root.SequenceDiagramCore = { DEFAULT_SPEC, COLORS, clone, cleanId, nextId, normalize, migrate, modelText, emitSource, parseSource, toMermaid, parseMermaid, validate, svg };
})(typeof window !== "undefined" ? window : globalThis);

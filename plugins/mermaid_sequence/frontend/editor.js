"use strict";
(function () {
  const Core = window.SequenceDiagramCore;
  const $ = sel => document.querySelector(sel);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));
  const S = {
    title: "Sequence diagram", spec: Core.normalize(Core.DEFAULT_SPEC), dirty: false, tab: "properties",
    selected: null, tool: "select", messageType: "sync", zoom: .85, history: [], future: [],
    sourceDraft: { text: "", dirty: false, diagnostics: null },
    mermaidDraft: { text: "", dirty: false, diagnostics: null },
    ai: { prompt: "", last: "", proposal: null, history: null, loadingHistory: false, historyScope: "model" },
    drag: null
  };
  function setDirty(v) { S.dirty = !!v; window.SequenceDiagramHost && window.SequenceDiagramHost.dirty(S.dirty); }
  function pushHistory() { S.history.push(Core.clone(S.spec)); if (S.history.length > 80) S.history.shift(); S.future = []; }
  function mutate(fn) { pushHistory(); fn(); S.spec = Core.normalize(S.spec); syncDrafts(); setDirty(true); render(); }
  function syncDrafts() {
    if (!S.sourceDraft.dirty) S.sourceDraft.text = Core.emitSource(S.spec);
    if (!S.mermaidDraft.dirty) S.mermaidDraft.text = Core.toMermaid(S.spec, S.title);
  }
  function toast(text) { const t = $("#toast"); t.textContent = text; t.classList.add("show"); clearTimeout(toast.timer); toast.timer = setTimeout(() => t.classList.remove("show"), 1900); }
  function byId(kind, id) {
    if (kind === "participant") return S.spec.participants.find(x => x.id === id);
    return S.spec.steps.find(x => x.id === id);
  }
  function selectedObj() { return S.selected ? byId(S.selected.kind, S.selected.id) : null; }
  function select(kind, id) { S.selected = kind && id ? { kind, id } : null; render(); }
  function participantX(id) {
    const idx = Math.max(0, S.spec.participants.findIndex(p => p.id === id));
    return 110 + idx * S.spec.participantSpacing;
  }
  function stepY(index) { return 120 + index * S.spec.messageSpacing; }
  function layoutSteps() { S.spec.steps.sort((a, b) => a.y - b.y || a.id.localeCompare(b.id)).forEach((s, i) => s.y = stepY(i)); }
  function addParticipant(kind) {
    mutate(() => {
      const id = Core.nextId(kind === "actor" ? "actor" : "p", S.spec.participants);
      S.spec.participants.push({ id, label: kind === "actor" ? "Actor" : "Participant", tag: "", kind, order: S.spec.participants.length + 1, color: Core.COLORS[S.spec.participants.length % Core.COLORS.length] });
    });
    select("participant", S.spec.participants[S.spec.participants.length - 1].id);
  }
  function addMessage(type) {
    mutate(() => {
      if (S.spec.participants.length < 2) {
        S.spec.participants.push({ id: "app", label: "App", tag: "", kind: "participant", order: 2, color: "#e6f1fb" });
      }
      const from = S.spec.participants[0].id, to = S.spec.participants[1].id;
      const id = Core.nextId("m", S.spec.steps);
      S.spec.steps.push({ id, kind: "message", from, to, label: type === "return" ? "response" : "message", tag: "", messageType: type, y: stepY(S.spec.steps.length) });
    });
    select("step", S.spec.steps[S.spec.steps.length - 1].id);
  }
  function addNote() {
    mutate(() => {
      const id = Core.nextId("n", S.spec.steps);
      S.spec.steps.push({ id, kind: "note", participant: S.spec.participants[0].id, placement: "right", label: "Note", tag: "", y: stepY(S.spec.steps.length) });
    });
    select("step", S.spec.steps[S.spec.steps.length - 1].id);
  }
  function addFragment(type) {
    mutate(() => {
      const y = stepY(S.spec.steps.length), id = Core.nextId("f", S.spec.steps);
      S.spec.steps.push({ id, kind: "fragment", fragmentType: type, condition: type === "alt" ? "condition" : "", label: type, tag: "", y, endY: y + 120 });
    });
    select("step", S.spec.steps[S.spec.steps.length - 1].id);
  }
  function deleteSelected() {
    if (!S.selected) return;
    mutate(() => {
      if (S.selected.kind === "participant") {
        const id = S.selected.id;
        if (S.spec.participants.length <= 1) return;
        S.spec.participants = S.spec.participants.filter(p => p.id !== id);
        const fallback = S.spec.participants[0].id;
        S.spec.steps = S.spec.steps.filter(s => !(s.kind === "note" && s.participant === id)).map(s => s.kind === "message" ? Object.assign(s, { from: s.from === id ? fallback : s.from, to: s.to === id ? fallback : s.to }) : s);
      } else {
        S.spec.steps = S.spec.steps.filter(s => s.id !== S.selected.id);
      }
      S.selected = null; layoutSteps();
    });
  }
  function setField(path, value, quiet) {
    const obj = selectedObj(); if (!obj) return;
    if (!quiet) pushHistory();
    obj[path] = value;
    S.spec = Core.normalize(S.spec);
    syncDrafts(); setDirty(true);
    if (!quiet) render(); else renderStageAndNav();
  }
  function renderPalette() {
    $("#participantPalette").innerHTML = [
      ["actor", "Actor", "♙"], ["participant", "Participant", "▭"], ["boundary", "Boundary", "◫"], ["control", "Control", "◇"], ["database", "Database", "◉"]
    ].map(([k, l, icon]) => `<button class="tile" data-add-participant="${k}"><b>${icon}</b><small>${l}</small></button>`).join("");
    $("#messagePalette").innerHTML = ["sync", "async", "return", "create", "destroy"].map(t => `<button class="relation ${S.messageType === t ? "on" : ""}" data-message-type="${t}">${t}</button>`).join("") +
      `<button class="relation" data-add-note>Note</button><button class="relation" data-add-fragment="alt">Alt fragment</button><button class="relation" data-add-fragment="loop">Loop fragment</button>`;
    $("#patterns").innerHTML = `<button class="pattern" data-pattern="api"><b>API call</b><small>actor → app → service → db</small></button><button class="pattern" data-pattern="alt"><b>Success / failure</b><small>add alt-style branch starter</small></button>`;
  }
  function renderStageAndNav() { renderStage(); renderNav(); }
  function renderStage() {
    const spec = S.spec, z = S.zoom, w = Math.max(spec.width, 230 + (spec.participants.length - 1) * spec.participantSpacing), h = Math.max(spec.height, 190 + spec.steps.length * spec.messageSpacing);
    const defs = `<defs><pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="#f1f5f9" stroke-width="1"/></pattern><marker id="seqArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#475569"/></marker><marker id="seqOpen" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M1,1 L9,5 L1,9" fill="none" stroke="#475569" stroke-width="1.8"/></marker></defs>`;
    const parts = spec.participants.map(p => {
      const x = participantX(p.id), sel = S.selected && S.selected.kind === "participant" && S.selected.id === p.id ? " selected" : "";
      return `<g class="seq-participant${sel}" data-participant="${esc(p.id)}" transform="translate(${x},54)"><rect x="-62" y="0" width="124" height="44" rx="8" fill="${esc(p.color)}" stroke="#475569"/><text y="24" text-anchor="middle" font-weight="600">${esc(p.label)}</text><text y="38" text-anchor="middle" font-size="9" fill="#64748b">${esc(p.kind)}</text><line class="seq-lifeline" x1="0" y1="44" x2="0" y2="${h - 88}"/></g>`;
    }).join("");
    const steps = spec.steps.map(s => {
      const sel = S.selected && S.selected.kind === "step" && S.selected.id === s.id ? " selected" : "";
      if (s.kind === "message") {
        const x1 = participantX(s.from), x2 = participantX(s.to), mid = (x1 + x2) / 2, bw = Math.max(64, s.label.length * 6.4), marker = s.messageType === "async" ? "seqOpen" : "seqArrow", dash = s.messageType === "return" ? " stroke-dasharray=\"6 5\"" : "";
        return `<g class="seq-step${sel}" data-step="${esc(s.id)}"><line class="seq-message-hit" x1="${x1}" y1="${s.y}" x2="${x2}" y2="${s.y}"/><line class="seq-line" x1="${x1}" y1="${s.y}" x2="${x2}" y2="${s.y}" stroke="#475569" stroke-width="1.7"${dash} marker-end="url(#${marker})"/><rect x="${mid - bw / 2}" y="${s.y - 20}" width="${bw}" height="17" rx="4" fill="#fff" stroke="#e5e7eb"/><text class="seq-label" x="${mid}" y="${s.y - 7}" text-anchor="middle">${esc(s.label)}</text></g>`;
      }
      if (s.kind === "note") {
        const x = participantX(s.participant) + (s.placement === "left" ? -154 : s.placement === "right" ? 30 : -70);
        return `<g class="seq-step${sel}" data-step="${esc(s.id)}"><rect class="seq-note" x="${x}" y="${s.y - 24}" width="145" height="48" rx="6"/><text x="${x + 8}" y="${s.y + 3}" font-size="11">${esc(s.label)}</text></g>`;
      }
      if (s.kind === "fragment") {
        return `<g class="seq-step${sel}" data-step="${esc(s.id)}"><rect class="seq-fragment" x="36" y="${s.y - 24}" width="${w - 72}" height="${Math.max(82, (s.endY || s.y + 120) - s.y)}" rx="7"/><path class="seq-fragment-tab" d="M36 ${s.y - 24} h118 l-20 25 h-98 z"/><text x="48" y="${s.y - 7}" font-size="11" font-weight="600">${esc(s.fragmentType)} ${esc(s.condition || "")}</text></g>`;
      }
      return `<g class="seq-step${sel}" data-step="${esc(s.id)}"><line x1="50" y1="${s.y}" x2="${w - 50}" y2="${s.y}" stroke="#cbd5e1" stroke-dasharray="2 4"/><text x="${w / 2}" y="${s.y - 6}" text-anchor="middle" fill="#64748b">${esc(s.label)}</text></g>`;
    }).join("");
    $("#stage").innerHTML = `<svg id="seqSvg" width="${w * z}" height="${h * z}" viewBox="0 0 ${w} ${h}">${defs}<rect width="100%" height="100%" fill="url(#grid)"/>${parts}${steps}</svg>`;
    $("#zoomLevel").textContent = Math.round(z * 100) + "%";
    bindStage();
  }
  function bindStage() {
    $("#stage").querySelectorAll("[data-participant]").forEach(el => {
      el.onclick = e => { e.stopPropagation(); select("participant", el.dataset.participant); };
      el.onpointerdown = e => { S.drag = { type: "participant", id: el.dataset.participant, x: e.clientX }; el.setPointerCapture(e.pointerId); };
      el.onpointermove = e => { if (!S.drag || S.drag.id !== el.dataset.participant || Math.abs(e.clientX - S.drag.x) < 28) return; el.classList.add("seq-dragging"); };
      el.onpointerup = e => {
        if (!S.drag || S.drag.id !== el.dataset.participant) return;
        const dx = e.clientX - S.drag.x, id = S.drag.id; S.drag = null; el.classList.remove("seq-dragging");
        if (Math.abs(dx) < 45) return;
        mutate(() => {
          const arr = S.spec.participants, idx = arr.findIndex(p => p.id === id), ni = Math.max(0, Math.min(arr.length - 1, idx + (dx > 0 ? 1 : -1)));
          const [p] = arr.splice(idx, 1); arr.splice(ni, 0, p); arr.forEach((p, i) => p.order = i + 1);
        });
      };
    });
    $("#stage").querySelectorAll("[data-step]").forEach(el => {
      el.onclick = e => { e.stopPropagation(); select("step", el.dataset.step); };
      el.onpointerdown = e => { S.drag = { type: "step", id: el.dataset.step, y: e.clientY }; el.setPointerCapture(e.pointerId); };
      el.onpointerup = e => {
        if (!S.drag || S.drag.id !== el.dataset.step) return;
        const dy = e.clientY - S.drag.y, id = S.drag.id; S.drag = null;
        if (Math.abs(dy) < 32) return;
        mutate(() => {
          const arr = S.spec.steps.sort((a, b) => a.y - b.y), idx = arr.findIndex(s => s.id === id), ni = Math.max(0, Math.min(arr.length - 1, idx + (dy > 0 ? 1 : -1)));
          const [s] = arr.splice(idx, 1); arr.splice(ni, 0, s); layoutSteps();
        });
      };
    });
    $("#stage").onclick = () => select(null, null);
  }
  function input(name, value, attrs) { return `<input data-field="${name}" value="${esc(value)}" ${attrs || ""}>`; }
  function field(label, html) { return `<div class="field"><label>${label}</label>${html}</div>`; }
  function options(values, value) { return values.map(v => `<option value="${esc(v)}" ${v === value ? "selected" : ""}>${esc(v)}</option>`).join(""); }
  function propertiesHtml() {
    const obj = selectedObj(), validation = Core.validate(S.spec);
    if (!obj) return `<div class="tabbody"><h4>Diagram</h4>${field("Canvas size", `<div class="split"><input data-diagram="width" type="number" value="${S.spec.width}"><input data-diagram="height" type="number" value="${S.spec.height}"></div>`)}${field("Spacing", `<div class="split"><input data-diagram="participantSpacing" type="number" value="${S.spec.participantSpacing}"><input data-diagram="messageSpacing" type="number" value="${S.spec.messageSpacing}"></div>`)}<div class="buttons"><button class="primary" data-auto>Auto-arrange</button><button class="small" data-add-message>+ Message</button></div><div class="validation ${validation.ok ? "" : "error"}">${validation.errors.concat(validation.warnings).map(esc).join("<br>") || "No validation issues."}</div></div>`;
    if (S.selected.kind === "participant") return `<div class="tabbody"><h4>Participant</h4>${field("Label", input("label", obj.label))}${field("Tag", input("tag", obj.tag, 'placeholder="optional"'))}${field("Kind", `<select data-field="kind">${options(["actor", "participant", "boundary", "control", "entity", "database"], obj.kind)}</select>`)}${field("Color", `<div class="color-row"><input data-field="color" type="color" value="${esc(obj.color || "#ffffff")}"><input data-field="color" value="${esc(obj.color || "#ffffff")}"></div>`)}${field("Order", `<input data-field="order" type="number" value="${esc(obj.order)}">`)}<button class="danger" data-delete>Delete participant</button></div>`;
    if (obj.kind === "message") return `<div class="tabbody"><h4>Message</h4>${field("Label", input("label", obj.label))}${field("Tag", input("tag", obj.tag))}${field("From", `<select data-field="from">${options(S.spec.participants.map(p => p.id), obj.from)}</select>`)}${field("To", `<select data-field="to">${options(S.spec.participants.map(p => p.id), obj.to)}</select>`)}${field("Message type", `<select data-field="messageType">${options(["sync", "async", "return", "create", "destroy"], obj.messageType)}</select>`)}<button class="danger" data-delete>Delete message</button></div>`;
    if (obj.kind === "note") return `<div class="tabbody"><h4>Note</h4>${field("Text", `<textarea data-field="label">${esc(obj.label)}</textarea>`)}${field("Participant", `<select data-field="participant">${options(S.spec.participants.map(p => p.id), obj.participant)}</select>`)}${field("Placement", `<select data-field="placement">${options(["left", "right", "over"], obj.placement)}</select>`)}<button class="danger" data-delete>Delete note</button></div>`;
    return `<div class="tabbody"><h4>Fragment</h4>${field("Type", `<select data-field="fragmentType">${options(["alt", "opt", "loop", "par"], obj.fragmentType)}</select>`)}${field("Condition", input("condition", obj.condition || ""))}<button class="danger" data-delete>Delete fragment</button></div>`;
  }
  function diagnosticsHtml(diag) {
    if (!diag) return "";
    const errors = (diag.errors || []).map(e => `<li>Line ${e.line || "?"}: ${esc(e.message || e)}</li>`).join("");
    const warnings = (diag.warnings || []).map(e => `<li>Line ${e.line || "?"}: ${esc(e.message || e)}</li>`).join("");
    return `<div class="validation ${errors ? "error" : ""}"><b>${errors ? "Nothing changed" : "Applied with notes"}</b><ul>${errors}${warnings}</ul></div>`;
  }
  function sourceHtml() {
    return `<div class="tabbody"><div class="source-head">Diagram as source · edit freely, then update</div><div class="codebox"><div class="codehead"><b>SOURCE</b><span>participants and steps with stable IDs</span>${S.sourceDraft.dirty ? '<button data-discard-source>Discard</button>' : ""}<button class="${S.sourceDraft.dirty ? "dirty" : ""}" data-apply-source>Update</button></div><textarea id="sourceText" rows="18">${esc(S.sourceDraft.text)}</textarea></div>${diagnosticsHtml(S.sourceDraft.diagnostics)}<p class="source-note">Canvas edits refresh this text while it is clean. Dirty drafts are preserved across tab changes and must be applied or discarded before saving.</p></div>`;
  }
  function mermaidHtml() {
    return `<div class="tabbody"><div class="source-head">Mermaid sequence code · developer friendly view</div><div class="codebox"><div class="codehead"><b>MERMAID</b><span>sequenceDiagram subset with participants, messages, notes and basic fragments</span>${S.mermaidDraft.dirty ? '<button data-discard-mermaid>Discard</button>' : ""}<button class="${S.mermaidDraft.dirty ? "dirty" : ""}" data-apply-mermaid>Update</button></div><textarea id="mermaidText" rows="18">${esc(S.mermaidDraft.text)}</textarea></div>${diagnosticsHtml(S.mermaidDraft.diagnostics)}<p class="mermaid-help">Unsupported Mermaid syntax fails atomically so existing canvas content is not silently lost.</p></div>`;
  }
  function aiHistoryHtml() {
    if (S.ai.loadingHistory) return `<div class="ai-empty">Loading conversation…</div>`;
    if (!S.ai.history || !S.ai.history.length) return `<div class="ai-empty">No recent conversation yet.</div>`;
    return `<div class="ai-chat">${S.ai.history.map(t => `<div class="ai-turn ${t.role === "user" ? "user" : "assistant"}"><div class="ai-turn-text">${esc(t.content || t.text || "")}</div><div class="ai-turn-meta">${esc(t.role || "")}</div></div>`).join("")}</div>`;
  }
  function copilotHtml() {
    return `<div class="tabbody copilot"><div class="ai-ground"><span>✦ Grounded in the current sequence diagram and section context.</span><button data-history-open>History</button></div><textarea class="ai-prompt" id="aiPrompt" placeholder="Ask about this sequence or describe a change">${esc(S.ai.prompt)}</textarea><div class="ai-actions"><button data-ai="answer">Ask</button><button data-ai="sequence_generate">Generate / edit</button><button data-ai="sequence_review">Review</button></div><p class="muted">Ask and Review never change the diagram. Generate / edit requires Apply.</p>${S.ai.last ? `<div class="ai-result">${esc(S.ai.last)}</div>` : ""}${S.ai.proposal ? `<div class="proposal-actions"><button class="primary" data-apply-ai>Apply proposal</button><button class="small" data-discard-ai>Discard</button></div>` : ""}<div class="ai-transcript-head">Recent conversation</div><div id="aiTranscript">${aiHistoryHtml()}</div></div>`;
  }
  function railHtml() {
    return `<div class="tabs">${["properties", "source", "mermaid", "copilot"].map(t => `<button class="tab ${S.tab === t ? "on" : ""}" data-tab="${t}">${t === "properties" ? "Properties" : t[0].toUpperCase() + t.slice(1)}</button>`).join("")}</div>` +
      (S.tab === "properties" ? propertiesHtml() : S.tab === "source" ? sourceHtml() : S.tab === "mermaid" ? mermaidHtml() : copilotHtml());
  }
  function renderRail() { $("#rail").innerHTML = railHtml(); bindRail(); }
  function renderNav() { $("#nav").innerHTML = `Model in <b>${esc(S.title)}</b> · ${S.spec.participants.length} participants · ${S.spec.steps.length} steps<span class="spacer"></span><button class="small" data-explain>Explain into prose</button>`; }
  function render() {
    $("#nameInput").value = S.title;
    renderPalette(); renderStage(); renderRail(); renderNav();
    $("#selectTool").classList.toggle("on", S.tool === "select"); $("#messageTool").classList.toggle("on", S.tool === "message");
  }
  function bindRail() {
    $("#rail").querySelectorAll("[data-tab]").forEach(b => b.onclick = () => { S.tab = b.dataset.tab; if (S.tab === "copilot") requestHistory("model"); render(); });
    $("#rail").querySelectorAll("[data-field]").forEach(el => {
      el.onchange = () => setField(el.dataset.field, el.type === "number" ? Number(el.value) : el.value);
      el.oninput = () => { if (["INPUT", "TEXTAREA"].includes(el.tagName) && el.type !== "number" && el.type !== "color") setField(el.dataset.field, el.value, true); };
    });
    $("#rail").querySelectorAll("[data-diagram]").forEach(el => el.onchange = () => mutate(() => { S.spec[el.dataset.diagram] = Number(el.value); }));
    const del = $("#rail [data-delete]"); if (del) del.onclick = deleteSelected;
    const auto = $("#rail [data-auto]"); if (auto) auto.onclick = () => mutate(() => layoutSteps());
    const addMsg = $("#rail [data-add-message]"); if (addMsg) addMsg.onclick = () => addMessage(S.messageType);
    const src = $("#sourceText"); if (src) src.oninput = () => { S.sourceDraft.text = src.value; S.sourceDraft.dirty = true; S.sourceDraft.diagnostics = null; const b = $("#rail [data-apply-source]"); if (b) b.classList.add("dirty"); };
    const applySrc = $("#rail [data-apply-source]"); if (applySrc) applySrc.onclick = () => { const res = Core.parseSource(S.sourceDraft.text, S.spec); S.sourceDraft.diagnostics = res; if (res.spec) { pushHistory(); S.spec = Core.normalize(res.spec); S.sourceDraft.dirty = false; S.sourceDraft.diagnostics = res.warnings && res.warnings.length ? res : null; syncDrafts(); setDirty(true); } render(); };
    const discardSrc = $("#rail [data-discard-source]"); if (discardSrc) discardSrc.onclick = () => { S.sourceDraft.dirty = false; S.sourceDraft.diagnostics = null; syncDrafts(); render(); };
    const mer = $("#mermaidText"); if (mer) mer.oninput = () => { S.mermaidDraft.text = mer.value; S.mermaidDraft.dirty = true; S.mermaidDraft.diagnostics = null; const b = $("#rail [data-apply-mermaid]"); if (b) b.classList.add("dirty"); };
    const applyMer = $("#rail [data-apply-mermaid]"); if (applyMer) applyMer.onclick = () => { const res = Core.parseMermaid(S.mermaidDraft.text, S.spec); S.mermaidDraft.diagnostics = res; if (res.spec) { pushHistory(); S.spec = Core.normalize(res.spec); if (res.title) S.title = res.title; S.mermaidDraft.dirty = false; S.mermaidDraft.diagnostics = res.warnings && res.warnings.length ? res : null; syncDrafts(); setDirty(true); } render(); };
    const discardMer = $("#rail [data-discard-mermaid]"); if (discardMer) discardMer.onclick = () => { S.mermaidDraft.dirty = false; S.mermaidDraft.diagnostics = null; syncDrafts(); render(); };
    const aiPrompt = $("#aiPrompt"); if (aiPrompt) aiPrompt.oninput = () => S.ai.prompt = aiPrompt.value;
    $("#rail").querySelectorAll("[data-ai]").forEach(b => b.onclick = () => askAi(b.dataset.ai));
    const applyAi = $("#rail [data-apply-ai]"); if (applyAi) applyAi.onclick = () => { if (!S.ai.proposal) return; pushHistory(); S.spec = Core.normalize(S.ai.proposal); S.ai.proposal = null; syncDrafts(); setDirty(true); toast("Proposal applied"); render(); };
    const discardAi = $("#rail [data-discard-ai]"); if (discardAi) discardAi.onclick = () => { S.ai.proposal = null; render(); };
    const historyOpen = $("#rail [data-history-open]"); if (historyOpen) historyOpen.onclick = openHistory;
  }
  function bindChrome() {
    $("#nameInput").onchange = e => { S.title = e.target.value || "Sequence diagram"; syncDrafts(); setDirty(true); render(); };
    $("#selectTool").onclick = () => { S.tool = "select"; render(); };
    $("#messageTool").onclick = () => addMessage(S.messageType);
    $("#arrangeBtn").onclick = () => mutate(() => layoutSteps());
    $("#undoBtn").onclick = () => { if (!S.history.length) return; S.future.push(Core.clone(S.spec)); S.spec = Core.normalize(S.history.pop()); syncDrafts(); setDirty(true); render(); };
    $("#redoBtn").onclick = () => { if (!S.future.length) return; S.history.push(Core.clone(S.spec)); S.spec = Core.normalize(S.future.pop()); syncDrafts(); setDirty(true); render(); };
    $("#fitBtn").onclick = () => { S.zoom = .85; renderStage(); };
    $("#zoomOut").onclick = () => { S.zoom = Math.max(.35, S.zoom - .1); renderStage(); };
    $("#zoomIn").onclick = () => { S.zoom = Math.min(1.8, S.zoom + .1); renderStage(); };
    $("#modalClose").onclick = () => $("#modal").classList.remove("show");
    document.body.addEventListener("click", e => {
      const ap = e.target.closest("[data-add-participant]"); if (ap) addParticipant(ap.dataset.addParticipant);
      const mt = e.target.closest("[data-message-type]"); if (mt) { S.messageType = mt.dataset.messageType; renderPalette(); }
      if (e.target.closest("[data-add-note]")) addNote();
      const fr = e.target.closest("[data-add-fragment]"); if (fr) addFragment(fr.dataset.addFragment);
      const pat = e.target.closest("[data-pattern]"); if (pat) insertPattern(pat.dataset.pattern);
    });
  }
  function insertPattern(kind) {
    mutate(() => {
      if (kind === "api") {
        S.spec.participants = [
          { id: "user", label: "User", tag: "customer", kind: "actor", order: 1, color: "#e1f5ee" },
          { id: "app", label: "App", tag: "system", kind: "participant", order: 2, color: "#e6f1fb" },
          { id: "service", label: "Service", tag: "api", kind: "control", order: 3, color: "#eef2ff" },
          { id: "db", label: "Database", tag: "data", kind: "database", order: 4, color: "#fff7ed" }
        ];
        S.spec.steps.push({ id: Core.nextId("m", S.spec.steps), kind: "message", from: "user", to: "app", label: "request", tag: "", messageType: "sync", y: stepY(S.spec.steps.length) });
        S.spec.steps.push({ id: Core.nextId("m", S.spec.steps), kind: "message", from: "app", to: "service", label: "call API", tag: "", messageType: "sync", y: stepY(S.spec.steps.length) });
        S.spec.steps.push({ id: Core.nextId("m", S.spec.steps), kind: "message", from: "service", to: "db", label: "query", tag: "", messageType: "sync", y: stepY(S.spec.steps.length) });
      } else {
        const y = stepY(S.spec.steps.length);
        S.spec.steps.push({ id: Core.nextId("f", S.spec.steps), kind: "fragment", fragmentType: "alt", condition: "success", label: "success", tag: "", y, endY: y + 150 });
      }
      layoutSteps();
    });
  }
  function askAi(skill) {
    const prompt = (S.ai.prompt || "").trim();
    if (!prompt) { toast("Type a question or change request first"); return; }
    S.ai.last = "Thinking…"; S.ai.proposal = null; render();
    window.SequenceDiagramHost.ai(skill, prompt, Core.modelText(S.spec, S.title));
  }
  function showAiResult(result) {
    const answer = result && (result.answer || result.text || result.message) || "";
    S.ai.last = answer || "Done.";
    S.ai.proposal = null;
    const code = result && result.model && result.model.spec && result.model.spec.code || result && result.spec && result.spec.code || "";
    if (code) {
      const parsed = Core.parseMermaid(code, S.spec);
      if (parsed.spec) { S.ai.proposal = parsed.spec; S.ai.last += "\n\nA diagram proposal is ready. Apply it if it looks right."; }
      else S.ai.last += "\n\nThe proposed Mermaid could not be parsed:\n" + (parsed.errors || []).map(e => `Line ${e.line}: ${e.message}`).join("\n");
    }
    render();
  }
  function requestHistory(scope) {
    if (!window.SequenceDiagramHost || S.ai.loadingHistory) return;
    S.ai.loadingHistory = true; S.ai.historyScope = scope || "model"; renderRail();
    window.SequenceDiagramHost.history(S.ai.historyScope, 10, "recent");
  }
  function showAiHistory(payload) {
    S.ai.loadingHistory = false;
    S.ai.history = payload && (payload.turns || payload.history || payload.messages) || [];
    renderRail();
  }
  function openHistory() {
    requestHistory(S.ai.historyScope || "model");
    $("#modalTitle").textContent = "Conversation history";
    $("#modalBody").innerHTML = `<div class="history-filter"><button class="on" data-hscope="model">This diagram</button><button data-hscope="document">Whole document</button></div><div id="modalHistory">${aiHistoryHtml()}</div>`;
    $("#modal").classList.add("show");
    $("#modalBody").querySelectorAll("[data-hscope]").forEach(b => b.onclick = () => { S.ai.historyScope = b.dataset.hscope; requestHistory(S.ai.historyScope); $("#modalBody").innerHTML = `<div id="modalHistory">${aiHistoryHtml()}</div>`; });
  }
  window.SequenceDiagramEditor = {
    load(payload) {
      S.title = payload.title || payload.name || S.title;
      S.spec = Core.migrate(payload.spec || payload.model || payload);
      S.history = []; S.future = []; S.sourceDraft = { text: "", dirty: false, diagnostics: null }; S.mermaidDraft = { text: "", dirty: false, diagnostics: null };
      syncDrafts(); setDirty(false); bindChrome(); render();
    },
    getTitle: () => S.title,
    setTitle(title) { S.title = title || S.title; syncDrafts(); render(); },
    getSpec: () => Core.normalize(S.spec),
    setSpec(spec) { S.spec = Core.migrate(spec, S.spec); S.sourceDraft.dirty = false; S.mermaidDraft.dirty = false; syncDrafts(); setDirty(false); render(); },
    getSVG: () => Core.svg(S.spec, S.title),
    isDirty: () => S.dirty,
    markSaved() { setDirty(false); },
    requestSave() { if (S.sourceDraft.dirty || S.mermaidDraft.dirty) { toast("Apply or discard text changes before saving"); return false; } return true; },
    showAiResult, showAiHistory,
    destroy() {}
  };
})();

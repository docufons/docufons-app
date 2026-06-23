// DocuFons plugin bridge. The editor above deliberately remains the tested,
// self-contained canvas; this adapter is its only integration surface.
(function () {
  const CHANNEL = "docufons:model-plugin";
  const PROTOCOL_VERSION = 1;
  const PLUGIN_ID = "arch-canvas";
  const clone = value => JSON.parse(JSON.stringify(value));
  let origin = { sectionNumber: "", sectionTitle: "", documentTitle: "", contentBlockId: "" };
  let pendingProposal = null;
  let instanceId = null;
  let initialized = false;
  let dirty = false;
  let aiSequence = 0;

  function send(type, payload, requestId) {
    parent.postMessage({ channel: CHANNEL, protocolVersion: PROTOCOL_VERSION, pluginId: PLUGIN_ID,
      instanceId, type, requestId: requestId || null, payload: payload || {} }, location.origin);
  }

  const colorMap = {
    teal: ["#e8f4ef", "#0f6e56"], coral: ["#faece7", "#993c1d"],
    purple: ["#f1ebfb", "#7c3aed"], blue: ["#eaf0fc", "#2563eb"],
    amber: ["#f8efe2", "#b45309"], green: ["#e8f4ef", "#1b9e4b"],
    pink: ["#fbeaef", "#be123c"], red: ["#fbeaea", "#a32d2d"],
    gray: ["#eef1f5", "#475569"]
  };

  function oldToNew(spec) {
    const ns = Array.isArray(spec && spec.nodes) ? spec.nodes : [];
    const containers = ns.filter(n => n && n.type === "container");
    const blocks = ns.filter(Boolean).map(n => {
      const colors = colorMap[n.color] || ["#ffffff", "#475569"];
      const b = {
        id: String(n.id), label: String(n.title || n.id), shape: "rounded",
        tag: String(n.subtitle || ""), icon: "", parent: null,
        x: Number(n.x) || 0, y: Number(n.y) || 0,
        w: Number(n.w) || 170, h: Number(n.h) || 60,
        fill: colors[0], stroke: colors[1], dashed: n.type === "container",
        metadata: { legacy: clone(n) }
      };
      return b;
    });
    blocks.forEach(b => {
      const choices = containers.filter(c => String(c.id) !== b.id &&
        b.x + b.w / 2 >= c.x && b.x + b.w / 2 <= c.x + c.w &&
        b.y + b.h / 2 >= c.y && b.y + b.h / 2 <= c.y + c.h);
      choices.sort((a, z) => (a.w * a.h) - (z.w * z.h));
      if (choices[0]) b.parent = String(choices[0].id);
    });
    return {
      schemaVersion: 2,
      width: Number(spec && spec.width) || 1180,
      height: Number(spec && spec.height) || 760,
      blocks,
      connectors: (Array.isArray(spec && spec.edges) ? spec.edges : []).map((e, i) => ({
        id: String(e.id || ("c" + (i + 1))), from: String(e.from), to: String(e.to),
        label: String(e.label || ""), routing: "orthogonal",
        stroke: "#6b7280", dashed: e.style === "dashed", fa: null, ta: null,
        metadata: { legacy: clone(e) }
      }))
    };
  }

  function normalize(spec) {
    if (spec && Array.isArray(spec.blocks)) {
      return {
        schemaVersion: 2,
        width: Number(spec.width) || 1180,
        height: Number(spec.height) || 760,
        blocks: clone(spec.blocks), connectors: clone(spec.connectors || [])
      };
    }
    return oldToNew(spec || {});
  }

  function currentSpec() {
    return { schemaVersion: 2, width: canvas.w, height: canvas.h,
      blocks: clone(model.blocks), connectors: clone(model.connectors) };
  }

  function setSpec(spec) {
    const n = normalize(spec);
    canvas.w = n.width; canvas.h = n.height;
    model.blocks.splice(0, model.blocks.length, ...n.blocks);
    model.connectors.splice(0, model.connectors.length, ...n.connectors);
    S.sel = null; S.selType = null; S.tab = "Properties"; S.dirty = { B: false, C: false };
    HIST = []; HI = -1;
    buildStage(); renderRail(); renderNav(); syncCode(); pushHist(); updateUndoBtns();
  }

  function svgFor(spec) {
    const previous = currentSpec();
    const n = normalize(spec);
    canvas.w = n.width; canvas.h = n.height;
    model.blocks.splice(0, model.blocks.length, ...n.blocks);
    model.connectors.splice(0, model.connectors.length, ...n.connectors);
    const defs = '<defs><marker id="ar" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1 1L9 5L1 9" fill="none" stroke="context-stroke" stroke-width="1.6"/></marker></defs>';
    const body = model.blocks.filter(b => hasChildren(b.id)).sort((a,b) => depthOf(a)-depthOf(b)).map(blockMarkup).join("") +
      model.connectors.map(connMarkup).join("") + model.blocks.filter(b => !hasChildren(b.id)).map(blockMarkup).join("");
    const out = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.w}" height="${canvas.h}" viewBox="0 0 ${canvas.w} ${canvas.h}">${defs}<rect width="100%" height="100%" fill="#fff"/>${body}</svg>`;
    canvas.w = previous.width; canvas.h = previous.height;
    model.blocks.splice(0, model.blocks.length, ...previous.blocks);
    model.connectors.splice(0, model.connectors.length, ...previous.connectors);
    return out;
  }

  function originLabel() {
    const n = origin.sectionNumber ? "§" + origin.sectionNumber + " " : "";
    return (n + (origin.sectionTitle || "Document section")).trim();
  }

  const originalRenderNav = renderNav;
  renderNav = function () {
    originalRenderNav();
    const nav = $("nav");
    if (!nav) return;
    const tags = [...new Set(model.blocks.map(b => b.tag).filter(Boolean))].length;
    nav.innerHTML = `<span>Model in <b>${esc(originLabel())}</b> · ${model.blocks.length} blocks · ${model.connectors.length} connections · ${tags} tag${tags !== 1 ? "s" : ""}</span><span class="sp"></span><button class="navbtn" disabled title="Planned for a later release">Explain into prose</button>`;
  };

  copilotHTML = function () {
    return `<div class="muted" style="margin:0">✦ Grounded in ${esc(originLabel())} and the current diagram.</div>
      <textarea id="copilotPrompt" style="width:100%;min-height:76px;border:1px solid var(--line);border-radius:8px;padding:8px 10px;font:inherit;font-size:12.5px;background:var(--bg);resize:vertical;margin-top:9px" placeholder="e.g. add a cache between the app and the database"></textarea>
      <div style="display:flex;gap:6px;margin-top:8px"><button class="navbtn" id="copilotGenerate" style="border-color:var(--accent);background:var(--accent);color:#fff;border-radius:7px;padding:6px 12px">Generate / edit</button><button class="navbtn" id="copilotReview">Review</button></div>
      <div class="muted">Model proposes meaning; you own layout. Nothing changes until you Apply.</div><div id="copilotResult"></div>`;
  };

  const originalWireRail = wireRail;
  wireRail = function () {
    originalWireRail();
    const link = document.querySelector(".linkrow a");
    if (link) { link.textContent = originLabel(); link.href = "#"; link.onclick = e => { e.preventDefault(); send("plugin:return-to-origin"); }; }
    const gen = $("copilotGenerate"), review = $("copilotReview");
    function ask(skill) {
      const prompt = ($("copilotPrompt") && $("copilotPrompt").value) || "";
      const result = $("copilotResult"); if (result) result.innerHTML = '<div class="muted">Thinking…</div>';
      send("plugin:ai-request", { skill, prompt,
        modelText: codeBlocks() + "\n\n" + codeConns() }, (instanceId || PLUGIN_ID) + ":ai:" + (++aiSequence));
    }
    if (gen) gen.onclick = () => ask("arch-canvas_generate");
    if (review) review.onclick = () => ask("arch-canvas_review");
  };

  function showAiResult(result) {
    const el = $("copilotResult"); if (!el) return;
    el.innerHTML = "";
    if (!result || result.status !== "ok") { el.innerHTML = `<div class="muted" style="color:var(--danger)">${esc((result && result.answer) || "The AI request failed.")}</div>`; return; }
    if (result.model_proposal && result.model_proposal.spec) {
      pendingProposal = normalize(result.model_proposal.spec);
      el.innerHTML = `<div class="muted">${esc(result.answer || "Proposed diagram")}</div><div style="margin-top:8px;max-height:220px;overflow:auto;border:1px solid var(--line);background:#fff">${svgFor(pendingProposal)}</div><button class="navbtn" id="applyProposal" style="margin-top:8px;border-color:var(--accent);background:var(--accent);color:#fff">Apply</button>`;
      $("applyProposal").onclick = () => { setSpec(pendingProposal); dirty = true; send("plugin:dirty", { dirty: true }); send("plugin:feedback", { interactionId: result.interaction_id, verdict: "accepted", kept: codeBlocks() + "\n\n" + codeConns() }); toast("Applied — review it, then Save model"); };
    } else el.innerHTML = `<div class="muted" style="white-space:pre-wrap">${esc(result.answer || "")}</div>`;
  }

  const api = {
    load(payload) {
      origin = Object.assign(origin, payload.context || {});
      $("nameInput").value = payload.title || "";
      const sub = document.querySelector(".ctx .sub"); if (sub) sub.textContent = " › " + (origin.documentTitle || "Document") + " › " + originLabel();
      $("backBtn").textContent = "‹ Back to " + (origin.sectionNumber ? "§" + origin.sectionNumber : "document");
      setSpec(payload.spec || {});
    },
    getTitle: () => $("nameInput").value,
    setTitle: value => { $("nameInput").value = value || ""; },
    getSpec: currentSpec,
    setSpec,
    getSVG: () => svgFor(currentSpec()),
    destroy() { window.onpointermove = null; window.onpointerup = null; },
    showAiResult
  };

  const originalPushHist = pushHist;
  pushHist = function () {
    originalPushHist();
    if (initialized) { dirty = true; send("plugin:dirty", { dirty: true }); }
  };
  $("nameInput").addEventListener("input", () => {
    if (initialized) { dirty = true; send("plugin:dirty", { dirty: true }); }
  });

  $("backBtn").onclick = () => send("plugin:return-to-origin");
  document.querySelector(".save").onclick = () => { if (S.dirty.B || S.dirty.C) { toast("Apply or discard Source changes before saving"); return; } send("plugin:save"); };
  window.addEventListener("message", event => {
    const msg = event.data;
    if (event.origin !== location.origin || event.source !== parent || !msg || msg.channel !== CHANNEL ||
        msg.protocolVersion !== PROTOCOL_VERSION || msg.pluginId !== PLUGIN_ID) return;
    if (msg.type === "host:initialize") {
      instanceId = msg.instanceId;
      const payload = msg.payload || {};
      api.load(payload); initialized = true; dirty = false;
      send("plugin:initialized", { specVersion: 2, capabilities: ["origin-context", "ai", "feedback", "canvas-layout"] });
    } else if (!instanceId || msg.instanceId !== instanceId) return;
    else if (msg.type === "host:get-state") {
      send("plugin:state", { title: api.getTitle(), spec: api.getSpec(), preview: api.getSVG(), dirty }, msg.requestId);
    } else if (msg.type === "host:set-title") api.setTitle(msg.payload && msg.payload.title);
    else if (msg.type === "host:set-spec") api.setSpec(msg.payload && msg.payload.spec);
    else if (msg.type === "host:mark-saved") { dirty = false; send("plugin:dirty", { dirty: false }); }
    else if (msg.type === "host:ai-result") showAiResult(msg.payload && msg.payload.result);
    else if (msg.type === "host:destroy") api.destroy();
  });
  send("plugin:ready", { specVersion: 2 });
})();

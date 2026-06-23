"use strict";
(function () {
  const CHANNEL = "docufons:model-plugin";
  const PROTOCOL_VERSION = 1;
  let sequence = 0;

  function instanceId(pluginId) {
    sequence += 1;
    return pluginId + ":" + Date.now().toString(36) + ":" + sequence.toString(36);
  }

  function envelope(plugin, id, type, payload, requestId) {
    return {
      channel: CHANNEL,
      protocolVersion: PROTOCOL_VERSION,
      pluginId: plugin.id,
      instanceId: id,
      type,
      requestId: requestId || null,
      payload: payload || {}
    };
  }

  function mount(plugin, host, spec, bridge) {
    host.innerHTML = "";
    const id = instanceId(plugin.id);
    const frame = document.createElement("iframe");
    frame.className = plugin.frameClass || "model-plugin-frame";
    frame.title = plugin.frameTitle || plugin.label || "Model editor";
    frame.setAttribute("allow", plugin.allow || "fullscreen");

    let destroyed = false;
    let initialized = false;
    let dirty = false;
    let requestSequence = 0;
    const pending = new Map();
    let resolveReady, rejectReady;
    const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });

    function post(type, payload, requestId) {
      if (!destroyed && frame.contentWindow)
        frame.contentWindow.postMessage(envelope(plugin, id, type, payload, requestId), location.origin);
    }

    function fail(message) {
      if (destroyed || initialized) return;
      rejectReady(new Error(message));
      host.innerHTML = '<div class="mm-error" style="margin:20px">' + message + "</div>";
    }

    const readyTimer = setTimeout(() => fail("The " + plugin.label + " plugin did not initialize."), plugin.initializeTimeout || 10000);

    async function runAi(payload, requestId) {
      let result;
      try {
        result = bridge.ai && bridge.ai.run
          ? await bridge.ai.run(payload.skill, payload.prompt, payload.modelText)
          : { status: "error", answer: "AI is unavailable." };
        const proposed = result && result.model_proposal && result.model_proposal.spec;
        if (proposed && Array.isArray(proposed.nodes) &&
            !proposed.nodes.some(n => n && Number.isFinite(Number(n.x))) &&
            bridge.services && bridge.services.layoutCanvas) {
          result.model_proposal.spec = bridge.services.layoutCanvas(proposed);
        }
      } catch (error) {
        result = { status: "error", answer: "The AI request failed." };
      }
      post("host:ai-result", { result }, requestId);
    }

    async function runAiHistory(payload, requestId) {
      let turns = [], error = null;
      try {
        turns = bridge.ai && bridge.ai.history
          ? await bridge.ai.history(payload.scope || "process", payload.limit || 12)
          : [];
      } catch (e) { error = "Conversation history is unavailable."; }
      post("host:ai-history-result", {
        turns: Array.isArray(turns) ? turns : [], scope: payload.scope || "process",
        purpose: payload.purpose || "recent", error
      }, requestId);
    }

    async function onMessage(event) {
      const msg = event.data;
      if (destroyed || event.origin !== location.origin || event.source !== frame.contentWindow ||
          !msg || msg.channel !== CHANNEL || msg.protocolVersion !== PROTOCOL_VERSION || msg.pluginId !== plugin.id) return;
      if (msg.instanceId && msg.instanceId !== id) return;

      if (msg.type === "plugin:ready") {
        post("host:initialize", { spec, title: bridge.context.modelTitle || "", context: bridge.context,
          hostCapabilities: ["ai-history"] });
      } else if (msg.type === "plugin:initialized") {
        initialized = true; dirty = false; clearTimeout(readyTimer); resolveReady();
      } else if (msg.type === "plugin:state") {
        const waiter = pending.get(msg.requestId);
        if (waiter) { pending.delete(msg.requestId); clearTimeout(waiter.timer); waiter.resolve(msg.payload || {}); }
      } else if (msg.type === "plugin:dirty") {
        dirty = !!(msg.payload && msg.payload.dirty);
      } else if (msg.type === "plugin:save" && bridge.actions.requestSave) {
        await bridge.actions.requestSave();
      } else if (msg.type === "plugin:close" && bridge.actions.requestClose) {
        await bridge.actions.requestClose();
      } else if (msg.type === "plugin:return-to-origin" && bridge.actions.returnToOrigin) {
        await bridge.actions.returnToOrigin();
      } else if (msg.type === "plugin:ai-request") {
        await runAi(msg.payload || {}, msg.requestId);
      } else if (msg.type === "plugin:ai-history-request") {
        await runAiHistory(msg.payload || {}, msg.requestId);
      } else if (msg.type === "plugin:feedback" && bridge.ai && bridge.ai.feedback) {
        const p = msg.payload || {}; bridge.ai.feedback(p.interactionId, p.verdict, p.kept);
      } else if (msg.type === "plugin:error" && bridge.actions.toast) {
        bridge.actions.toast((msg.payload && msg.payload.message) || "The plugin reported an error.");
      }
    }
    window.addEventListener("message", onMessage);

    function requestState() {
      return ready.then(() => new Promise((resolve, reject) => {
        const requestId = id + ":request:" + (++requestSequence);
        const timer = setTimeout(() => {
          pending.delete(requestId);
          reject(new Error("The plugin did not return its state."));
        }, plugin.requestTimeout || 5000);
        pending.set(requestId, { resolve, reject, timer });
        post("host:get-state", {}, requestId);
      }));
    }

    frame.src = plugin.source;
    host.appendChild(frame);

    return {
      ready,
      getState: requestState,
      getTitle: async () => (await requestState()).title || "",
      setTitle: value => ready.then(() => post("host:set-title", { title: value || "" })),
      getSpec: async () => (await requestState()).spec,
      setSpec: value => ready.then(() => post("host:set-spec", { spec: value })),
      getPreview: async () => (await requestState()).preview || "",
      isDirty: () => dirty,
      markSaved: () => { dirty = false; post("host:mark-saved", {}); },
      destroy: () => {
        post("host:destroy", {});
        destroyed = true; clearTimeout(readyTimer); window.removeEventListener("message", onMessage);
        pending.forEach(waiter => { clearTimeout(waiter.timer); waiter.reject(new Error("Plugin closed")); });
        pending.clear(); frame.remove();
      }
    };
  }

  window.ModelPluginProtocol = Object.freeze({ channel: CHANNEL, version: PROTOCOL_VERSION, envelope });
  window.ModelPluginIframeTransport = { mount };
})();

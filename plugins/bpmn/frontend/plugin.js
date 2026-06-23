"use strict";
(function () {
  const SOURCE = "/plugins/bpmn/frontend/editor_runtime.html?v=3";
  function emptySpec() {
    return { schemaVersion: 2, profile: "business-process-core", width: 1180, height: 760, orientation: "horizontal",
      lanes: [{ id: "participant", label: "Participant", tag: "", color: "#e6f1fb", width: 230, height: 152 }],
      nodes: [{ id: "start", label: "Start", tag: "", lane: "participant", kind: "event", variant: "start", marker: "", x: 72, y: 66, width: 44, height: 44 }], flows: [] };
  }
  const plugin = { apiVersion: 1, specVersion: 2, id: "bpmn", label: "Business process", group: "Process",
    runtime: "iframe", source: SOURCE, frameClass: "business-process-frame", frameTitle: "Business process editor",
    shellMode: "full", nameBinding: "figure-caption", capabilities: ["origin-context", "ai", "feedback", "canvas-layout"],
    createEmpty: emptySpec, ai: { skills: [
      { id: "answer", label: "Ask", kind: "text" },
      { id: "bpmn_generate", label: "Generate / edit", kind: "model" },
      { id: "bpmn_review", label: "Review", kind: "text" }
    ] } };
  if (window.registerModelPlugin) window.registerModelPlugin(plugin);
  else (window.PENDING_MODEL_PLUGINS || (window.PENDING_MODEL_PLUGINS = [])).push(plugin);
})();

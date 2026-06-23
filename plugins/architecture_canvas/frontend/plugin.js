"use strict";
(function () {
  const SOURCE = "/plugins/arch-canvas/frontend/editor_runtime.html?v=4";

  function emptySpec() {
    return {
      schemaVersion: 2, width: 1180, height: 760,
      blocks: [
        { id: "user", label: "User", shape: "pill", tag: "actor", icon: "user", parent: null, x: 60, y: 160, w: 160, h: 58, fill: "#ffffff", stroke: "#475569", dashed: false },
        { id: "service", label: "Service", shape: "rounded", tag: "application", icon: "server", parent: null, x: 410, y: 150, w: 210, h: 64, fill: "#e8f4ef", stroke: "#0f6e56", dashed: false }
      ],
      connectors: [
        { id: "c1", from: "user", to: "service", label: "request", routing: "orthogonal", stroke: "#6b7280", dashed: false, fa: null, ta: null }
      ]
    };
  }

  const plugin = {
    apiVersion: 1,
    specVersion: 2,
    id: "arch-canvas",
    label: "Architecture canvas",
    group: "Canvas",
    runtime: "iframe",
    source: SOURCE,
    frameClass: "architecture-canvas-frame",
    frameTitle: "Architecture canvas editor",
    shellMode: "full",
    nameBinding: "figure-caption",
    capabilities: ["origin-context", "ai", "feedback", "canvas-layout"],
    createEmpty: emptySpec,
    ai: {
      skills: [
        { id: "arch-canvas_generate", label: "Generate / edit", kind: "model" },
        { id: "arch-canvas_review", label: "Review", kind: "text" }
      ]
    }
  };

  if (window.registerModelPlugin) window.registerModelPlugin(plugin);
  else (window.PENDING_MODEL_PLUGINS || (window.PENDING_MODEL_PLUGINS = [])).push(plugin);
})();

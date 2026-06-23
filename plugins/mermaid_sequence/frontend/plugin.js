"use strict";
(function () {
  const SOURCE = "/plugins/sequence/frontend/editor_runtime.html?v=1";
  function emptySpec() {
    return {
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
  }
  const plugin = {
    apiVersion: 1,
    specVersion: 2,
    id: "sequence",
    label: "Sequence diagram",
    group: "Design",
    runtime: "iframe",
    source: SOURCE,
    frameClass: "sequence-diagram-frame",
    frameTitle: "Sequence diagram editor",
    shellMode: "full",
    nameBinding: "figure-caption",
    capabilities: ["origin-context", "ai", "feedback", "canvas-layout"],
    createEmpty: emptySpec,
    ai: { skills: [
      { id: "answer", label: "Ask", kind: "text" },
      { id: "sequence_generate", label: "Generate / edit", kind: "model" },
      { id: "sequence_review", label: "Review", kind: "text" }
    ] }
  };
  if (window.registerModelPlugin) window.registerModelPlugin(plugin);
  else (window.PENDING_MODEL_PLUGINS || (window.PENDING_MODEL_PLUGINS = [])).push(plugin);
})();

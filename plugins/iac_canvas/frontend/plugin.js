"use strict";
(function () {
  const empty = { width: 680, height: 360, nodes: [
    { id: "c1", type: "container", x: 360, y: 40, w: 280, h: 280, title: "Microsoft Azure" },
    { id: "n1", type: "node", x: 60, y: 150, w: 170, h: 56, color: "gray", title: "Users", subtitle: "" },
    { id: "n2", type: "node", x: 390, y: 90, w: 220, h: 56, color: "blue", title: "App Service", subtitle: "Web app" },
    { id: "n3", type: "node", x: 390, y: 210, w: 220, h: 56, color: "amber", title: "Database", subtitle: "Flexible Server" }
  ], edges: [
    { id: "e1", from: "n1", to: "n2", label: "HTTPS", style: "solid" },
    { id: "e2", from: "n2", to: "n3", label: "SQL", style: "solid" }
  ] };
  window.registerModelPlugin(window.DocuFonsPluginSupport.makeCanvasPlugin(
    "iac-canvas", "IaC infrastructure canvas", empty, { defaultColor: "blue" }));
})();

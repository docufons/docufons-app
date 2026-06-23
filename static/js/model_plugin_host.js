"use strict";
(function () {
  const NAME_BINDINGS = new Set(["model-title", "figure-caption", "none"]);

  function createBridge(options) {
    options = options || {};
    const context = Object.freeze(Object.assign({}, options.context || {}));
    return Object.freeze({
      context,
      actions: Object.freeze(Object.assign({}, options.actions || {})),
      ai: Object.freeze(Object.assign({}, options.ai || {})),
      services: Object.freeze(Object.assign({}, options.services || {}))
    });
  }

  function nameBinding(plugin) {
    const value = plugin && plugin.nameBinding || "model-title";
    return NAME_BINDINGS.has(value) ? value : "model-title";
  }

  function resolveTitle(plugin, block, model) {
    const binding = nameBinding(plugin);
    if (binding === "figure-caption") return block && block.caption || "";
    if (binding === "none") return "";
    return model && model.title || "";
  }

  function applyTitle(plugin, block, title) {
    if (nameBinding(plugin) === "figure-caption" && block) block.caption = title || "";
  }

  window.ModelPluginHost = { createBridge, nameBinding, resolveTitle, applyTitle };
})();

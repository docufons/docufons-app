"use strict";
(function () {
  const API_VERSION = 1;
  const registry = Object.create(null);

  function requireFunction(value, name, pluginId) {
    if (typeof value !== "function") throw new Error("Plugin " + pluginId + " must provide " + name + "()");
  }

  function normalizeManifest(input) {
    if (!input || typeof input !== "object") throw new Error("Invalid model plugin manifest");
    const plugin = Object.assign({}, input);
    if (!plugin.id || typeof plugin.id !== "string") throw new Error("Model plugin id is required");
    plugin.apiVersion = Number(plugin.apiVersion || API_VERSION);
    if (plugin.apiVersion !== API_VERSION) throw new Error("Unsupported plugin API version for " + plugin.id);
    plugin.specVersion = Number(plugin.specVersion || 1);
    plugin.runtime = plugin.runtime || "inline";
    plugin.nameBinding = plugin.nameBinding || "model-title";
    plugin.capabilities = Array.isArray(plugin.capabilities) ? plugin.capabilities.slice() : [];
    requireFunction(plugin.createEmpty, "createEmpty", plugin.id);
    if (plugin.runtime === "iframe") {
      if (!plugin.source || typeof plugin.source !== "string") throw new Error("Iframe plugin " + plugin.id + " must provide source");
    } else requireFunction(plugin.mount, "mount", plugin.id);
    return Object.freeze(plugin);
  }

  function refreshCompatibilityList() {
    window.MODEL_TYPE_LIST = Object.keys(registry).map(id => ({
      id, label: registry[id].label, group: registry[id].group
    }));
  }

  function register(input) {
    const plugin = normalizeManifest(input);
    registry[plugin.id] = plugin;
    refreshCompatibilityList();
    return plugin;
  }

  function normalizeController(raw, plugin) {
    raw = raw || {};
    const getPreview = raw.getPreview || raw.getSVG || (() => "");
    return {
      ready: Promise.resolve(raw.ready),
      getState: raw.getState ? () => Promise.resolve(raw.getState()) : async () => ({
        title: raw.getTitle ? await raw.getTitle() : "",
        spec: raw.getSpec ? await raw.getSpec() : plugin.createEmpty(),
        preview: await getPreview(),
        dirty: raw.isDirty ? !!(await raw.isDirty()) : false
      }),
      getTitle: () => Promise.resolve(raw.getTitle ? raw.getTitle() : ""),
      setTitle: value => Promise.resolve(raw.setTitle ? raw.setTitle(value) : undefined),
      getSpec: () => Promise.resolve(raw.getSpec ? raw.getSpec() : plugin.createEmpty()),
      setSpec: value => Promise.resolve(raw.setSpec ? raw.setSpec(value) : undefined),
      getPreview: () => Promise.resolve(getPreview()),
      getSVG: () => Promise.resolve(getPreview()),
      isDirty: () => Promise.resolve(raw.isDirty ? raw.isDirty() : false),
      markSaved: () => Promise.resolve(raw.markSaved ? raw.markSaved() : undefined),
      destroy: () => Promise.resolve(raw.destroy ? raw.destroy() : undefined)
    };
  }

  function mount(pluginOrId, host, spec, bridge) {
    const plugin = typeof pluginOrId === "string" ? registry[pluginOrId] : pluginOrId;
    if (!plugin) throw new Error("Unknown model plugin");
    let raw;
    if (plugin.runtime === "iframe") {
      if (!window.ModelPluginIframeTransport) throw new Error("Iframe plugin transport is unavailable");
      raw = window.ModelPluginIframeTransport.mount(plugin, host, spec, bridge);
    } else raw = plugin.mount(host, spec, bridge);
    return normalizeController(raw, plugin);
  }

  window.ModelPluginKernel = {
    apiVersion: API_VERSION,
    registry,
    register,
    get: id => registry[id] || null,
    list: () => Object.keys(registry).map(id => registry[id]),
    mount,
    normalizeManifest
  };
  window.MODEL_REGISTRY = registry;
  window.registerModelPlugin = register;
  refreshCompatibilityList();
  (window.PENDING_MODEL_PLUGINS || []).splice(0).forEach(register);
})();

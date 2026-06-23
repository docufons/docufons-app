"use strict";
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

const root = process.cwd();
const read = path => fs.readFileSync(root + "/" + path, "utf8");
const context = { console, setTimeout, clearTimeout };
context.window = context;
context.PENDING_MODEL_PLUGINS = [];
vm.createContext(context);

function load(path) { vm.runInContext(read(path), context, { filename: path }); }

(async function () {
  load("static/js/model_plugin_iframe.js");
  load("static/js/model_plugin_kernel.js");
  load("static/js/model_plugin_host.js");

  const inline = context.ModelPluginKernel.register({
    id: "test-inline", label: "Test", group: "Test", createEmpty: () => ({ value: 0 }),
    mount: () => ({ getSpec: () => ({ value: 1 }), getSVG: () => "<svg/>", destroy() {} })
  });
  assert.equal(inline.runtime, "inline");
  assert.equal(inline.nameBinding, "model-title");
  assert(Object.isFrozen(inline));
  const inlineController = context.ModelPluginKernel.mount(inline, {}, {}, {});
  const state = await inlineController.getState();
  assert.deepEqual(state.spec, { value: 1 });
  assert.equal(state.preview, "<svg/>");

  const bridge = context.ModelPluginHost.createBridge({ context: { sectionId: "s1" }, actions: {}, ai: {
    history: async (scope, limit) => [{ role: "user", content: scope + ":" + limit }]
  } });
  assert(Object.isFrozen(bridge.context));
  assert.equal(context.ModelPluginHost.resolveTitle({ nameBinding: "model-title" }, {}, { title: "Stored" }), "Stored");
  const block = { caption: "Figure caption" };
  assert.equal(context.ModelPluginHost.resolveTitle({ nameBinding: "figure-caption" }, block, { title: "Stored" }), "Figure caption");
  context.ModelPluginHost.applyTitle({ nameBinding: "figure-caption" }, block, "Renamed");
  assert.equal(block.caption, "Renamed");

  load("static/js/model_plugin_support.js");
  load("plugins/iac_canvas/frontend/plugin.js");
  load("plugins/mermaid_sequence/frontend/plugin.js");
  load("plugins/mermaid_class/frontend/plugin.js");
  load("plugins/bpmn/frontend/plugin.js");
  ["iac-canvas"].forEach(id => {
    const existing = context.ModelPluginKernel.get(id);
    assert(existing, "missing plugin " + id);
    assert.equal(existing.runtime, "inline");
    assert.equal(existing.nameBinding, "model-title");
  });

  const sequence = context.ModelPluginKernel.get("sequence");
  assert(sequence, "missing plugin sequence");
  assert.equal(sequence.runtime, "iframe");
  assert.equal(sequence.nameBinding, "figure-caption");
  assert.equal(sequence.specVersion, 2);
  assert.equal(sequence.createEmpty().profile, "sequence-core");
  assert(sequence.source.startsWith("/plugins/sequence/frontend/"));
  assert(sequence.ai.skills.some(skill => skill.id === "answer" && skill.label === "Ask"));

  const classDiagram = context.ModelPluginKernel.get("class");
  assert(classDiagram, "missing plugin class");
  assert.equal(classDiagram.runtime, "iframe");
  assert.equal(classDiagram.nameBinding, "figure-caption");
  assert.equal(classDiagram.specVersion, 2);
  assert.equal(classDiagram.createEmpty().profile, "class-diagram-core");
  assert(classDiagram.source.startsWith("/plugins/class/frontend/"));
  assert(classDiagram.ai.skills.some(skill => skill.id === "answer"));

  const businessProcess = context.ModelPluginKernel.get("bpmn");
  assert(businessProcess, "missing plugin bpmn");
  assert.equal(businessProcess.runtime, "iframe");
  assert.equal(businessProcess.nameBinding, "figure-caption");
  assert.equal(businessProcess.specVersion, 2);
  assert.equal(businessProcess.label, "Business process");
  assert.equal(businessProcess.createEmpty().profile, "business-process-core");
  assert.equal(businessProcess.createEmpty().width, 1180);
  assert(businessProcess.ai.skills.some(skill => skill.id === "answer" && skill.label === "Ask"));

  load("plugins/architecture_canvas/frontend/plugin.js");
  const architecture = context.ModelPluginKernel.get("arch-canvas");
  assert.equal(architecture.runtime, "iframe");
  assert.equal(architecture.nameBinding, "figure-caption");
  assert.equal(architecture.specVersion, 2);
  assert(architecture.capabilities.includes("canvas-layout"));

  const protocol = context.ModelPluginProtocol.envelope(architecture, "instance-1", "host:initialize", {}, null);
  assert.equal(protocol.channel, "docufons:model-plugin");
  assert.equal(protocol.protocolVersion, 1);
  assert.equal(protocol.pluginId, "arch-canvas");

  const sent = [];
  let messageListener = null;
  const contentWindow = { postMessage: message => sent.push(message) };
  const frame = { contentWindow, setAttribute() {}, remove() {}, className: "", title: "", src: "" };
  context.location = { origin: "http://plugin.test" };
  context.document = { createElement: tag => { assert.equal(tag, "iframe"); return frame; } };
  context.addEventListener = (type, listener) => { if (type === "message") messageListener = listener; };
  context.removeEventListener = () => {};
  const host = { innerHTML: "", appendChild(node) { assert.equal(node, frame); } };
  const iframeController = context.ModelPluginKernel.mount(architecture, host, architecture.createEmpty(), bridge);
  await messageListener({ origin: context.location.origin, source: contentWindow, data: {
    channel: "docufons:model-plugin", protocolVersion: 1, pluginId: "arch-canvas",
    instanceId: null, type: "plugin:ready", payload: {}
  }});
  const initialize = sent.find(message => message.type === "host:initialize");
  assert(initialize && initialize.instanceId);
  assert(initialize.payload.hostCapabilities.includes("ai-history"));
  await messageListener({ origin: context.location.origin, source: contentWindow, data: {
    channel: "docufons:model-plugin", protocolVersion: 1, pluginId: "arch-canvas",
    instanceId: initialize.instanceId, type: "plugin:initialized", payload: {}
  }});
  await iframeController.ready;
  await messageListener({ origin: context.location.origin, source: contentWindow, data: {
    channel: "docufons:model-plugin", protocolVersion: 1, pluginId: "arch-canvas",
    instanceId: initialize.instanceId, type: "plugin:dirty", payload: { dirty: true }
  }});
  assert.equal(await iframeController.isDirty(), true);
  await iframeController.markSaved();
  assert.equal(await iframeController.isDirty(), false);
  await messageListener({ origin: context.location.origin, source: contentWindow, data: {
    channel: "docufons:model-plugin", protocolVersion: 1, pluginId: "arch-canvas",
    instanceId: initialize.instanceId, type: "plugin:ai-history-request", requestId: "history-1",
    payload: { scope: "process", limit: 12, purpose: "recent" }
  }});
  const historyResult = sent.find(message => message.type === "host:ai-history-result");
  assert(historyResult && historyResult.requestId === "history-1");
  assert.equal(historyResult.payload.turns[0].content, "process:12");
  const iframeStatePromise = iframeController.getState();
  await Promise.resolve();
  const stateRequest = sent.find(message => message.type === "host:get-state");
  assert(stateRequest && stateRequest.requestId);
  await messageListener({ origin: context.location.origin, source: contentWindow, data: {
    channel: "docufons:model-plugin", protocolVersion: 1, pluginId: "arch-canvas",
    instanceId: initialize.instanceId, type: "plugin:state", requestId: stateRequest.requestId,
    payload: { title: "Figure", spec: { blocks: [] }, preview: "<svg/>", dirty: false }
  }});
  assert.equal((await iframeStatePromise).title, "Figure");
  await iframeController.destroy();

  const bridgeSource = read("plugins/architecture_canvas/frontend/bridge.js");
  assert(!/parent\.(?!postMessage)/.test(bridgeSource));

  const template = read("templates/document.html");
  assert(template.indexOf("model_plugin_iframe.js") < template.indexOf("model_plugin_kernel.js"));
  assert(template.indexOf("model_plugin_kernel.js") < template.indexOf("model_plugin_support.js"));
  assert(template.indexOf("model_plugin_host.js") < template.indexOf("document.js"));
  const appCss = read("static/css/app.css");
  assert(appCss.includes(".sequence-diagram-frame"));

  console.log("model plugin contract tests: ok");
})().catch(error => { console.error(error); process.exitCode = 1; });

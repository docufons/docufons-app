"use strict";
(function () {
  const esc = value => String(value == null ? "" : value)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  function mermaidMount(host, spec, options) {
    host.innerHTML = '<div class="mm-layout"><div class="mm-edit"><textarea spellcheck="false"></textarea>' +
      '<div class="mm-help">' + esc(options.help) + '</div></div>' +
      '<div class="mm-preview"><div class="mm-target"></div></div></div>';
    const input = host.querySelector("textarea");
    const target = host.querySelector(".mm-target");
    input.value = spec && spec.code || options.template;
    let lastSvg = "";
    let timer = null;
    async function render() {
      if (!window.mermaid) {
        target.innerHTML = '<div class="mm-error">Mermaid failed to load (no internet?).</div>';
        return;
      }
      try {
        const output = await window.mermaid.render("mmd" + Math.random().toString(36).slice(2, 8), input.value);
        target.innerHTML = output.svg;
        lastSvg = output.svg;
      } catch (error) {
        target.innerHTML = '<div class="mm-error">' + esc(error && error.message || error) + '</div>';
      }
    }
    input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(render, 400); });
    render();
    return {
      getSpec: () => ({ code: input.value }), getSVG: () => lastSvg,
      setSpec: value => { if (value && typeof value.code === "string") { input.value = value.code; render(); } },
      destroy() {}
    };
  }

  function mermaidAi(modelType) {
    return {
      skills: [
        { id: modelType + "_generate", label: "Generate / edit", kind: "model" },
        { id: modelType + "_review", label: "Review", kind: "text" }
      ],
      renderProposal: async (spec, element) => {
        if (!window.mermaid) throw new Error("Mermaid failed to load (no internet?).");
        const output = await window.mermaid.render("mmp" + Math.random().toString(36).slice(2, 8), spec && spec.code || "");
        element.innerHTML = output.svg;
      },
      apply: (controller, spec) => controller && controller.setSpec && controller.setSpec(spec)
    };
  }

  function makeMermaidPlugin(modelType, label, template, help) {
    return {
      id: modelType, apiVersion: 1, specVersion: 1, label, group: "Mermaid",
      runtime: "inline", nameBinding: "model-title", createEmpty: () => ({ code: template }),
      mount: (host, spec) => mermaidMount(host, spec, { template, help }), ai: mermaidAi(modelType)
    };
  }

  function canvasAi(modelType) {
    const options = { defaultColor: modelType === "iac-canvas" ? "blue" : null };
    return {
      skills: [
        { id: modelType + "_generate", label: "Generate / edit", kind: "model" },
        { id: modelType + "_review", label: "Review", kind: "text" }
      ],
      renderProposal: async (spec, element) => {
        const full = window.layoutCanvas(spec, options);
        if (!full.nodes.length) throw new Error("The proposal has no components.");
        element.innerHTML = window.CanvasEditor.toSVG(full);
      },
      apply: (controller, spec) => controller && controller.setSpec && controller.setSpec(window.layoutCanvas(spec, options))
    };
  }

  function makeCanvasPlugin(modelType, label, emptySpec, options) {
    return {
      id: modelType, apiVersion: 1, specVersion: 1, label, group: "Canvas",
      runtime: "inline", nameBinding: "model-title", createEmpty: () => JSON.parse(JSON.stringify(emptySpec)),
      mount: (host, spec) => {
        const editor = new window.CanvasEditor(host, spec, options || {});
        return { getSpec: () => editor.getSpec(), getSVG: () => editor.getSVG(),
          setSpec: value => editor.setSpec(value), destroy: () => editor.destroy() };
      },
      ai: canvasAi(modelType)
    };
  }

  window.DocuFonsPluginSupport = { makeMermaidPlugin, makeCanvasPlugin };

  window.svgToPng = function (svgString) {
    return new Promise((resolve, reject) => {
      let source = svgString || "";
      if (!/xmlns=/.test(source)) source = source.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
      const holder = document.createElement("div");
      holder.style.cssText = "position:absolute;left:-99999px;top:0";
      holder.innerHTML = source;
      document.body.appendChild(holder);
      const svg = holder.querySelector("svg");
      let width = 0, height = 0;
      const viewBox = svg && svg.getAttribute("viewBox");
      if (viewBox) { const parts = viewBox.split(/[ ,]+/).map(Number); width = parts[2]; height = parts[3]; }
      if ((!width || !height) && svg) { const rect = svg.getBoundingClientRect(); width = rect.width; height = rect.height; }
      width = Math.max(1, Math.round(width)); height = Math.max(1, Math.round(height));
      svg.setAttribute("width", width); svg.setAttribute("height", height);
      const output = new XMLSerializer().serializeToString(svg);
      document.body.removeChild(holder);
      const image = new Image();
      const url = URL.createObjectURL(new Blob([output], { type: "image/svg+xml" }));
      image.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = width * 2; canvas.height = height * 2;
        const context = canvas.getContext("2d");
        context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height);
        context.setTransform(2, 0, 0, 2, 0, 0); context.drawImage(image, 0, 0);
        URL.revokeObjectURL(url); resolve(canvas.toDataURL("image/png"));
      };
      image.onerror = error => { URL.revokeObjectURL(url); reject(error); };
      image.src = url;
    });
  };
})();

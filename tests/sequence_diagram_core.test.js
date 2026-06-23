"use strict";
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

const source = fs.readFileSync(process.cwd() + "/plugins/mermaid_sequence/frontend/sequence_core.js", "utf8");
const context = { console };
context.window = context;
vm.createContext(context);
vm.runInContext(source, context, { filename: "sequence_core.js" });
const Core = context.SequenceDiagramCore;

(function () {
  const spec = Core.normalize({
    schemaVersion: 2,
    profile: "sequence-core",
    participants: [
      { id: "user", label: "User", kind: "actor", order: 1, color: "#e1f5ee" },
      { id: "app", label: "App", kind: "participant", order: 2, color: "#e6f1fb" }
    ],
    steps: [{ id: "m1", kind: "message", from: "user", to: "app", label: "request", messageType: "sync", y: 120 }]
  });
  assert.equal(spec.profile, "sequence-core");
  assert.equal(Core.validate(spec).ok, true);
  const sourceText = Core.emitSource(spec);
  const parsedSource = Core.parseSource(sourceText, spec);
  assert.equal(parsedSource.errors.length, 0);
  assert.equal(parsedSource.spec.steps[0].label, "request");

  const mermaid = Core.toMermaid(spec, "Login flow");
  assert(mermaid.includes("sequenceDiagram"));
  assert(mermaid.includes("actor user as User"));
  const parsedMermaid = Core.parseMermaid(mermaid, spec);
  assert.equal(parsedMermaid.errors.length, 0);
  assert.equal(parsedMermaid.title, "Login flow");
  assert.equal(parsedMermaid.spec.participants[0].color, "#e1f5ee");

  const old = Core.migrate({ code: "sequenceDiagram\n  actor Customer\n  participant API\n  Customer->>API: submit\n  API-->>Customer: accepted" });
  assert.equal(old.schemaVersion, 2);
  assert.equal(old.participants.length, 2);
  assert.equal(old.steps[1].messageType, "return");

  const invalid = Core.parseMermaid("sequenceDiagram\n  autonumber\n  A->>B: hello", spec);
  assert(invalid.errors.length, "unsupported syntax should fail atomically");
  const badSource = Core.parseSource("PARTICIPANTS\nuser : User | actor\n\nSTEPS\nm1 : user -> missing | fail | sync", spec);
  assert(badSource.errors.length, "missing participant should be rejected");

  const svg = Core.svg(spec, "Login flow");
  assert(svg.startsWith("<svg"));
  assert(svg.includes("Login flow"));
  console.log("sequence diagram core tests: ok");
})();

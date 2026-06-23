"use strict";
const assert = require("assert");
const C = require("../plugins/bpmn/frontend/process_core.js");

(function () {
  const base = C.emptySpec();
  assert.equal(base.schemaVersion, 2);
  assert.equal(base.profile, "business-process-core");
  assert.equal(base.width, 1180);
  assert.equal(base.height, 760);
  assert.equal(base.lanes.length, 1);
  assert.equal(base.nodes[0].variant, "start");

  const legacy = C.normalize({ xml: "<definitions/>" });
  assert.equal(legacy.profile, "business-process-core");
  assert.equal(legacy.nodes.length, 1);

  const task = { id:"task",label:"Assess",tag:"Control",lane:"participant",kind:"activity",variant:"task",marker:"user",x:240,y:60,width:150,height:66 };
  const end = { id:"end",label:"Done",tag:"",lane:"participant",kind:"event",variant:"end",marker:"",x:480,y:70,width:44,height:44 };
  const spec = C.normalize(Object.assign({}, base, { nodes: base.nodes.concat(task,end), flows:[
    {id:"f1",from:"start",to:"task",label:"",tag:"",kind:"sequence",routing:"elbow",sourceAnchor:null,targetAnchor:null,waypoints:[],appearance:C.defaultAppearance("sequence")},
    {id:"f2",from:"task",to:"end",label:"approved",tag:"Outcome",kind:"sequence",routing:"stepped",sourceAnchor:{nx:1,ny:.5},targetAnchor:{nx:0,ny:.5},waypoints:[{x:420,y:93}],appearance:{lineStyle:"solid",arrowhead:"solid"}}
  ]}));
  assert.deepEqual(C.validate(spec).errors, []);
  const text = C.serialize(spec);
  assert(text.steps.startsWith("canvas 1180 x 760"));
  assert(text.steps.includes("#Control"));
  assert(text.flows.includes("f2 : task -> end"));
  const parsed = C.parse(text.steps, text.flows, spec);
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.spec.nodes.find(x=>x.id==="task").tag, "Control");
  assert.deepEqual(parsed.spec.flows.find(x=>x.id==="f2").waypoints, [{x:420,y:93}]);
  assert.equal(parsed.spec.width, 1180);

  const oldV2 = C.normalize({ schemaVersion:2, profile:"business-process-core", orientation:"horizontal", lanes:base.lanes, nodes:base.nodes, flows:[] });
  assert.equal(oldV2.width, 1180);
  assert.equal(oldV2.height, 760);
  const fitted = C.fitCanvas(spec);
  assert(fitted.width >= C.MIN_WIDTH && fitted.width < spec.width);
  assert(fitted.height >= C.MIN_HEIGHT && fitted.height <= spec.height);
  const badCanvas = C.parse(text.steps.replace("canvas 1180 x 760", "canvas 200 x 100"), text.flows, spec);
  assert(badCanvas.errors.some(x=>x.includes("at least 600 x 400")));
  const malformedCanvas = C.parse(text.steps.replace("canvas 1180 x 760", "canvas wide x tall"), text.flows, spec);
  assert(malformedCanvas.errors.some(x=>x.includes("expected canvas width x height")));
  const duplicateCanvas = C.parse(text.steps + "\ncanvas 900 x 600", text.flows, spec);
  assert(duplicateCanvas.errors.some(x=>x.includes("duplicate canvas declaration")));

  const bad = C.parse(text.steps, "f1 : start -> missing | | sequence | elbow", spec);
  assert(bad.errors.some(x=>x.includes("missing endpoint")));
  const unknown = C.parse(text.steps.replace("activity.task.user","activity.magic"), text.flows, spec);
  assert(unknown.errors.some(x=>x.includes("unsupported type")));

  const a = spec.nodes.find(x=>x.id==="start"), b = spec.nodes.find(x=>x.id==="task");
  ["elbow","stepped","straight","curved"].forEach(routing => {
    const route = C.route({routing,sourceAnchor:null,targetAnchor:null,waypoints:[]},a,b);
    assert(route && route.points.length >= 2, routing);
  });
  const orth = C.route({routing:"stepped",sourceAnchor:null,targetAnchor:null,waypoints:[]},a,b);
  const moved = C.moveSegment(orth.points, 1, 140, Math.abs(orth.points[1].y-orth.points[2].y)<.5?"h":"v");
  for(let i=0;i<moved.length-1;i++) assert(Math.abs(moved[i].x-moved[i+1].x)<.5 || Math.abs(moved[i].y-moved[i+1].y)<.5);
  assert(C.midpoint(orth.points));
  console.log("business process core tests: ok");
})();

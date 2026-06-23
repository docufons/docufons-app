"use strict";
const assert=require("assert"),C=require("../plugins/mermaid_class/frontend/class_core.js");
const empty=C.emptySpec();assert.equal(empty.profile,"class-diagram-core");assert.equal(empty.schemaVersion,2);assert.equal(empty.classifiers[0].appearance.fill,"#ffffff");
const legacy=C.convertMermaid(`classDiagram
class Service {
  -id: UUID
  +handle(request) Result
}
class Repository
Service --> Repository : uses`);
assert.equal(legacy.spec.classifiers.length,2);assert.equal(legacy.spec.relationships.length,1);assert.equal(legacy.spec.legacy.reviewed,false);assert.equal(legacy.spec.classifiers[0].attributes[0].name,"id");
let spec=C.emptySpec();spec.classifiers[0].appearance.fill="#fbeaec";spec.classifiers[0].x=333;spec.classifiers.push(Object.assign({},C.emptySpec().classifiers[0],{id:"repo",label:"Repository",x:600,attributes:[],operations:[]}));spec.relationships.push(Object.assign(C.relationDefaults("association"),{id:"uses",from:"service",to:"repo",label:"uses",sourceAnchor:{nx:1,ny:.5},waypoints:[{x:500,y:200}]}));
const source=C.serialize(spec),parsed=C.parse(source.classifiers,source.relationships,spec);assert.deepEqual(parsed.errors,[]);assert.equal(parsed.spec.classifiers[0].x,333);assert.equal(parsed.spec.classifiers[0].appearance.fill,"#fbeaec");assert.deepEqual(parsed.spec.relationships[0].waypoints,[{x:500,y:200}]);
const bad=C.parse(source.classifiers,"broken relationship",spec);assert(bad.errors.length);assert.equal(spec.relationships.length,1);
const cycle=C.normalize(spec);cycle.relationships.push(Object.assign(C.relationDefaults("generalization"),{id:"a",from:"service",to:"repo"}),Object.assign(C.relationDefaults("generalization"),{id:"b",from:"repo",to:"service"}));assert(C.validate(cycle).errors.some(x=>x.includes("cycle")));
const self=Object.assign(C.relationDefaults("association"),{id:"self",from:"service",to:"service"}),route=C.route(self,spec.classifiers[0],spec.classifiers[0]);assert(route.self);assert(route.points.length>=5);
spec.classifiers[1].x=1400;assert(C.fitCanvas(spec).width>1400);
const parameterSpec=C.emptySpec();parameterSpec.classifiers[0].operations[0].parameters=[{id:"amount_id",name:"amount",type:"BigDecimal",defaultValue:""}];parameterSpec.classifiers[0].x=333;parameterSpec.classifiers[0].appearance.fill="#fbeaec";
const mermaid=C.toMermaid(parameterSpec,"Bank example");assert(mermaid.includes("+handle(amount: BigDecimal): void"));const mermaidResult=C.parseMermaid(mermaid,parameterSpec);assert.deepEqual(mermaidResult.errors,[]);assert.equal(mermaidResult.title,"Bank example");assert.equal(mermaidResult.spec.classifiers[0].x,333);assert.equal(mermaidResult.spec.classifiers[0].appearance.fill,"#fbeaec");assert.equal(mermaidResult.spec.classifiers[0].operations[0].parameters[0].name,"amount");
const tolerant=C.serialize(parameterSpec);tolerant.classifiers=tolerant.classifiers.replace("amount_id=amount : BigDecimal","amount_id=(amount : BigDecimal)");assert.deepEqual(C.parse(tolerant.classifiers,tolerant.relationships,parameterSpec).errors,[]);
console.log("class diagram core tests: ok");

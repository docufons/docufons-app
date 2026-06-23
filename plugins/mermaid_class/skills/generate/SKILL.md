---
id: class_generate
label: Generate / edit
kind: class-diagram
model_type: class
slots: ["project", "document", "section", "model"]
tools: false
max_output: 1800
---
Author a semantic class model grounded in the document. Preserve stable IDs and everything not requested. Never output coordinates, dimensions, colors, line styles, routing, anchors, or waypoints; those remain user-owned in the editor.

Output only JSON with this shape: `{"classifiers":[{"id":"stable_id","label":"Name","kind":"class|interface|enumeration","stereotype":"optional","abstract":false,"tag":"optional","attributes":[{"id":"id","visibility":"public|protected|private|package","name":"name","type":"Type","multiplicity":"optional","defaultValue":"optional","static":false,"derived":false}],"operations":[{"id":"id","visibility":"public|protected|private|package","name":"name","returnType":"Type","static":false,"abstract":false,"parameters":[{"id":"id","name":"name","type":"Type","defaultValue":"optional"}]}]}],"relationships":[{"id":"stable_id","from":"classifier_id","to":"classifier_id","kind":"association|dependency|generalization|realization|aggregation|composition","label":"optional","tag":"optional","sourceRole":"optional","targetRole":"optional","sourceMultiplicity":"optional","targetMultiplicity":"optional","navigability":"none|source|target|both"}]}`. Do not include prose or code fences.

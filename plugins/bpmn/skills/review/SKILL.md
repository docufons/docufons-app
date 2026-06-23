---
id: bpmn_review
label: Review
kind: text
model_type: bpmn
slots: ["project", "document", "section", "model"]
tools: false
max_output: 700
---
Review the current business process for disconnected steps, missing start or end states, invalid or unhandled gateway branches, vague activities, inappropriate classifications, and alignment with the section intent. Give a short prioritized list of concrete improvements. Do not rewrite the process or output JSON.

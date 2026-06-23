# Model editors guide

DocuFons model editors are embedded diagram editors for architecture, process,
class, sequence, and infrastructure views. They all follow the same basic pattern:

- edit visually on the canvas;
- refine details in **Properties**;
- use **Source** for stable, text-based edits;
- use **Mermaid** where the editor supports Mermaid-friendly notation;
- use **Copilot** to ask questions, request proposed changes, or review the model;
- click **Save model** when you want the document to keep the current model and
  generated preview.

The editors are intentionally semantic. A diagram is stored as a model specification
plus an SVG/PNG preview, not just as pixels on the page.

## Shared editor workflow

Most native editors use a full-screen shell:

1. Open a model block from the document.
2. Edit the diagram visually or through a text tab.
3. Apply or discard any dirty text drafts.
4. Click **Save model**.
5. Return to the document section.

If a Source or Mermaid tab has unapplied changes, saving is blocked. This prevents a
common mistake where a text draft looks correct but has not yet been applied to the
actual model.

## Properties tab

The **Properties** tab changes based on what is selected.

- Select the diagram background to edit diagram-level settings such as canvas size,
  spacing, orientation, or auto-arrange.
- Select an element to edit its label, tag, type, color, or relationship details.
- Select a connector/message/flow to edit endpoints, label, style, or semantic type.

Use Properties when you want safe, form-based editing.

## Source tab

The **Source** tab is DocuFons' stable text representation of the model. It is useful
for quick bulk edits, predictable IDs, and AI-friendly review.

General rules:

- Each item has a stable ID.
- Updates are atomic: invalid input does not partially change the model.
- Existing geometry, color, and routing are preserved where stable IDs still match.
- Dirty drafts are preserved when switching tabs.
- You must click **Update** before the model changes.
- You can click **Discard** to reload Source from the current canvas model.

## Mermaid tab

The **Mermaid** tab is available in editors where Mermaid is a natural developer-facing
notation, currently:

- Sequence Diagram
- Class Diagram

Mermaid edits are also atomic. Unsupported syntax is reported instead of being silently
dropped. The supported Mermaid subset is intentionally practical rather than complete.

Use Mermaid when developers already have a snippet, want to copy/paste from existing
documentation, or prefer text-first modeling.

## Copilot tab

The **Copilot** tab supports three patterns:

- **Ask** answers a general question and never changes the model.
- **Generate / edit** proposes a model change. You must click **Apply** before it
  changes the diagram.
- **Review** comments on the current model and never changes it.

Conversation history follows the same pattern as the main document workspace. Use it
to revisit recent model-specific or document-level discussion.

## Architecture Canvas

The Architecture Canvas editor is a general-purpose architecture diagram canvas.

Use it for:

- application views;
- solution component maps;
- technology views;
- deployment sketches;
- system context diagrams.

Key ideas:

- Start with general elements rather than hundreds of framework-specific shapes.
- Use the optional **Tag** field to classify elements according to your organization,
  such as `application`, `actor`, `data store`, `security`, or framework-specific terms.
- Use containers to show grouping, tiers, boundaries, or ownership.
- Use Source for quick block and connection edits.

This keeps the editor approachable while still allowing teams to align it with their
own architecture framework.

## Business Process editor

The Business Process editor is a lightweight process editor. It is not trying to be a
full BPMN modeling tool in this release.

Use it for:

- business workflows;
- approval flows;
- operational handoffs;
- process documentation inside solution or business architecture documents.

Supported concepts include:

- lanes;
- events;
- activities;
- gateways;
- messages and artifacts;
- sequence, message, and association flows;
- Source editing;
- Copilot Ask / Generate / Review.

The editor preserves process semantics and geometry so a future BPMN export can be
added deterministically.

## Class Diagram editor

The Class Diagram editor is a native UML-style class editor with a synchronized
Mermaid view.

Use it for:

- domain models;
- service contracts;
- data structures;
- interface sketches;
- implementation-oriented design views.

Supported concepts include:

- classes, interfaces, and enumerations;
- attributes and operations;
- structured operation parameters;
- relationship types such as association, dependency, inheritance, realization,
  aggregation, and composition;
- class color and border controls;
- Source editing;
- Mermaid editing.

The Properties tab is best for structured editing. The Mermaid tab is best when a
developer already has Mermaid class syntax or wants to copy the diagram into another
developer document.

## Sequence Diagram editor

The Sequence Diagram editor is timeline-first. Participants are arranged horizontally,
and messages flow vertically over time.

Use it for:

- API interactions;
- user journeys;
- service-to-service flows;
- request/response behavior;
- error-path or alternative-path discussion.

Supported concepts include:

- actors and participants;
- participant colors;
- sync, async, return, create, and destroy messages;
- notes;
- basic fragments such as `alt`, `opt`, `loop`, and `par`;
- Source editing;
- Mermaid editing.

### Add a message visually

The current visual workflow is:

1. In the left **Messages** palette, choose the message type:
   `sync`, `async`, `return`, `create`, or `destroy`.
2. Click the toolbar message button, or click **+ Message** in Properties when the
   diagram background is selected.
3. Select the new message on the canvas.
4. In Properties, edit:
   - label;
   - from participant;
   - to participant;
   - message type.

Direct drag-from-lifeline-to-lifeline creation is not included yet. That is a good
candidate for a future interaction improvement.

### Add a message through Source

Example:

```text
PARTICIPANTS
user : User | actor | #customer
app : App | participant | #system

STEPS
m1 : user -> app | login request | sync
m2 : app -> user | login response | return
```

### Add a message through Mermaid

Example:

```mermaid
sequenceDiagram
  actor user as User
  participant app as App
  user->>app: login request
  app-->>user: login response
```

When you click **Update**, the Mermaid is parsed back into the DocuFons sequence
model. Existing colors and layout are preserved where possible.

## IaC Canvas

The IaC Canvas editor is the infrastructure-oriented canvas. It is useful for quick
cloud and deployment sketches.

Use it for:

- cloud resources;
- infrastructure groupings;
- deployment topology;
- environment sketches.

It is still simpler than the newer native editors and does not yet have the full
Properties/Source/Copilot pattern.

## Practical tips

- Prefer canvas editing for layout and quick exploration.
- Prefer Properties for precise element details.
- Prefer Source for bulk edits with stable IDs.
- Prefer Mermaid when collaborating with developers who already use Mermaid.
- Always apply or discard text drafts before saving.
- Use tags to map general DocuFons elements to your organization's own framework.

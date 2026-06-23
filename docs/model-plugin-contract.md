# Model editor plugin contract

DocuFons model editors register themselves with `window.registerModelPlugin`. The
document workspace owns persistence and navigation; a plugin owns only its
editor UI and model specification.

## Manifest

A plugin provides `apiVersion`, `specVersion`, `id`, `label`, `group`,
`runtime`, `nameBinding`, `capabilities`, and `createEmpty()`. Inline plugins
also provide `mount(host, spec, bridge)`; iframe plugins provide `source`.
Plugins may request the complete modal surface with `shellMode: "full"` and
declare AI skills in `ai.skills`. Repository-level `plugin.json` files identify
the frontend entry, backend validator module, and each included `SKILL.md`.

`runtime` is `inline` or `iframe`. `nameBinding` is `model-title`,
`figure-caption`, or `none`. Architecture Canvas uses an iframe and binds its
name to the figure caption. Current first-party editors remain supported by an
inline compatibility adapter.

The normalized asynchronous controller exposes `ready`, `getState()`,
`getSpec()`, `setSpec()`, `getPreview()`, `getTitle()`, `setTitle()`,
`isDirty()`, `markSaved()`, and `destroy()`. Existing synchronous controllers
are normalized automatically.

## Host bridge

The bridge is the only supported dependency on the document workspace:

- `context` is one immutable origin context: project, document, section,
  content block, and model identifiers/titles.
- `actions.requestSave()` asks the host to use its existing model API.
- `actions.requestClose()` closes the editor.
- `actions.returnToOrigin()` closes the editor and focuses its content block.
- `ai.run()` and `ai.feedback()` use the existing DocuFons AI harness.
- `services` contains optional host capabilities such as semantic canvas layout.

Plugins must not call document persistence APIs or reach into workspace DOM.

## Iframe protocol

Iframe plugins use protocol version 1 on the `docufons:model-plugin` channel.
Every message identifies the plugin and editor instance. The shared transport
handles initialization, state requests, dirty state, save/close/origin actions,
AI requests/results, feedback, errors, and destruction. Messages are accepted
only from the expected same-origin iframe window.

The Architecture Canvas runtime contains no editor-specific host transport and
does not invoke functions on its parent window. Future external plugins can add
sandbox restrictions without changing the document workspace contract.

## Architecture canvas specification

Architecture canvas version 2 has two element collections: `blocks` and
`connectors`. The complete element objects are stored unchanged in the existing
`models.spec_json` column; no new backend entity or migration is required.

A block includes identity, label, optional tag/icon, shape, containment parent,
geometry, fill/border styling, and an optional `metadata` object. A connector
includes identity, endpoints, label, routing, endpoint anchors, styling, and an
optional `metadata` object. Metadata is extension-safe and is preserved by
property and source editing. When a version-1 canvas is opened, its original
element record is retained in `metadata.legacy` while visible fields are mapped
to version 2.

Containment remains the editor's tested parent-block behavior. The host neither
validates nor changes that logic.

## Adoption status

Architecture Canvas is the reference iframe plugin. IaC Canvas, Sequence,
Class, and BPMN are independent repository-level packages registered through
the same kernel; they currently retain inline controllers while preserving their
existing UI and logic. AI instructions are loaded from one `SKILL.md` per capability,
while Python handlers validate and normalize all generated output.

# DocuFons

DocuFons is a **collaborative AI platform for professional document automation and
optimization**. It helps teams connect requirements, user stories, business functions,
meeting decisions, and solution architecture without replacing their original systems
of record. As changes happen across DevOps, SharePoint, meetings, and project
workflows, DocuFons keeps related documents current, connected, traceable, and
source-aligned — so scattered updates naturally converge into living documentation.

**Contact us for enterprise edition.**


## About public repository

This public repository includes the `0.1.0` release, which is an early MVP beta intended for individual use and evaluation. It is **not** yet
designed for multi-user or networked deployment — authentication and a production
deployment profile are future work. 

The `0.1.0` release includes a single-user document workspace
that handles professional documents of almost any kind — from scratch or from your
organisation's own templates. A numbered, recursive section outline holds rich text,
images, tables, and embedded **model diagrams**, with one-click export to Microsoft
Word, PDF, and HTML. Content and model editors are **plugins**, so new business-area
capabilities can be added without touching the core. Collaboration, integrations, and
traceability are planned for future releases.


Issues, discussions, and plugin-design feedback are welcome. External code and content
contributions and pull requests are not currently accepted.
See [`CONTRIBUTING.md`](CONTRIBUTING.md).

## What it does

- **Projects → Documents.** A project groups any set of related documents — a product
  spec alongside design notes, a business case alongside its solution overview, a set of
  meeting minutes alongside the decisions they produced. There is no assumption about
  document type.
- **Numbered recursive sections.** Build an outline of sections (1, 1.1, 1.1.1, 2 …).
  Numbers derive from tree position and recompute automatically on add, reorder, or
  delete — you only ever type titles. Sections can also be **front matter** (unnumbered)
  or **appendices** (A, B, C).
- **Five content-block types**, freely interleaved inside any section: sub-section,
  rich text, image, table, and model/diagram.
- **Model editors as plugins.** Ships with five initial editors: an architecture canvas
  and an IaC infrastructure canvas (drag-and-drop boxes, containers, and arrows),
  a native **Sequence Diagram** editor, a native **Class Diagram** editor, and an approachable
  **Business Process** editor. The native editors provide synchronized semantic source editing
  (including editable Mermaid in Sequence and Class diagrams), tags, patterns, persistent canvas sizing, color controls, and AI-assisted questions,
  proposals, reviews, and document-thread history.
  Each model is stored as a notation-agnostic spec plus an SVG/PNG snapshot. More
  business-area editors are planned — see [Adding a plugin](#adding-a-new-editor-plugin)
  below.
  For editor-specific workflows, see the [Model editors guide](docs/MODEL_EDITORS.md).
- **Professional Word export.** US-Letter pages, a title page, an auto-updating table
  of contents, computed section numbering on built-in heading styles, real list
  numbering, shaded-header tables, embedded figures with captions (Figure / Table n),
  and a page-number footer.
- **PDF and HTML export.** The same document exports to a self-contained styled HTML
  file and to PDF, with a clickable contents list and working cross-reference links.
  PDF uses WeasyPrint (no Office required).
- **Whole-project export.** Export every document in a project as one combined Word,
  PDF, or HTML file.
- **Templates.** The template system is generic — start from your organisation's own
  document structures, or save any document as a reusable template. Two
  architecture-oriented templates ship built in (TOGAF Architecture Definition
  Document and Solution Overview) as a starting point.
- **Version history.** Save labelled checkpoints, compare a version against the current
  document (block-level diff), and restore — restoring first snapshots the current
  state, so it is always reversible.
- **Full-text search.** A search box across all documents (titles, section headings,
  rich text, table contents, captions, and tags) with results that deep-link to the
  exact section, figure, or table.
- **Cross-references.** Insert a live reference to a section, figure, table, or another
  document. The displayed number ("Section 2.1", "Figure 3") updates automatically on
  renumber and becomes a clickable link in the web view and in exports.
- **Tags.** Tag documents, filter a project by tag, and find them through search.
- **Drag-and-drop reordering.** Drag any block — including whole sections — by its grip
  handle and drop it anywhere, in the same section or another; numbering, figures, and
  references all recompute on drop.
- **Undo / redo.** Multi-step history for structural and text changes, via the toolbar
  or Ctrl/Cmd+Z and Ctrl+Y / Cmd+Shift+Z.
- **Import from Word.** *New document → From a Word .docx file…* parses an uploaded
  document into the section tree. Headings authored inside tables are recovered as real
  sections, and tables are brought in as editable table blocks.
- **AI assistant.** A context-aware Ask AI panel that proposes changes for you to
  accept or reject — off until you add a provider key. See [AI assistant](#ai-assistant).
- **Guidance sidebar.** Each section can carry template guidance and examples; hover a
  section (or click its **?**) to see it in a right-hand help panel. The left and right
  sidebars are drag-resizable.

## AI assistant

The right-hand panel includes an in-context AI assistant. It knows which project,
document, and section you are on — it assembles the project summary, the document
outline, and the current section's guidance and content — and offers four actions:
ask a question, review the current section against its guidance, review the whole
document for gaps and ordering, and generate a table for the section. The assistant
always **proposes** — nothing is written to the document until you click insert,
keeping a human in the loop — and every suggestion has thumbs up/down feedback.

It is on by default but needs a provider key to do real work. Set `OPENAI_API_KEY` —
no extra packages are required, as the provider calls the REST API directly with the
Python standard library (exact token usage/cost come back in each response). Until a
key is set, the panel shows a clear note and the rest of the workspace is unaffected.
The default model is `gpt-4.1-mini`.

Everything tunable lives in one place (`web/config.py`, all env-overridable):

```
AI_ENABLED=true                 # master switch
LLM_MODEL=gpt-4.1-mini          # any row in MODEL_REGISTRY (gpt-4.1, -mini, -nano, mock)
OPENAI_API_KEY=...              # read from the environment, never stored in code
OPENAI_BASE_URL=                # optional gateway or proxy
AI_MAX_CONTEXT_TOKENS=12000     # prompt budget — caps cost even though the model takes 1M
AI_MAX_OUTPUT_TOKENS=900        # output cap
AI_TEMPERATURE=0.2              # low for consistent, factual prose
AI_DAILY_COST_CAP_USD=2.0       # hard daily spend guardrail
AI_MAX_TOOL_ITERS=3             # bounded orchestration
```

Switching model or provider is a one-line change to `LLM_MODEL` (or a new row in
`MODEL_REGISTRY`). All calls go through a single metered client so token use and cost
are tracked consistently. A built-in `mock` provider runs the whole flow offline with
no key and no network — which is what the tests use.

Usage and learning data are written to a **separate** SQLite database
(`data/ai_archive.db`, configurable via `AI_ARCHIVE_DB`) so chat history and raw logs
can grow without touching the main app DB. It captures, per interaction, the request,
assembled-context references, model/version, response, token counts, cost, latency,
and the human verdict plus the text actually kept. Optional admin endpoints expose
daily usage rollup (`GET /api/admin/ai/usage`) and training-ready JSONL export
(`GET /api/admin/ai/export.jsonl`) — both are **disabled by default**
(`DOCUFONS_ADMIN_API_ENABLED=true` to enable).

## Requirements

- Python 3.9+
- Internet access on the document page for Mermaid and the Inter web font.
  The canvas editors and core document workspace function without those CDNs.
- **PDF export only:** WeasyPrint and its native libraries.
  - Debian/Ubuntu: `sudo apt-get install libpango-1.0-0 libpangocairo-1.0-0 libgdk-pixbuf-2.0-0 libffi-dev`
  - macOS: `brew install pango gdk-pixbuf libffi`
  - Then: `pip install -r requirements-pdf.txt`
  - If WeasyPrint is not installed, Word and HTML export still work and PDF returns a
    clear message explaining how to enable it.

## Setup

```bash
git clone <repository-url>
cd docufons
python -m venv .venv
```

Activate the environment:

```bash
# Windows
.venv\Scripts\activate

# macOS / Linux
source .venv/bin/activate
```

Then:

```bash
pip install -r requirements.txt
python flask_app_local_docufons.py
```

Open http://127.0.0.1:5000 for the landing page, then choose **Get started** to enter
the workspace at `/workspace`. Runtime data is created under `data/` and is Git-ignored.
Set `DOCUFONS_DATA_DIR` to store it elsewhere.

Copy `.env.example` values into your shell or environment manager as needed — the
application does not load `.env` files automatically.

## Using it

1. Create a project, then a document — optionally starting from a template.
2. Set the title and meta fields (subtitle, author, version, status, date) that appear
   on the title page. Add **tags** from the Tags button.
3. Use **+ Add content** inside any section to add a sub-section, rich text, image,
   table, or model. Reorder with the ↑ ↓ ✕ controls or by dragging the ⠿ grip handle;
   undo/redo any change. The left-hand outline shows live numbering and jumps to any
   section.
4. For a model, pick a type, draw it in the full-screen editor, and **Save model**. The
   diagram appears inline; click it to edit again.
5. In rich text, press **§** to insert a cross-reference to a section, figure, table,
   or another document. Its number updates automatically as the document changes.
6. Use **Save as template** to reuse a document's structure, and **History** to save,
   compare, and restore versions.
7. Click **Export** and choose Word, PDF, or HTML. Whole-project export is on the
   project page. In Word, the table of contents updates on open (or press F9).
8. The search box at the top finds content across every document and links straight
   to it.

Edits autosave continuously.

## How it is organised

```
docufons/
  flask_app_local_docufons.py  Thin entrypoint — create_app() then run
  requirements*.txt  README.md  BUILD_INFO.txt
  web/                         Application package (Flask factory + blueprints)
    __init__.py                  create_app(): config, DBs, blueprint registration
    config.py                    model registry, guardrails, AI on/off, data paths
    shared/                      domain layer shared by all blueprints
      db.py  render_model.py  search.py  dbutil.py
    exporters/                   export_docx.py  export_html.py  export_pdf.py
    importers/                   import_docx.py
    blueprints/                  each blueprint is its own package (__init__ + routes)
      workspace/                 document workspace: pages, REST API, exports
      ai/                        harness, skill loader, context, tokens, archive, llm/providers
                                 handlers/ (text, table, mermaid, canvas, bpmn)
      admin/                     AI usage analytics + training-data export
      auth/                      authentication placeholder
  plugins/                    Full-stack model-plugin packages
    <plugin>/                   plugin.json, frontend/, skills/*/SKILL.md
  skills/                     Built-in document AI capabilities, one SKILL.md each
  templates/   static/          Jinja pages and shared CSS/JS
  data/                         local runtime SQLite files and uploads (Git-ignored)
```

## Adding a new editor plugin

Model editors register a versioned manifest with the shared plugin kernel. Plugins may
run inline or in a same-origin iframe and receive one immutable Origin Context plus
explicit host services for persistence, AI, navigation, and layout. The host persists
`model_type`, the plugin-owned specification, and previews without notation-specific
backend code — so a plugin for any business area (requirements, user stories, risk
registers, wireframes, data models, and so on) can be added without changing the core.

Architecture Canvas is the reference iframe implementation. Read
[`docs/model-plugin-contract.md`](docs/model-plugin-contract.md) and browse
`plugins/architecture_canvas/` before building a new editor. Each AI capability has
its own `SKILL.md`; plugin-specific capabilities live beside their plugin.
The publication boundary and future private-extension rules are documented in
[`docs/REPOSITORY_STRUCTURE.md`](docs/REPOSITORY_STRUCTURE.md).

## Configuration and privacy

DocuFons is a local, single-user MVP. It binds to `127.0.0.1`, disables Flask debug
mode, and disables the admin/export API by default. Do not expose it to a network
without adding authentication and a production WSGI/reverse-proxy configuration.

AI is optional. When a provider key is configured, the prompt and selected document
context are sent to that provider. Interaction history is stored locally in
`data/ai_archive.db`. Keep that file private, back it up only when needed, and delete
it to clear the local AI archive. All workspace documents and uploads live under
`data/` — back up that whole directory together.

## Tests

```bash
python -m unittest discover -s tests -p "test_*.py"
node tests/model_plugin_contract.test.js
```

GitHub Actions runs both suites across Python 3.9, 3.11, and 3.13.

## Feedback and contributions

Bug reports, feature proposals, integration ideas, and plugin-design feedback are
welcome through the repository's issue tracker. External code or content contributions
and pull requests are not currently accepted, and no CLA is currently offered.

See [`CONTRIBUTING.md`](CONTRIBUTING.md) for the current policy.

## License and editions

DocuFons is source-available under the **Elastic License 2.0** (`Elastic-2.0`).
You may use, copy, distribute, make available, and prepare derivative works subject to
the limitations and conditions in [`LICENSE`](LICENSE). In particular, you may not
offer DocuFons to third parties as a hosted or managed service that exposes a substantial
set of its features.

This is a source-available licence, not an open-source licence. It applies only to files
in this repository unless a file explicitly states otherwise. Future commercial editions,
hosted services, or premium plugins may be offered under separate terms. Third-party
components retain their own licenses; see
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

## Notes and limits

- Single user, no authentication — intended to run locally. Multi-user collaboration
  is planned for a future release.
- Rich text supports bold, italic, underline, bulleted/numbered lists, links, and
  cross-reference chips.
- Versioning captures document **structure** (sections, titles, text, tables, captions,
  and references). Models and images are shared live entities — an old version shows a
  referenced diagram's current state, not a historical copy.
- Cross-references in exports render as static internal links (Word bookmarks, HTML/PDF
  anchors) rather than live Word REF fields. Cross-document links resolve within a
  whole-project export.
- Undo/redo covers the document body, title, and meta. Tags and saved model edits are
  tracked separately.

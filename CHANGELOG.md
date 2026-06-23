# Changelog

All notable changes to DocuFons are documented here.

## [0.1.0] - 2026-06-23

### Added

- Unified model-plugin kernel, host bridge, and versioned iframe transport.
- Architecture Canvas reference plugin with Origin Context, AI integration, metadata-preserving
  legacy migration, containment, source editing, and figure-caption name binding.
- Native Business Process, Class Diagram, and Sequence Diagram editors with synchronized
  Properties, Source, Mermaid where appropriate, Copilot, and full-screen iframe workflows.
- Product landing page and `/workspace` entry point for the local document workspace.
- GitHub Actions CI, backend smoke tests, plugin contract tests, release documentation, and
  secure local-release defaults.
- Elastic License 2.0 (`Elastic-2.0`) for the source-available DocuFons application.
- Repository-level full-stack plugin packages and inspectable `SKILL.md` capabilities.

### Changed

- Runtime databases and uploads are now explicitly treated as local, Git-ignored data.

### Security

- Flask debug mode is disabled by default.
- Admin AI archive endpoints are disabled by default.
- Upload size limits, raster image signature checks, SVG preview checks, and response security
  headers were added.

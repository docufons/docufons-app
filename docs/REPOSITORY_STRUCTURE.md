# Repository structure and publication boundary

## Public source-available repository

`docufons-app` contains the complete functional application released under the
Elastic License 2.0, including the workspace, import/export, AI harness, built-in
skills, model editors, tests, and documentation.

Core document AI capabilities live under `skills/<capability>/SKILL.md`. Model
plugins live under `plugins/<plugin>/` with a versioned `plugin.json`, frontend
entry point, and one `SKILL.md` per AI capability. Shared output validators remain
under `web/blueprints/ai/handlers/` because multiple plugins can intentionally use
the same representation, such as Mermaid or node/edge canvas JSON.

The application discovers manifests at startup, imports each declared validator,
loads the declared skills, and exposes only the plugin's `frontend/` directory as
web assets. A clean public installation must never depend on a private package.

## Not published

The following are runtime or internal materials rather than source distribution:

- Environment files, API keys, local databases, seeds, or feedback datasets
- Internal roadmaps, pricing, sales material, and editable brand-source assets
- Hosted-service credentials and operational data

## Possible future private repository

A separate `docufons-commercial` repository should be created only when genuine
commercial functionality exists. Appropriate candidates include multi-user identity,
SSO and RBAC, tenancy, collaboration, billing and entitlements, managed-cloud
operations, enterprise connectors, proprietary agents, and premium plugin or template
packs. It should register through the same public plugin and skill contracts.

## Contribution policy

Issues and design feedback are welcome. External code and content contributions are
not currently accepted, and no contributor licence agreement is offered. Maintainers
should implement accepted ideas independently and keep provenance reviewable.

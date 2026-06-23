# Contributing to DocuFons

Thank you for your interest in improving DocuFons.

## Current contribution status

Issues, bug reports, feature proposals, architecture discussions, and plugin-design feedback
are welcome. External code or content contributions and pull requests are **not currently
accepted**. Please do not submit code, documentation, templates, translations, or patches;
unsolicited pull requests may be closed without review.

This policy preserves clear ownership while the source-available product and possible future
commercial offerings evolve. No contributor licence agreement is currently offered. This
document will be updated before external contributions are accepted.

## Development setup

1. Create and activate a Python 3.9+ virtual environment.
2. Run `pip install -r requirements-dev.txt`.
3. Start the app with `python flask_app_local_docufons.py`.

Maintainers should run:

```bash
python -m unittest discover -s tests -p "test_*.py"
node tests/model_plugin_contract.test.js
```

## Maintainer changes

- Record the user problem and the chosen solution.
- Keep runtime databases, uploads, keys, exported documents, and AI archives out of commits.
- Update documentation when configuration or behavior changes.
- Add a changelog entry for user-visible changes.
- Do not introduce network services or telemetry without explicit discussion.

## Model editor plugins

Read `docs/model-plugin-contract.md`. Plugins own their specifications and editor UI; the host
owns persistence, Origin Context, navigation, and AI access. New third-party-style editors
should use iframe isolation and the versioned message protocol.

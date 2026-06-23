# Release checklist

## Repository

- [x] Add the official Elastic License 2.0 text (`Elastic-2.0`).
- [ ] Verify `git status` contains no databases, uploads, archives, keys, or IDE files.
- [ ] Update `CHANGELOG.md` and set the release version.

## Verification

- [ ] Install `requirements.txt` in a clean virtual environment.
- [ ] Run Python and Node test suites.
- [ ] Run the GitHub Actions matrix successfully.
- [ ] Test project/document/table/model create-save-reopen flows in a browser.
- [ ] Test Word and HTML export; test PDF when optional dependencies are installed.
- [ ] Test a clean data directory and both seed scripts.

## Security and documentation

- [ ] Confirm the server binds to `127.0.0.1` with debug disabled.
- [ ] Confirm admin archive export is disabled by default.
- [ ] Confirm README and landing page describe DocuFons as source-available under Elastic License 2.0, not open source.
- [ ] Review README setup, privacy, backup, and AI-provider disclosure.
- [ ] Review third-party versions and notices.

## Publication

- [ ] Follow `docs/GITHUB_UPLOAD.md` and inspect the staged file list manually.
- [ ] Create a `v0.1.0` tag.
- [ ] Attach release notes; do not attach a runtime database or user-data archive.

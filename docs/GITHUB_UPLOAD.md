# Manual GitHub upload

DocuFons does not initialize Git or configure a remote automatically. For the `0.1.0`
release, the repository includes the Elastic License 2.0 (`Elastic-2.0`) in `LICENSE`.
Use the following workflow from the repository root.

1. Create an empty GitHub repository. Do not ask GitHub to add a README, `.gitignore`, or
   licence when the local folder already contains them.
2. Initialize and inspect locally:

   ```bash
   git init -b main
   git status --short --ignored
   ```

3. Confirm that databases, uploads, `.env`, `.venv`, archives, internal tooling directories,
   and temporary screenshots are ignored.
4. Stage and inspect the exact publication set:

   ```bash
   git add .
   git diff --cached --name-only
   git diff --cached --check
   ```

5. If any private or generated file appears, unstage it and update `.gitignore` before continuing.
6. Commit and push using the repository URL shown by GitHub:

   ```bash
   git commit -m "Release DocuFons 0.1.0 MVP"
   git remote add origin <repository-url>
   git push -u origin main
   ```

7. Wait for the CI workflow to pass, then create the `v0.1.0` release and use the changelog as
   the release-note source.

Never upload a workspace database or AI archive as a release asset.

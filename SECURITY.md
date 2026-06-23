# Security policy

## Supported versions

Security fixes are applied to the latest released version of DocuFons.

## Deployment boundary

DocuFons v0.1 is a local, single-user application. It has no login or authorization layer.
Keep the default `127.0.0.1` binding. Do not expose it directly to a LAN or the internet.

The admin AI archive endpoints are disabled by default. Uploaded SVG files are rejected, and
stored model SVG previews are checked before being returned. These controls reduce risk but do
not turn the MVP into a multi-user service.

## Reporting a vulnerability

Use GitHub's private vulnerability reporting/security-advisory feature for the repository.
Do not include private documents, API keys, database contents, or AI archive records in a
public issue. Include the affected version, reproduction steps, and expected impact.

## Sensitive local files

Treat `.env`, `data/*.db`, `data/uploads/`, exported documents, and diagnostic logs as private.
Rotate any provider key that is accidentally committed or exposed.

# Security Policy

Homelab Ledger is designed for private, local-first homelab use.

## Reporting a Vulnerability

Please report vulnerabilities privately via
[GitHub security advisories](https://github.com/bravo-oscar/homelab-ledger/security/advisories/new)
— do not open a public issue. Include reproduction steps and the version or
commit you tested.

This is a small, spare-time project: expect an acknowledgment within 7 days and
a fix or mitigation plan within 30 days for confirmed issues. Reports about
exposing the app to the public internet without auth are working as documented
(see below) rather than vulnerabilities.

## Current Security Posture

This early MVP does **not** include authentication or authorization yet. Treat it as LAN/VPN-only software.

Do not expose it directly to the public internet.

## Safe Deployment Rules

- Run behind a trusted LAN or VPN.
- Use private GitHub repos for real homelab inventory/config.
- Do not commit real IP maps, hostnames, SSH details, secrets, tokens, backup paths, or runbooks containing credentials.
- Store production data only in the SQLite database or private environment/config files.
- Back up the SQLite database securely.
- Add reverse-proxy authentication before exposing beyond a trusted network (see `docs/reverse-proxy-auth.md`).

## Data Model Warning

Runbooks and notes may contain sensitive operational details. Keep the database private.

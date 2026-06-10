# Security Policy

Homelab Ledger is designed for private, local-first homelab use.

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

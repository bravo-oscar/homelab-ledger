# Homelab Ledger

A local-first HomeOps Control Center for homelabs.

Homelab Ledger tracks what you run, where it lives, whether it is healthy, whether it is backed up, and how to recover it when something breaks.

![Homelab Ledger dashboard](docs/images/dashboard.png)

## MVP Promise

Answer five questions quickly:

1. What hosts and services exist?
2. Where are they running?
3. Are they healthy right now?
4. Are they backed up?
5. What do I do when one turns red?

## Stack

- Node + TypeScript
- Fastify API
- SQLite local database
- React + Vite frontend
- Local-first deployment, Docker/LXC friendly

## Development

```bash
npm install
npm run dev
```

API defaults to `http://localhost:4010`.
Web defaults to `http://localhost:5173`.

## Status

The core roadmap (inventory, health checks, backup awareness, dependency map) is implemented:

- Host/service inventory with criticality, runbooks, and rollback plans
- HTTP/HTTPS, TCP, SMTP, TLS-expiry, heartbeat, ping, DNS, and SSH (disk/systemd)
  health checks on a scheduler, with a pluggable check-kind registry
  (`docs/extending-checks.md`)
- Incidents as a system of record: automatic open/resolve, manual create/edit,
  acknowledge, root-cause suppression, and maintenance windows
- Notifications over webhook, Telegram, and email, with per-severity floor and
  quiet hours
- Backup policies, recovery points, restore-order planning, and risk flags
- The ledger's own recovery story: scheduled self-backup (VACUUM INTO),
  download, and full JSON export/restore (with a pre-wipe safety snapshot)
- Read-only Proxmox/PBS and pfSense connectors with scheduled backup-artifact
  sync; a Docker connector with a Containers view linked to inventory
- Dependency graph, blast-radius, and host-impact views
- CSV import (preview-first), JSON import/export, background network discovery
- `/metrics` Prometheus exposition and an append-only audit log
- Docker/LXC deployment assets and GitHub Actions CI

See `ROADMAP.md`, `docs/product-plan.md`, and `docs/deployment.md`.

## Try it with example data

Local dev (`npm run dev`) seeds demo data on first run; Docker Compose
deployments start empty (set `SEED_DEMO_DATA=true` in `.env` before the first
boot to seed the demo there too). To load a fuller example homelab, open
**Bulk Import** in the UI (enable admin controls), upload
`examples/example-homelab.csv`, preview, then import — it creates 6 devices,
7 services, and their checks.

## Security Note

This MVP has no built-in auth. Run it LAN/VPN-only, or front it with an
authenticating reverse proxy — see `docs/reverse-proxy-auth.md`. Do not commit
real infrastructure inventory, secrets, or private runbooks. See `SECURITY.md`
and `docs/private-ops.md`.

## Docker

```bash
cp .env.example .env   # optional: connectors, notifications, tuning
docker compose up -d --build
```

Then open `http://localhost:4010`.

## Contributing

Bug reports, feature requests, and environment reports are welcome via the
issue templates. See `CONTRIBUTING.md` for local setup and PR expectations.

## Project Status

Usable and actively developed (v0.2.0; see `CHANGELOG.md` for the in-progress
work since). The repo is public for testers — expect rough edges, and keep your
real inventory in your own private database, not in forks of this repo. The
packaging history lives in `docs/public-release-plan.md`.

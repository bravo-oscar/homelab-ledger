# Homelab Ledger

A local-first HomeOps Control Center for homelabs.

Homelab Ledger tracks what you run, where it lives, whether it is healthy, whether it is backed up, and how to recover it when something breaks.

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

MVP scaffold is running:

- SQLite schema and demo seed data
- Host and service CRUD endpoints
- Basic dashboard with add-host/add-service forms
- Manual and scheduled HTTP health checks
- Automatic incident open/resolve behavior
- Docker/LXC deployment assets
- GitHub Actions CI

See `ROADMAP.md`, `docs/product-plan.md`, and `docs/deployment.md`.


## Security Note

This MVP has no auth yet. Run it LAN/VPN-only. Do not commit real infrastructure inventory, secrets, or private runbooks. See `SECURITY.md` and `docs/private-ops.md`.

## Docker

```bash
docker compose up -d --build
```

Then open `http://localhost:4010`.

## Future Public Packaging

This repo is private-first, but the project is being kept generic enough to package publicly later for testers. See `docs/public-release-plan.md`.

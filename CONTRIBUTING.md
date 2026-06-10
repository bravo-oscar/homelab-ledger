# Contributing to Homelab Ledger

Thanks for helping make homelab operations less guessy. This guide covers local
setup, project layout, and what a good PR looks like.

## Project principles

- **Local-first.** No required cloud services. SQLite on disk is the source of truth.
- **Read-only toward infrastructure.** Connectors observe (Proxmox, PBS, pfSense);
  they never trigger backups, restores, restarts, or deletes.
- **Generic in Git.** No real hostnames, IPs, tokens, or private runbooks in the
  repo — demo data stays fictional (`192.0.2.x`, `example.lab`).

## Getting started

```bash
git clone https://github.com/bravo-oscar/homelab-ledger.git
cd homelab-ledger
npm install
npm run dev
```

API runs at `http://localhost:4010`, web UI at `http://localhost:5173`. Demo
data is seeded on first run (`SEED_DEMO_DATA=true`). Configuration lives in
`.env` — see `.env.example` for every option.

## Layout

| Path | What it is |
| --- | --- |
| `packages/api` | Fastify API, SQLite schema/migrations, check runner, connectors |
| `packages/web` | React + Vite frontend; pure view logic lives in `src/lib` |
| `packages/shared` | Constants and schemas shared by both |
| `docs/` | Deployment, connectors, auth, and planning docs |

Most business logic is in plain functions (`packages/api/src/*.ts`,
`packages/web/src/lib/*.ts`) with colocated `*.test.ts` files — components and
routes stay thin.

## Before you open a PR

Run the full gate locally; CI runs the same:

```bash
npm test
npm run check
npm run build
```

- Add or update tests for behavior changes. Selector/impact logic in
  `packages/web/src/lib` and runner/connector logic in `packages/api/src`
  should be covered by unit tests, not manual clicking.
- Keep new check kinds, connectors, and views read-only and opt-in via env vars.
- Match the surrounding code style; there is no separate linter — `tsc` strict
  mode is the bar.
- Describe the operator-facing effect in the PR description, not just the code
  change.

## Adding a check kind

Health checks are pluggable — see `docs/extending-checks.md` for the handler
registry and a worked example.

## Reporting issues

Use the issue templates (bug, feature request, environment report). For
security problems, follow `SECURITY.md` instead of opening a public issue.

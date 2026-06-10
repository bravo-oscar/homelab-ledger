# Project: Homelab Ledger Roadmap Cleanup + Polish Sprint

Goal: Close out loose roadmap ends and verify the whole app works as intended.

## Progress
- [x] Step 1: Audit roadmap phases 0-5 against the codebase -> Status: Done
- [x] Step 2: Finish unfinished work -> Status: Done
- [x] Step 3: QA + live end-to-end verification -> Status: Done

## Delivered
- Wired the orphaned `deleteImpact.ts` into the device/service delete confirms,
  so deletes warn about dependents, blast radius, unlinked services, and
  detached child devices. Added 7 tests.
- Added scheduled PBS backup-artifact sync (`startScheduledBackupSync`,
  `BACKUP_SYNC_INTERVAL_MS`, default 6h + startup prime, only when the PBS
  connector is configured). Wired into server start/shutdown, documented in
  `.env.example` and `docs/deployment.md`.
- Wrote `docs/reverse-proxy-auth.md` (VPN-only, Caddy basic/forward auth,
  nginx, Remote-User audit attribution) and checked off the auth-docs item in
  `docs/public-release-plan.md`; linked from `SECURITY.md`.

## Roadmap state after audit
- Phases 0-4: complete (inventory, checks, backup awareness, dependency map).
- Phase 5 (public packaging) remaining: issue templates, CONTRIBUTING.md,
  CODE_OF_CONDUCT.md, versioned releases/changelog, security disclosure
  process, README screenshots, optional built-in auth, plugin/check interface.

## QA
- `npm run check`, `npm test` (82 tests), `npm run build` all pass.
- Live smoke test: built server on a scratch DB; all 17 main API endpoints 200,
  check runner ran 6 checks, incidents auto-opened, host/service CRUD and
  deletes worked, unconfigured PBS sync degraded gracefully.

## State/Context
- Repo: /Users/bobaker/_DEV/homelab-ledger/homelab-ledger
- Branch: main (changes uncommitted as of this sprint)
- Last update: 2026-06-09
- Blockers: None.

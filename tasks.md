# Project: Homelab Ledger backup awareness and PBS integration

Goal: Turn the proven PBS restore test into durable backup posture tracking, then build read-only Proxmox/PBS automation.

## Progress
- [x] Step 1: Capture current PBS restore milestone in a durable backup plan doc
- [x] Step 2: Update roadmap/platform notes to point Phase 3 at Proxmox/PBS backup awareness
- [ ] Step 3: Add real recovery point for `LXC 100 -> LXC 910` in Bo's running Ledger instance
- [x] Step 4: Add connector schema/API scaffold for read-only backup sources/artifacts
- [x] Step 5: Build PVE read-only API collector for backup jobs, VM/LXC inventory, node health, storage usage, and recent task outcomes
- [x] Step 6: Build Proxmox core dashboard in Ledger: node metrics, VM/LXC status, storage pressure, backup posture
- [x] Step 7: Build PBS read-only snapshot collector for datastore snapshots and backup freshness
- [x] Step 8: Surface backup freshness in Infrastructure risks and workload cards
- [ ] Step 9: Verify locally, deploy, and record first automated backup sync

## State/Context
- Project path: `/home/claudio/.openclaw/workspace/projects/homelab-ledger`
- Current proof: PBS backup/restore pipeline succeeded for LXC 100 restored to LXC 910.
- Current rollout state, late 2026-06-03: PBS was restored from OVA, static IP restored to `10.2.3.4`, accidental root-disk datastore removed, larger datastore disk mounted at `/mnt/ugreen-pbs`, and datastore `UGREEN_PBS` recreated.
- PVE storage ID `PBS` points to datastore `UGREEN_PBS` using token `proxmox@pbs!PBS-api`.
- Tier 0 rollout (`103,107,117,129`) completed cleanly after datastore repair. Tier 1 rollout (`100,124,125,133`) landed; `134` was rerun after a signal interruption and still needs morning confirmation in PBS/Ledger.
- Morning verification before calling rollout done: confirm `134`, confirm Ledger sees Tier 0/Tier 1 snapshots, run one non-destructive restore test, record restore proof in Ledger, then add scheduled backup jobs.
- New doc: `docs/proxmox-pbs-backup-plan.md`
- Safety: first connector must be read-only. No delete, prune, overwrite, or automated production restore.
- Recommended order: PVE connector first, then PBS connector.
- Live validation: Ledger host can reach PVE/PBS. PVE 401 was caused by expired `claw@pam` user, fixed with `pveum user modify claw@pam -expire 0`. Dashboard now works from Ledger host. Claw VM remains VLAN-restricted from direct TCP access, expected.

## QA
- `npm run check` passed after PBS snapshot connector/UI work.
- `npm run build` passed after PBS snapshot connector/UI work.
- Temp API smoke test passed for `/api/proxmox/dashboard` using a throwaway SQLite DB with connector env unset.

---

# Project: Homelab Ledger Phase 1 Hardening Quick Wins
Goal: Land the first low-risk Phase 1 hardening changes from the 2026-06-04 north-star roadmap without clobbering the active PBS integration notes.

## Progress
- [x] Step 1: Inspect repo state and identify existing local edits -> Status: Done
- [x] Step 2: Select first safe tranche: parallel checks, DB health/readiness/shutdown, hardcoded tier/domain config -> Status: Done
- [x] Step 3: Install direct dependencies needed for implementation (`p-limit`, `pino`) -> Status: Done
- [x] Step 4: Implement parallel check execution with configurable concurrency -> Status: Done
- [x] Step 5: Implement pino logger config, DB-backed `/health`, `/ready`, and graceful SIGTERM/SIGINT -> Status: Done
- [x] Step 6: Externalize workload tier VMIDs and proxy base domain -> Status: Done
- [x] Step 7: Verify with `npm run check`, `npm run build`, and API smoke test -> Status: Done

## State/Context
- Project path: `/home/claudio/.openclaw/workspace/projects/homelab-ledger`
- Existing uncommitted edits before this work: `docs/deployment.md`, `docs/proxmox-pbs-backup-plan.md`, and `tasks.md` contain PBS rollout notes. Do not overwrite them.
- Roadmap source: `/home/claudio/.openclaw/media/inbound/homelab-ledger-roadmap---27f87a72-d2c9-4b5a-9a4b-8a70ed24d792.md`
- Relevant source evidence inspected: `packages/api/src/checkRunner.ts:228-255` has serial check loop; `packages/api/src/server.ts:131` has shallow health; `packages/api/src/server.ts:807-811` starts scheduler/listener without shutdown; `packages/api/src/proxmoxClient.ts:84-92` hardcodes workload tiers; `packages/api/src/db.ts:198-199`, `packages/api/src/importer.ts:5-7`, and `packages/web/src/main.tsx:203` contain `sambo.pw` defaults.
- Verification: `npm run check` passed; `npm run build` passed; temp API smoke returned 200 for `/health` and `/ready`; SIGTERM logged shutdown and exited.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 09:15 CDT

---

# Project: Homelab Ledger Phase 1 Migration and Audit Foundation
Goal: Add rollback-friendly migration versioning and an audit log foundation as the next Phase 1 hardening slice.

## Progress
- [x] Step 1: Add `schema_migrations` runner with checksums -> Status: Done
- [x] Step 2: Convert current schema to migration 001 and audit table to migration 002 -> Status: Done
- [x] Step 3: Add audit recording helper and generic mutation audit hook -> Status: Done
- [x] Step 4: Expose recent audit entries at `/api/audit-log` -> Status: Done
- [x] Step 5: Verify fresh migration, audit write, idempotent restart, typecheck, and build -> Status: Done

## State/Context
- New migration runner: `packages/api/src/db/migrate.ts`
- Migration versions: `001 baseline_inventory_monitoring_recovery`, `002 add_audit_log`
- Audit helper: `packages/api/src/lib/audit.ts`
- Verification: `npm run check` passed; `npm run build` passed; temp API smoke created a host, confirmed audit entry, confirmed two migrations, and restarted same DB cleanly.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 09:37 CDT

---

# Project: Homelab Ledger Shared Contract Foundation
Goal: Start Phase 1 shared contract work with a dedicated workspace package, shared constants, and first zod schemas.

## Progress
- [x] Step 1: Add `packages/shared` workspace -> Status: Done
- [x] Step 2: Add shared discovery/proxy constants -> Status: Done
- [x] Step 3: Add initial zod schemas for hosts, services, checks, and recovery points -> Status: Done
- [x] Step 4: Wire shared constants into API and web -> Status: Done
- [x] Step 5: Verify typecheck, build, and API smoke -> Status: Done

## State/Context
- Shared package: `packages/shared`
- Runtime constants now used by API and web: `DEFAULT_DISCOVERY_PORTS_TEXT`, `DEFAULT_PROXY_BASE_DOMAIN`
- Initial schemas exist but are not fully wired into route validation yet. Next safe chunk is API route parsing with these schemas.
- Verification: `npm run check` passed; `npm run build` passed; temp API smoke `/health` passed.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 09:37 CDT

---

# Project: Homelab Ledger Shared Schema API Validation
Goal: Begin using shared zod schemas in API route handlers for high-traffic CRUD validation.

## Progress
- [x] Step 1: Import shared host/service/check/recovery schemas into API -> Status: Done
- [x] Step 2: Validate host create/update bodies with `hostInputSchema` -> Status: Done
- [x] Step 3: Validate service create/update bodies with `serviceInputSchema` -> Status: Done
- [x] Step 4: Validate check create/update and recovery point create bodies -> Status: Done
- [x] Step 5: Verify valid create succeeds and invalid host payload returns 400 -> Status: Done

## State/Context
- Runtime route validation now starts from `@homelab-ledger/shared` schemas.
- Remaining follow-up: use shared schemas in web forms via react-hook-form/resolvers when that dependency is introduced.
- Verification: `npm run check` passed; `npm run build` passed; temp API smoke created a host and confirmed missing-name host payload returns HTTP 400.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 09:45 CDT

---

# Project: Homelab Ledger Web Decomposition First Cut
Goal: Start reducing `packages/web/src/main.tsx` safely by extracting only types and pure UI helper functions.

## Progress
- [x] Step 1: Extract web API/domain types to `packages/web/src/types.ts` -> Status: Done
- [x] Step 2: Extract pure formatting/status/proxy helpers to `packages/web/src/lib/ledgerUi.ts` -> Status: Done
- [x] Step 3: Update `main.tsx` imports without changing UI behavior -> Status: Done
- [x] Step 4: Verify typecheck and production build -> Status: Done

## State/Context
- `main.tsx` reduced from 739 lines to 602 lines.
- Extracted helper file: `packages/web/src/lib/ledgerUi.ts`
- Extracted types file: `packages/web/src/types.ts`
- Verification: `npm run check` passed; `npm run build` passed.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 09:50 CDT

---

# Project: Homelab Ledger Web Decomposition Second Cut
Goal: Continue reducing `packages/web/src/main.tsx` with behavior-preserving extraction.

## Progress
- [x] Step 1: Extract `jsonFetch` to `packages/web/src/lib/api.ts` -> Status: Done
- [x] Step 2: Extract initial form state/import hint to `packages/web/src/state/initialForms.ts` -> Status: Done
- [x] Step 3: Update `main.tsx` imports without changing UI behavior -> Status: Done
- [x] Step 4: Verify typecheck and production build -> Status: Done

## State/Context
- `main.tsx` reduced from 602 lines to 586 lines in this slice.
- Verification: `npm run check` passed; `npm run build` passed.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 09:55 CDT

---

# Project: Homelab Ledger Web Helper Test Harness
Goal: Add a minimal test harness for extracted pure web helpers before larger UI refactors.

## Progress
- [x] Step 1: Add Vitest to the web workspace -> Status: Done
- [x] Step 2: Add `npm --workspace @homelab-ledger/web test` script -> Status: Done
- [x] Step 3: Cover status, formatting, proxy target/warning, cert, host health, and backup labels -> Status: Done
- [x] Step 4: Verify test/check/build gates -> Status: Done

## State/Context
- Test file: `packages/web/src/lib/ledgerUi.test.ts`
- Verification: web Vitest passed 6 tests; `npm run check` passed; `npm run build` passed.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 09:52 CDT

---

# Project: Homelab Ledger Web JSX Artifact Cleanup
Goal: Remove stray diff-marker text from the Infrastructure view.

## Progress
- [x] Step 1: Remove literal `+` text before Critical Risks panel -> Status: Done
- [x] Step 2: Verify web tests, typecheck, and production build -> Status: Done

## State/Context
- File fixed: `packages/web/src/main.tsx`
- Verification: web Vitest passed; `npm run check` passed; `npm run build` passed.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 09:58 CDT

---

# Project: Homelab Ledger Dashboard Metrics Component
Goal: Extract a first pure presentational dashboard component from `main.tsx`.

## Progress
- [x] Step 1: Move metric card rendering to `packages/web/src/components/DashboardMetrics.tsx` -> Status: Done
- [x] Step 2: Replace inline metric section in `main.tsx` with the component -> Status: Done
- [x] Step 3: Verify web tests, typecheck, and production build -> Status: Done

## State/Context
- Component file: `packages/web/src/components/DashboardMetrics.tsx`
- Verification: web Vitest passed; `npm run check` passed; `npm run build` passed.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 09:59 CDT

---

# Project: Homelab Ledger Side Navigation Component
Goal: Extract the side navigation and shared active-view type from `main.tsx`.

## Progress
- [x] Step 1: Add `ActiveView` type to `packages/web/src/types.ts` -> Status: Done
- [x] Step 2: Move nav groups/rendering to `packages/web/src/components/SideNav.tsx` -> Status: Done
- [x] Step 3: Wire `main.tsx` to navigate through the new component -> Status: Done
- [x] Step 4: Verify web tests, typecheck, and production build -> Status: Done

## State/Context
- Component file: `packages/web/src/components/SideNav.tsx`
- Verification: web Vitest passed; `npm run check` passed; `npm run build` passed.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 10:00 CDT

---

# Project: Homelab Ledger App Header Component
Goal: Extract the hero/header actions from `main.tsx`.

## Progress
- [x] Step 1: Move header rendering to `packages/web/src/components/AppHeader.tsx` -> Status: Done
- [x] Step 2: Wire run-check, sync-check, and admin toggle callbacks through props -> Status: Done
- [x] Step 3: Verify web tests, typecheck, and production build -> Status: Done

## State/Context
- Component file: `packages/web/src/components/AppHeader.tsx`
- Verification: web Vitest passed; `npm run check` passed; `npm run build` passed.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 10:02 CDT

---

# Project: Homelab Ledger Root Test Script
Goal: Make the root workspace run available package tests with `npm test`.

## Progress
- [x] Step 1: Add root `test` script using workspace `--if-present` behavior -> Status: Done
- [x] Step 2: Verify `npm test`, `npm run check`, and `npm run build` -> Status: Done

## State/Context
- Root script: `npm --workspaces --if-present run test`
- Verification: root `npm test` ran web Vitest; `npm run check` passed; `npm run build` passed.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 10:03 CDT

---

# Project: Homelab Ledger Dashboard Operator Brief Component
Goal: Extract the dashboard operator brief from `main.tsx` as a presentational component.

## Progress
- [x] Step 1: Add `DashboardOperatorBrief` component -> Status: Done
- [x] Step 2: Pass counts and action callbacks from `main.tsx` -> Status: Done
- [x] Step 3: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Component file: `packages/web/src/components/DashboardOperatorBrief.tsx`
- Verification: `npm test` passed; `npm run check` passed; `npm run build` passed.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 10:04 CDT

---

# Project: Homelab Ledger Dashboard Next Actions Component
Goal: Extract dashboard next-best-action rendering from `main.tsx`.

## Progress
- [x] Step 1: Add `DashboardNextActions` component and action type -> Status: Done
- [x] Step 2: Replace inline next-actions JSX in `main.tsx` -> Status: Done
- [x] Step 3: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Component file: `packages/web/src/components/DashboardNextActions.tsx`
- Verification: `npm test` passed; `npm run check` passed; `npm run build` passed.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 10:05 CDT

---

# Project: Homelab Ledger PBS Rollout Notes
Goal: Bring the current PBS datastore rebuild and backup rollout notes into the roadmap/docs as a standalone recovery-planning slice.

## Progress
- [x] Step 1: Preserve current PBS rollout state in `docs/proxmox-pbs-backup-plan.md` -> Status: Done
- [x] Step 2: Add morning verification checklist before scheduled jobs -> Status: Done
- [x] Step 3: Update open questions/recommendation for read-only PVE+PBS sync -> Status: Done

## State/Context
- PBS datastore: `UGREEN_PBS` mounted at `/mnt/ugreen-pbs`
- PVE storage ID: `PBS`
- Tier 0 clean: `103,107,117,129`
- Tier 1 landed: `100,124,125,133`; `134` needs confirmation after rerun
- Verification: docs-only change, reviewed diff.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 10:06 CDT

---

# Project: Homelab Ledger API Test Harness
Goal: Add first API test coverage around migration safety, schema validation, and audit logging.

## Progress
- [x] Step 1: Add Vitest script/dependency to API workspace -> Status: Done
- [x] Step 2: Cover migration ordering, idempotence, checksum mismatch, and rollback behavior -> Status: Done
- [x] Step 3: Add temp-server integration smoke for invalid host input, valid host create, and audit row creation -> Status: Done
- [x] Step 4: Exclude test files from API production `dist` build -> Status: Done
- [x] Step 5: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Migration tests: `packages/api/src/db/migrate.test.ts`
- Integration smoke: `packages/api/src/server.integration.test.ts`
- API test command: `npm --workspace @homelab-ledger/api test`
- Verification: API Vitest passed 5 tests; root `npm test` passed 11 total tests; `npm run check` passed; `npm run build` passed.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 13:47 CDT

---

# Project: Homelab Ledger Dashboard Risk Radar Component
Goal: Extract Risk Radar rendering from `main.tsx` while keeping risk computation in the parent.

## Progress
- [x] Step 1: Add `DashboardRiskRadar` component and item type -> Status: Done
- [x] Step 2: Replace inline Risk Radar JSX in `main.tsx` -> Status: Done
- [x] Step 3: Preserve service/recovery navigation behavior through a callback -> Status: Done
- [x] Step 4: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Component file: `packages/web/src/components/DashboardRiskRadar.tsx`
- Verification: `npm test` passed; `npm run check` passed; `npm run build` passed.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 13:49 CDT

---

# Project: Homelab Ledger Admin Quick Actions Component
Goal: Extract dashboard admin quick actions from `main.tsx`.

## Progress
- [x] Step 1: Add `AdminQuickActions` component -> Status: Done
- [x] Step 2: Replace inline admin dashboard action JSX in `main.tsx` -> Status: Done
- [x] Step 3: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Component file: `packages/web/src/components/AdminQuickActions.tsx`
- Verification: `npm test` passed; `npm run check` passed; `npm run build` passed.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 13:50 CDT

---

# Project: Homelab Ledger Review Queue and Inventory Toolbar Components
Goal: Use the reset-window sprint to peel two safe presentational components out of `main.tsx`.

## Progress
- [x] Step 1: Extract `ReviewQueue` component and ticket group type -> Status: Done
- [x] Step 2: Extract `InventoryToolbar` component -> Status: Done
- [x] Step 3: Wire callbacks through props without changing behavior -> Status: Done
- [x] Step 4: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Components: `packages/web/src/components/ReviewQueue.tsx`, `packages/web/src/components/InventoryToolbar.tsx`
- Verification: `npm test` passed; `npm run check` passed; `npm run build` passed.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 13:53 CDT

---

# Project: Homelab Ledger Inventory Focus Panel Component
Goal: Extract inventory selected-host/service focus panel from `main.tsx`.

## Progress
- [x] Step 1: Add `InventoryFocusPanel` component -> Status: Done
- [x] Step 2: Preserve history/dependency/edit navigation callbacks -> Status: Done
- [x] Step 3: Normalize selected host/service `find()` results to null for strict typing -> Status: Done
- [x] Step 4: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Component: `packages/web/src/components/InventoryFocusPanel.tsx`
- Verification: `npm test` passed; `npm run check` passed; `npm run build` passed.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 13:55 CDT

---

# Project: Homelab Ledger Admin Hidden Notice Component
Goal: Extract the admin-controls-hidden notice from `main.tsx` as a tiny presentational cleanup.

## Progress
- [x] Step 1: Add `AdminHiddenNotice` component -> Status: Done
- [x] Step 2: Replace inline hidden-admin notice in `main.tsx` -> Status: Done
- [x] Step 3: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Component: `packages/web/src/components/AdminHiddenNotice.tsx`
- Verification: `npm test` passed; `npm run check` passed; `npm run build` passed.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 13:56 CDT

---

# Project: Homelab Ledger Inventory List Components
Goal: Take a larger refactor cut by extracting the inline Devices and Services inventory list blobs from `main.tsx`.

## Progress
- [x] Step 1: Create rollback tag `pre-big-ui-refactor-20260604` at safe point -> Status: Done
- [x] Step 2: Extract `InventoryHostList` component -> Status: Done
- [x] Step 3: Extract `InventoryServiceList` component -> Status: Done
- [x] Step 4: Replace inline inventory list JSX with component calls -> Status: Done
- [x] Step 5: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Rollback tag: `pre-big-ui-refactor-20260604`
- Components: `packages/web/src/components/InventoryHostList.tsx`, `packages/web/src/components/InventoryServiceList.tsx`
- Verification: `npm run check` passed; `npm test` passed; `npm run build` passed.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 13:59 CDT

---

# Project: Homelab Ledger Infrastructure Dashboard Component
Goal: Move the read-only Proxmox/PBS infrastructure dashboard panels out of `main.tsx` in one larger refactor.

## Progress
- [x] Step 1: Extract Proxmox core, node/storage, workload, PBS backup, job, and risk panels to `InfrastructureDashboard` -> Status: Done
- [x] Step 2: Wire refresh/recovery/inventory navigation callbacks from `main.tsx` -> Status: Done
- [x] Step 3: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Component: `packages/web/src/components/InfrastructureDashboard.tsx`
- Verification: `npm run check` passed; `npm test` passed; `npm run build` passed.
- Rollback: `git reset --hard pre-big-ui-refactor-20260604` returns to pre-big-refactor safe point.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 14:00 CDT

---

# Project: Homelab Ledger Proxy DNS View Component
Goal: Move the full Proxy/DNS planning view out of `main.tsx` as one feature component.

## Progress
- [x] Step 1: Extract `ProxyDnsView` covering plan controls, summary, apply checklist, routes, and config previews -> Status: Done
- [x] Step 2: Wire copy, DNS verification, proxy filter, service navigation, and edit callbacks through props -> Status: Done
- [x] Step 3: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Component: `packages/web/src/components/ProxyDnsView.tsx`
- Verification: `npm run check` passed; `npm test` passed; `npm run build` passed.
- Rollback: `git reset --hard pre-big-ui-refactor-20260604`
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 14:04 CDT

---

# Project: Homelab Ledger Monitoring View Component
Goal: Move check management and checks list rendering out of `main.tsx`.

## Progress
- [x] Step 1: Extract `MonitoringView` with admin check form, notes, and checks list -> Status: Done
- [x] Step 2: Wire save/edit/toggle/delete/sync callbacks through props -> Status: Done
- [x] Step 3: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Component: `packages/web/src/components/MonitoringView.tsx`
- Verification: `npm run check` passed; `npm test` passed; `npm run build` passed.
- Rollback: `git reset --hard pre-big-ui-refactor-20260604`
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 14:06 CDT

---

# Project: Homelab Ledger Discovery View Component
Goal: Move guarded scan, candidate form, and candidate list out of `main.tsx`.

## Progress
- [x] Step 1: Extract `DiscoveryView` with scan/candidate forms and candidate review list -> Status: Done
- [x] Step 2: Preserve import/ignore/open-device/add-service behavior through callbacks -> Status: Done
- [x] Step 3: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Component: `packages/web/src/components/DiscoveryView.tsx`
- Verification: `npm run check` passed; `npm test` passed; `npm run build` passed.
- Rollback: `git reset --hard pre-big-ui-refactor-20260604`
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 14:08 CDT

---

# Project: Homelab Ledger Import and Recovery View Components
Goal: Move bulk import and recovery point feature views out of `main.tsx`.

## Progress
- [x] Step 1: Extract `BulkImportView` with upload/paste/preview/import UI -> Status: Done
- [x] Step 2: Extract `RecoveryView` with recovery form and recovery point list -> Status: Done
- [x] Step 3: Preserve import, preview, recovery verify/delete callbacks through props -> Status: Done
- [x] Step 4: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Components: `packages/web/src/components/BulkImportView.tsx`, `packages/web/src/components/RecoveryView.tsx`
- Verification: `npm run check` passed; `npm test` passed; `npm run build` passed.
- Rollback: `git reset --hard pre-big-ui-refactor-20260604`
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 14:10 CDT

---

# Project: Homelab Ledger Relationships and Incidents View Components
Goal: Move dependency/blast-radius and incident ticket views out of `main.tsx`.

## Progress
- [x] Step 1: Extract `RelationshipsView` with dependency form, blast radius, and dependency list -> Status: Done
- [x] Step 2: Extract `IncidentsView` with filter tabs and resolve action -> Status: Done
- [x] Step 3: Wire relationship and incident callbacks through props -> Status: Done
- [x] Step 4: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Components: `packages/web/src/components/RelationshipsView.tsx`, `packages/web/src/components/IncidentsView.tsx`
- Verification: `npm run check` passed; `npm test` passed; `npm run build` passed.
- Rollback: `git reset --hard pre-big-ui-refactor-20260604`
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 14:12 CDT

---

# Project: Homelab Ledger Admin Inventory Forms Component
Goal: Move the final large host/service admin form blob out of `main.tsx`.

## Progress
- [x] Step 1: Extract `AdminInventoryForms` for host and service add/edit forms -> Status: Done
- [x] Step 2: Wire form state, save/cancel callbacks, host select data, and proxy domain placeholder through props -> Status: Done
- [x] Step 3: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Component: `packages/web/src/components/AdminInventoryForms.tsx`
- Verification: `npm run check` passed; `npm test` passed; `npm run build` passed.
- Rollback: `git reset --hard pre-big-ui-refactor-20260604`
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 14:14 CDT

---

# Project: Homelab Ledger CI Test Gate
Goal: Make GitHub Actions run the new workspace test suite before check/build.

## Progress
- [x] Step 1: Add `npm test` to `.github/workflows/ci.yml` -> Status: Done
- [x] Step 2: Verify root tests, typecheck, and production build locally -> Status: Done

## State/Context
- CI now runs `npm test`, `npm run check`, and `npm run build`.
- Verification: `npm test` passed; `npm run check` passed; `npm run build` passed.
- Rollback: `git reset --hard pre-big-ui-refactor-20260604` for the broader sprint, or revert this commit for CI-only rollback.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 14:16 CDT

---

# Project: Homelab Ledger Main Import Cleanup
Goal: Remove stale helper imports left behind after moving feature views into components.

## Progress
- [x] Step 1: Trim `main.tsx` helper imports to only derived-data helpers still used there -> Status: Done
- [x] Step 2: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- `main.tsx` now imports only `proxyWarnings`, `recoveryStatus`, `serviceTarget`, and `slugifyHostname` from `ledgerUi`.
- Verification: `npm run check` passed; `npm test` passed; `npm run build` passed.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 14:18 CDT

---

# Project: Homelab Ledger Dashboard Selector Extraction
Goal: Move review queue, stale recovery, unconfigured-service, and risk radar derivation out of `main.tsx` into tested selectors.

## Progress
- [x] Step 1: Add `packages/web/src/lib/dashboardSelectors.ts` -> Status: Done
- [x] Step 2: Move `ReviewTicketGroup` type to selector module and wire `ReviewQueue` to import it -> Status: Done
- [x] Step 3: Replace inline `main.tsx` dashboard/review/risk derivation with selector calls -> Status: Done
- [x] Step 4: Add focused selector tests -> Status: Done
- [x] Step 5: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Files: `packages/web/src/lib/dashboardSelectors.ts`, `packages/web/src/lib/dashboardSelectors.test.ts`, `packages/web/src/main.tsx`, `packages/web/src/components/ReviewQueue.tsx`
- Verification: `npm test` passed; `npm run check` passed; `npm run build` passed.
- Rollback: revert this commit or broader `git reset --hard pre-big-ui-refactor-20260604`.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 14:31 CDT

---

# Project: Homelab Ledger Inventory Selector Extraction
Goal: Move inventory filtering, active-filter detection, and selected relationship derivation out of `main.tsx` into tested selectors.

## Progress
- [x] Step 1: Add `packages/web/src/lib/inventorySelectors.ts` -> Status: Done
- [x] Step 2: Replace inline `main.tsx` inventory filtering/selection with selector calls -> Status: Done
- [x] Step 3: Add focused inventory selector tests -> Status: Done
- [x] Step 4: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Files: `packages/web/src/lib/inventorySelectors.ts`, `packages/web/src/lib/inventorySelectors.test.ts`, `packages/web/src/main.tsx`
- Verification: `npm test` passed; `npm run check` passed; `npm run build` passed.
- Rollback: revert this commit or broader `git reset --hard pre-big-ui-refactor-20260604`.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 14:37 CDT

---

# Project: Homelab Ledger Form Payload Builder Extraction
Goal: Move UI form-to-API payload normalization out of submit handlers into tested helpers.

## Progress
- [x] Step 1: Add `packages/web/src/lib/formPayloads.ts` for host/service/check/recovery/dependency payloads -> Status: Done
- [x] Step 2: Replace inline submit-handler conversions in `main.tsx` -> Status: Done
- [x] Step 3: Add conversion tests for null and numeric normalization -> Status: Done
- [x] Step 4: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Files: `packages/web/src/lib/formPayloads.ts`, `packages/web/src/lib/formPayloads.test.ts`, `packages/web/src/main.tsx`
- Verification: `npm test` passed; `npm run check` passed; `npm run build` passed.
- Rollback: revert this commit or broader `git reset --hard pre-big-ui-refactor-20260604`.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 14:44 CDT

---

# Project: Homelab Ledger Form Mapper Extraction
Goal: Move API-record-to-edit-form mapping out of edit handlers into tested helpers.

## Progress
- [x] Step 1: Add `packages/web/src/lib/formMappers.ts` for host/service/check edit state -> Status: Done
- [x] Step 2: Replace inline edit-handler object construction in `main.tsx` -> Status: Done
- [x] Step 3: Add mapper tests -> Status: Done
- [x] Step 4: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Files: `packages/web/src/lib/formMappers.ts`, `packages/web/src/lib/formMappers.test.ts`, `packages/web/src/main.tsx`
- Verification: `npm test` passed; `npm run check` passed; `npm run build` passed.
- Rollback: revert this commit or broader `git reset --hard pre-big-ui-refactor-20260604`.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 14:50 CDT

---

# Project: Homelab Ledger API App Factory Refactor
Goal: Split API app construction from production listen/startup so tests can use Fastify injection while deployment behavior stays unchanged.

## Progress
- [x] Step 1: Export `createApp()` from `packages/api/src/server.ts` -> Status: Done
- [x] Step 2: Keep production `migrate(); seed(); listen()` behind direct-run startup -> Status: Done
- [x] Step 3: Add `serveStatic: false` and `logger: false` options for tests -> Status: Done
- [x] Step 4: Rewrite API integration smoke test to use in-process `app.inject()` -> Status: Done
- [x] Step 5: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Files: `packages/api/src/server.ts`, `packages/api/src/server.integration.test.ts`
- Production start command/path preserved: `tsx/dist server.ts` and built `dist/server.js` still execute direct-run startup.
- Verification: `npm test` passed; `npm run check` passed; `npm run build` passed; built direct-run smoke passed via `node packages/api/dist/server.js` with `/health` OK.
- Rollback: revert this commit or broader `git reset --hard pre-big-ui-refactor-20260604`.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 14:59 CDT

---

# Project: Homelab Ledger API Host Route Extraction
Goal: Start modularizing API routes by moving host CRUD routes out of `server.ts`.

## Progress
- [x] Step 1: Add `packages/api/src/routes/hosts.ts` with `registerHostRoutes(app)` -> Status: Done
- [x] Step 2: Remove host CRUD inline route block and shared host schema imports from `server.ts` -> Status: Done
- [x] Step 3: Wire `await registerHostRoutes(app)` inside `createApp()` -> Status: Done
- [x] Step 4: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Files: `packages/api/src/routes/hosts.ts`, `packages/api/src/server.ts`
- Verification: `npm run check` passed; `npm test` passed; `npm run build` passed.
- Rollback: revert this commit or broader `git reset --hard pre-big-ui-refactor-20260604`.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 15:04 CDT

---

# Project: Homelab Ledger API Service Route Extraction
Goal: Continue API modularization by moving service CRUD routes out of `server.ts`.

## Progress
- [x] Step 1: Add `packages/api/src/routes/services.ts` with `registerServiceRoutes(app)` -> Status: Done
- [x] Step 2: Remove inline service CRUD route block and shared service schema imports from `server.ts` -> Status: Done
- [x] Step 3: Wire `await registerServiceRoutes(app)` after host routes -> Status: Done
- [x] Step 4: Fix splice overlap caught by typecheck -> Status: Done
- [x] Step 5: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Files: `packages/api/src/routes/services.ts`, `packages/api/src/server.ts`
- Verification: `npm run check` passed after splice fix; `npm test` passed; `npm run build` passed.
- Rollback: revert this commit or broader `git reset --hard pre-big-ui-refactor-20260604`.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 15:10 CDT

---

# Project: Homelab Ledger API Check Route Extraction
Goal: Continue API modularization by moving check CRUD/history/sync/run routes out of `server.ts`.

## Progress
- [x] Step 1: Add `packages/api/src/routes/checks.ts` with `registerCheckRoutes(app)` -> Status: Done
- [x] Step 2: Move check list, service check history, CRUD, toggle/delete, sync, and run routes -> Status: Done
- [x] Step 3: Remove check schema and runner imports from `server.ts` where no longer needed -> Status: Done
- [x] Step 4: Fix splice overlap caught by typecheck -> Status: Done
- [x] Step 5: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Files: `packages/api/src/routes/checks.ts`, `packages/api/src/server.ts`
- Verification: `npm run check` passed after splice fix; `npm test` passed; `npm run build` passed.
- Rollback: revert this commit or broader `git reset --hard pre-big-ui-refactor-20260604`.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 15:15 CDT

---

# Project: Homelab Ledger API Discovery Route Extraction
Goal: Continue API modularization by moving discovery scan/candidate/import routes out of `server.ts`.

## Progress
- [x] Step 1: Add `packages/api/src/routes/discovery.ts` with `registerDiscoveryRoutes(app)` -> Status: Done
- [x] Step 2: Move discovery scan, candidates, ignore, and import-device routes -> Status: Done
- [x] Step 3: Remove discovery scanner/default ports/types from `server.ts` -> Status: Done
- [x] Step 4: Reconstruct static-serving tail after splice issue caught by typecheck -> Status: Done
- [x] Step 5: Verify root tests, typecheck, and production build -> Status: Done

## State/Context
- Files: `packages/api/src/routes/discovery.ts`, `packages/api/src/server.ts`
- Verification: `npm run check` passed after tail reconstruction; `npm test` passed; `npm run build` passed; built direct-run smoke passed via `node packages/api/dist/server.js` with `/health` OK.
- Rollback: revert this commit or broader `git reset --hard pre-big-ui-refactor-20260604`.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 15:23 CDT

---

# Project: Homelab Ledger Lab Profile Workflow
Goal: Add a realistic but private-safe JSON lab profile workflow so Bo can validate the app with useful data and later clone it into a real private lab profile.

## Progress
- [x] Step 1: Add `labProfile` preview/apply engine for hosts, services, checks, dependencies, and recovery points -> Status: Done
- [x] Step 2: Add CLI script and npm commands for `lab-profile preview|apply` -> Status: Done
- [x] Step 3: Add `lab-profiles/validation-homelab.json` with realistic validation data -> Status: Done
- [x] Step 4: Add tests for preview/apply/idempotency and validation failures -> Status: Done
- [x] Step 5: Document local/private profile workflow and ignore `*.private.json` files -> Status: Done
- [x] Step 6: Verify root tests, typecheck, build, and temp DB profile preview/apply -> Status: Done

## State/Context
- Files: `packages/api/src/labProfile.ts`, `packages/api/src/labProfile.test.ts`, `packages/api/src/scripts/importLabProfile.ts`, `lab-profiles/validation-homelab.json`, `docs/lab-profile-workflow.md`, `.gitignore`, package scripts.
- Manual smoke: temp DB `npm run lab-profile -- preview/apply lab-profiles/validation-homelab.json` succeeded; second apply was idempotent for synced checks.
- Verification: `npm test` passed; `npm run check` passed; `npm run build` passed.
- Rollback: revert this commit.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 15:04 CDT

---

# Project: Homelab Ledger System Import DNS Route Extraction
Goal: Continue API modularization by moving system/meta, import/export, and DNS routes out of `server.ts` with integration coverage.

## Progress
- [x] Step 1: Add `routes/system.ts` for health, readiness, Proxmox dashboard, audit log, and summary -> Status: Done
- [x] Step 2: Add `routes/importExport.ts` for CSV template/preview/import and JSON export -> Status: Done
- [x] Step 3: Add `routes/dns.ts` for DNS verification -> Status: Done
- [x] Step 4: Replace inline blocks in `server.ts` with route registrations -> Status: Done
- [x] Step 5: Expand integration smoke coverage for import template, import preview, DNS verify, and export -> Status: Done
- [x] Step 6: Verify API tests, typecheck, and build -> Status: Done

## State/Context
- Files: `packages/api/src/routes/system.ts`, `packages/api/src/routes/importExport.ts`, `packages/api/src/routes/dns.ts`, `packages/api/src/server.ts`, `packages/api/src/server.integration.test.ts`.
- Verification: `npm --workspace @homelab-ledger/api test` passed; `npm run check` passed; `npm run build` passed.
- Rollback: revert this commit.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 15:12 CDT

---

# Project: Homelab Ledger Lab Data Quality Dashboard
Goal: Add a dashboard panel that turns incomplete lab data into a clear punch list for Bo's evening validation/fill-in work.

## Progress
- [x] Step 1: Add `labQuality` selector for inventory/check/recovery/dependency/route completeness -> Status: Done
- [x] Step 2: Add selector tests for strong and sparse lab data -> Status: Done
- [x] Step 3: Add `LabDataQualityPanel` dashboard component -> Status: Done
- [x] Step 4: Wire panel into dashboard with actions to import/discovery/review/recovery -> Status: Done
- [x] Step 5: Verify web tests, typecheck, and build -> Status: Done

## State/Context
- Files: `packages/web/src/lib/labQuality.ts`, `packages/web/src/lib/labQuality.test.ts`, `packages/web/src/components/LabDataQualityPanel.tsx`, `packages/web/src/main.tsx`, `packages/web/src/styles.css`.
- Verification: `npm --workspace @homelab-ledger/web test` passed; `npm run check` passed; `npm run build` passed.
- Rollback: revert this commit.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 15:20 CDT

---

# Project: Homelab Ledger Remaining API Route Extraction
Goal: Finish decomposing the remaining major API domains so `server.ts` is mostly bootstrapping and route registration.

## Progress
- [x] Step 1: Extract risks route module -> Status: Done
- [x] Step 2: Extract recovery route module -> Status: Done
- [x] Step 3: Extract backup source/artifact route module -> Status: Done
- [x] Step 4: Extract relationship/dependency route module -> Status: Done
- [x] Step 5: Extract incident route module -> Status: Done
- [x] Step 6: Expand API integration smoke across service/check/recovery/dependency/backup/incident/risk routes -> Status: Done
- [x] Step 7: Verify API tests, typecheck, and build -> Status: Done

## State/Context
- Files: `packages/api/src/routes/{risks,recovery,backup,relationships,incidents}.ts`, `packages/api/src/server.ts`, `packages/api/src/server.integration.test.ts`.
- `server.ts` is now primarily app setup, hooks, route registration, static serving, and production start/shutdown.
- Verification: `npm --workspace @homelab-ledger/api test` passed; `npm run check` passed; `npm run build` passed. Final sprint QA also passed `npm test`, `npm run check`, `npm run build`, and built direct-run `/health` smoke via `node packages/api/dist/server.js`.
- Rollback: revert this commit.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 15:36 CDT

---

# Project: Homelab Ledger Unified Ops Overview Dashboard
Goal: Add an all-in-one quick-view dashboard that combines live Proxmox/PBS data with ledger-derived pfSense/network, routing, recovery, and incident posture.

## Progress
- [x] Step 1: Add `opsOverview` selector for virtualization/network/routing/recovery overview tiles -> Status: Done
- [x] Step 2: Add tests for healthy and risky ops overview states -> Status: Done
- [x] Step 3: Add `OpsOverviewDashboard` component with urgent list and four quick-view sections -> Status: Done
- [x] Step 4: Wire overview onto main dashboard with actions to infrastructure/proxy/recovery/incidents -> Status: Done
- [x] Step 5: Style responsive ops overview bands and tiles -> Status: Done
- [x] Step 6: Verify tests, typecheck, and build -> Status: Done

## State/Context
- Files: `packages/web/src/lib/opsOverview.ts`, `packages/web/src/lib/opsOverview.test.ts`, `packages/web/src/components/OpsOverviewDashboard.tsx`, `packages/web/src/main.tsx`, `packages/web/src/styles.css`.
- pfSense/network metrics are ledger-derived for now; live pfSense connector can be added later without changing the dashboard shape.
- Verification: `npm test` passed; `npm run check` passed; `npm run build` passed.
- Rollback: revert this commit.
- Blockers: none.
- Last Heartbeat Update: 2026-06-04 15:24 CDT

---

# Project: Homelab Ledger Big Sprint - Phase 3 to Operator-Grade
Goal: Turn Homelab Ledger from a useful MVP dashboard into an operator-grade HomeOps console centered on backup truth, recovery evidence, dependency awareness, and safe next actions.

## Progress
- [ ] Step 1: Deploy/update runtime env for current Proxmox/PBS tier config -> Status: Blocked, Claw VM TCP to Ledger/PVE/PBS still times out until restart/VLAN move
- [ ] Step 2: Record the proven `LXC 100 -> LXC 910` restore test as a real recovery point -> Status: Blocked, needs live Ledger API access or manual DB/API entry after restart
- [x] Step 3: Add/read sync path from Proxmox/PBS dashboard data into backup sources/artifacts -> Status: Done, route now syncs PBS snapshots into backup_artifacts when PVE/PBS env is configured
- [x] Step 4: Add backup job coverage checks: each protected tier VMID should belong to an enabled backup job -> Status: Done, dashboard now returns backupCoverage and uncoveredBackups risk
- [x] Step 5: Add restore-test freshness checks and dashboard risk cards -> Status: Done, Recovery view and Ops Overview now flag missing/stale restore-test proof
- [x] Step 6: Improve Infrastructure UI with tier summary, job schedule summary, and actionable backup warnings -> Status: Done, added PBS artifact sync action plus uncovered backup/job coverage UI
- [x] Step 7: Add dependency starter pack for Proxmox, PBS, Caddy, UGREEN, Unraid, and core apps -> Status: Done, added preview/apply endpoint for inferred starter dependencies
- [x] Step 8: Add tests for backup sync/coverage/risk logic -> Status: Done, added backup policy, restore-proof, ops overview, backup sync/default sync, and starter dependency integration tests
- [ ] Step 9: Run full QA: npm test, npm run check, npm run build, and API smoke where possible -> Status: Running, local gates passed after UI action wiring and backup artifact visibility

## State/Context
- Project path: `/home/claudio/.openclaw/workspace/projects/homelab-ledger`
- Current repo branch: main
- Backup jobs are believed good after Bo created/enabled tiers and reran jobs.
- Current tiers:
  - Tier 0: `103,107,117,129`, daily `02:30`
  - Tier 1: `100,133,124,125,134`, Mon/Wed/Fri `02:00`
  - Tier 2: `120,128,106,130`, Sunday `03:00`
  - Tier 3: `101,108,109,110,111,112,115,116`, monthly cold/unused systems
- Latest local commit before sprint: `a5d4725 Add Tier 3 Proxmox backup awareness`
- Runtime deployment still needs `/etc/homelab-ledger.env` updated with `WORKLOAD_TIER3_VMIDS` and service restart.
- Claw VM may still be VLAN-restricted from direct PVE/PBS/Ledger TCP access until Bo moves/reboots it. If blocked, implement/test locally and give exact deploy commands.
- Safety: Homelab Ledger connector remains read-only for PVE/PBS. No prune, delete, restore, or backup-trigger automation without explicit confirmation.
- Last Heartbeat Update: 2026-06-06 23:11 CDT

## QA
- Partial QA passed for Steps 3-8 plus UI action wiring and backup artifact visibility: `npm test`, `npm run check`, and `npm run build`. Full live sprint QA still pending after VLAN/restart.

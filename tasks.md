# Project: Homelab Ledger Phase 8 — UI Foundation & Polish

Goal: the daily console feels like a product — linkable, live, consistent,
accessible. Plan: `docs/phase-8-plan.md`.

## Progress
- [x] Step 1 (8a): URL routing — hand-rolled codec + history hook, all 15 views, selection/filter/edit deep links -> Status: Done
- [x] Step 2 (8a): Per-endpoint data store — independent loading/error per key, targeted invalidation, 60s visible-tab auto-refresh, stale-beats-blank -> Status: Done
- [x] Step 3 (8b): Toast system + promise-based confirm/prompt dialogs; all window.confirm/prompt sites replaced; new confirms for resolve-incident and end-maintenance-window -> Status: Done
- [x] Step 4 (8a): App split — main.tsx is bootstrap-only; App.tsx shell; forms own their state in AdminInventoryForms, MonitoringView, RecoveryView, DiscoveryView, BulkImportView, ProxyDnsView, RelationshipsView -> Status: Done
- [x] Step 5 (8a): Tooling — vite.config.ts (dev proxy + Fast Refresh + vitest jsdom), dep hygiene, favicon/meta, ErrorBoundary, FeedStatus strip, localStorage prefs, abortable metrics polling -> Status: Done
- [x] Step 6: Component test harness (jsdom + Testing Library); 18 new web tests (router codec, apiStore, toasts, DialogHost, IncidentsView, seed mapper) -> Status: Done
- [ ] Step 7 (8c): Shared list infra — pagination/sort/filter for audit/incidents/checks/artifacts/candidates/containers + API limit/offset params; locale/relative dates; surface tags/warranty/environment; per-check run-now; heartbeat copy button -> Status: Not started
- [ ] Step 8 (8d): Theme (CSS variables + light mode), a11y pass (keyboard cards, labels, aria-live, focus, reduced-motion), chrome slimming (hero/metric cards off non-dashboard views), breakpoint consolidation -> Status: Not started

## QA
- 145 tests pass (66 api / 79 web; 18 new web), typecheck + builds clean.
- Live smoke on the built server: deep links (/inventory/service/2,
  /admin?service=2) serve the SPA shell via the API's fallback, assets load,
  /api/* unknowns still 404 as JSON.
- Not yet verified: a real-browser click-through (do a quick pass on the lab
  box or in dev: filters → URL, refresh restores state, toasts on save/delete,
  confirm dialogs, back/forward).

## State/Context
- Repo: /Users/bobaker/_DEV/homelab-ledger/homelab-ledger
- Branch: main (Phase 8a+8b changes uncommitted)
- Last update: 2026-07-13
- New web modules: lib/router.ts, lib/apiStore.ts, lib/toast.ts, lib/dialogs.ts,
  lib/prefs.ts, lib/clipboard.ts, lib/useMetricsPolling.ts, state/actions.ts,
  components/{ToastHost,DialogHost,ErrorBoundary,FeedStatus}.tsx, App.tsx.
- Behavior notes: admin mode + nav collapse persist in localStorage (not URL);
  service-focus URLs carry only the service id (host panel shows on host URLs);
  BulkImportView/DiscoveryView/RecoveryView are self-contained now.
- Blockers: None.

# Project: Homelab Ledger Phase 8 — UI Foundation & Polish

Goal: the daily console feels like a product — linkable, live, consistent,
accessible. Plan: `docs/phase-8-plan.md`.

## Progress
- [x] Step 1 (8a): URL routing — hand-rolled codec + history hook, all 15 views, selection/filter/edit deep links -> Status: Done
- [x] Step 2 (8a): Per-endpoint data store — independent loading/error per key, targeted invalidation, 60s visible-tab auto-refresh, stale-beats-blank -> Status: Done
- [x] Step 3 (8b): Toast system + promise-based confirm/prompt dialogs; all window.confirm/prompt sites replaced; new confirms for resolve-incident and end-maintenance-window -> Status: Done
- [x] Step 4 (8a): App split — main.tsx bootstrap-only; App.tsx shell; forms own their state in seven views -> Status: Done
- [x] Step 5 (8a): Tooling — vite.config.ts (dev proxy + Fast Refresh + vitest jsdom), dep hygiene, favicon/meta, ErrorBoundary, FeedStatus, localStorage prefs, abortable metrics polling -> Status: Done
- [x] Step 6: Component test harness (jsdom + Testing Library) -> Status: Done
- [x] Step 7 (8c): API limit/offset (incidents/audit/artifacts) + POST /api/checks/:id/run; Load-older (incidents, audit); list filters (checks, containers, audit, incidents, candidates); relative timestamps (When component); tags chips + warranty chip + environment field + graph edge notes + heartbeat copy + per-check Run now -> Status: Done
- [x] Step 8 (8d): CSS variables + light theme + dark/light/system toggle (charts follow via --chart-* tokens); keyboard cards/graph nodes; ReviewQueue nested-interactive fix; aria-current nav + aria-hidden glyphs; reduced motion; compact header outside dashboard; metric cards dashboard-only -> Status: Done

## QA
- 153 tests pass (70 api / 83 web), typecheck + builds clean.
- Live smoke on the built app: incidents/audit pagination params, run-now on
  the demo check (real HTTP probe, correct degraded/INSECURE_HTTP result,
  404 on unknown id), SPA deep links still served.
- Not verified headlessly (do a browser pass): light theme rendering across
  views, keyboard-only walkthrough, an axe scan. Deliberately deferred:
  breakpoint consolidation (visual-risk without a browser), visible-label
  form redesign (aria-labels added instead), programmatic focus-on-navigate
  (scroll reset only — focusing main steals keyboard context).

## State/Context
- Repo: /Users/bobaker/_DEV/homelab-ledger/homelab-ledger
- Branch: main (Phase 8c+8d changes uncommitted; 8a+8b committed as 04ea780)
- Last update: 2026-07-13
- Phase 8 is functionally complete pending the browser pass above.
- Next per docs/phase-8-plan.md: Phase 9 (ledger self-backup/restore, JSON
  import, new check kinds, incident CRUD, notifications v2, observability).
- Blockers: None.

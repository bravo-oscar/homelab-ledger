# Phase 8+ Plan: UI Foundation, Operational Depth, Route & Cert Loop

Status: proposal, 2026-07-12. Based on a full audit of v0.2.0 — all docs, all of
`packages/api/src`, all of `packages/web/src`, CI, and deploy assets. File
references cite the evidence; line numbers are as of commit `457ee49`.

## Where we stand

Phases 0–7 shipped and the core is sound. Specifically worth protecting, not
churning:

- API: checksummed/tested migration framework (`db/migrate.ts`), the check-kind
  plugin registry, dependency-aware incident suppression (recursive CTEs with
  cycle guards), heartbeat design, triple-gated notifications, read-only
  connector discipline, discovery guardrails, retention sweeper.
- Web: the pure + tested `lib/` selector layer (dependency graph, restore
  order, host impact, delete impact), preview-first import and discovery,
  the operator/admin mode split, consistent status-chip language.

The gaps cluster in three places:

1. The web shell — one 710-line component, no routing, no data layer, and the
   long tail of polish (feedback, lists, dates, a11y).
2. Operational depth — the ledger has no backup story for itself, incidents
   aren't a full system of record, and the promised check kinds never shipped.
3. The platform plan's own designated next steps (Caddy/DNS apply, cert
   health) plus docs/release drift that undermines the public-tester goal.

Proposed shape: a small fix-first batch, then three phases, with a docs/release
workstream that can run in parallel with any of them.

---

## Fix-first batch (correctness and trust; small items, ship as one or two PRs)

Bugs or half-built behavior that make the tool lie to its operator. Each is
hours, not days.

- Honor per-check `interval_seconds`. It is stored, editable in the UI, and
  ignored — every enabled check runs on every global tick
  (`packages/api/src/checkRunner.ts:388`). Skip checks whose last run is
  fresher than their interval.
- Stop deleted auto-derived checks from resurrecting. `runChecks()` calls
  `syncUrlChecks()` every tick (`checkRunner.ts:386`), which re-creates any
  check you deleted via `DELETE /api/checks/:id` within one interval. Add a
  tombstone (or only sync on service create/update), and prune derived checks
  when a service URL changes so stale ones stop dragging status down.
- Scope CORS. `origin: true` reflects any origin (`packages/api/src/server.ts:29`);
  with no auth, any website open in a LAN browser can read and mutate the
  ledger cross-origin. Default to same-origin + an env allowlist.
- Real HTTP semantics in the error handler. Everything thrown becomes
  `400 {error}` including SQLite internals (`server.ts:32-36`); PUT/DELETE on
  missing rows return `undefined`/`{ok:true}` instead of 404
  (`routes/hosts.ts:38-66` et al.). Map zod → 400, missing row → 404,
  constraint → 409, unknown → 500 without leaking the raw message.
- Stop exporting heartbeat ping tokens. `/api/export` includes `checks.target`
  (`routes/importExport.ts:39`), which is the only guard on the unauthenticated
  ping endpoint. Redact `hb_` targets in export, and add a token-rotate
  endpoint while in there (today a PUT that omits `target` silently rotates
  the token and breaks deployed cron lines, `routes/checks.ts:10-14`).
- Fix the `.env` story. Docs say `cp .env.example .env && docker compose up`
  (`docs/deployment.md:18`) but `docker-compose.yml` never reads `.env` — add
  `env_file`, set `SEED_DEMO_DATA=false` for compose deploys (fresh installs
  currently monitor `example.com`), and add the missing vars to `.env.example`
  (`ALLOW_INSECURE_TLS`, `CHECK_CONCURRENCY`, `PROXY_BASE_DOMAIN`).
- Orphaned incidents. Deleting a service nulls `incidents.service_id`
  (`db.ts:79`) and those incidents can never auto-resolve; docker restart-loop
  incidents are title-matched and abandoned on container rename
  (`routes/docker.ts:20-26`). Close them on service delete with an annotation.
- Web: `resolveIncident` is the only mutation with no busy/error handling — a
  failed resolve is silent (`packages/web/src/main.tsx:312`). And the
  `/api/export` + CSV-template links hardcode same-origin, ignoring
  `VITE_API_URL` (`AppHeader.tsx:21`, `BulkImportView.tsx:17`).
- SQLite: set `busy_timeout` (backup script + any second reader can trigger
  `SQLITE_BUSY` with zero retry budget today); add
  `pfsense_interface_samples` to the retention sweeper — the pfSense dashboard
  GET writes samples on every poll (`pfsenseClient.ts:234-244`).
- Double-timeout on down HTTPS services: TLS-failed checks are retried with
  `rejectUnauthorized:false` (`checkRunner.ts:142-150`), so a down HTTPS
  service costs two 8s timeouts per tick. Only retry-insecure when the first
  failure was actually a TLS error.

---

## Phase 8: UI Foundation & Polish

Goal: the daily console feels like a product — linkable, live, consistent,
accessible. This is the "polish" phase, but it starts with the two structural
moves that make polish cheap.

### 8a. Structure (do first; everything else lands on top)

- URL routing. `activeView`, selected host/service, filters, and admin mode
  become URL state (`/inventory/service/12?status=down`). Kills the
  refresh-loses-everything problem, enables deep links from notifications,
  and unlocks browser back/forward. All view components are already
  stateless/presentational, so this is mostly `main.tsx` surgery.
- Split the god component. `App` holds 58 `useState` hooks and every handler
  (`main.tsx:52-109`). Move per-view state + handlers into the views (or thin
  route containers), keep shared entities in a small store/context. Export
  `App` so it becomes testable.
- Data layer. Replace the one 14-endpoint `Promise.all` (`main.tsx:121-124`)
  with per-endpoint fetch state so one down connector doesn't blank the app;
  targeted invalidation instead of refetch-everything after every mutation;
  AbortController on the metrics poll (it can currently race timeframe
  switches and apply stale data); light auto-refresh (~30-60s) for
  summary/incidents/checks with a "data as of" stamp. React Query would do
  all of this, or keep it hand-rolled — either is fine, pick one.
- Component test harness: jsdom + @testing-library, CI-wired. Coverage today
  is lib 14/15 files, components 0/28. Start with IncidentsView,
  InventoryHostList, MonitoringView.
- Tooling: add `vite.config.ts` (dev proxy for `/api`, react plugin — it's
  installed but never loaded, so no Fast Refresh today), move build deps to
  devDependencies, add an error boundary so one render bug doesn't
  white-screen the app.

### 8b. Feedback & flows

- One toast/alert system replacing the six ad-hoc message channels (`error`,
  `opsMessage`, `importResult`, `scanResult`, `copyStatus`,
  `notificationTestResult`). Success feedback for every save (today most
  saves just clear the form). Dismissible, auto-clearing, `aria-live`.
- Styled confirm dialog replacing the six `window.confirm`/`prompt()` sites,
  reusing the existing `deleteImpact` blast-radius content — the content is
  good, the container isn't. Add the missing confirmations (resolve ticket,
  delete maintenance window).
- Real form inputs: number/date types, visible labels (placeholder-is-label
  everywhere today), inline validation before POST instead of the global
  error banner, a port-list picker instead of hand-typed JSON in discovery.

### 8c. Lists, dates, and hidden data

- Shared list infrastructure: pagination/sort/filter for audit log,
  incidents, checks, artifacts, candidates, containers. Needs API-side
  `limit/offset/filter` params too — today every list endpoint hardcodes a
  LIMIT (incidents 50, audit 200, artifacts 200) and older rows are
  unreachable from any client. The UI additionally truncates silently in ~10
  places (artifacts 40, failed tasks 10, preview 30...) — truncations should
  say so and offer "show more".
- Dates: render locale + relative time ("3h ago") everywhere instead of raw
  SQLite UTC strings (audit, incidents, candidates, check history...).
- Surface data the app already collects but never shows: tags (chips on
  cards, clickable filter), purchase/warranty (display + expiry warning — the
  60-day reminder only exists in the notification preview), the `environment`
  field (form state exists, no input renders it), dependency edge notes on
  the graph.
- Small high-value controls: per-check "run now" (only a global run exists),
  copy button on the heartbeat curl snippet, container→host/service linking
  in the Containers view (see Phase 9 for the data side).

### 8d. Theme, a11y, chrome

- Move the palette to CSS variables (hex codes are currently duplicated in
  JS: graph, metrics, sparklines) and add a light theme + system preference.
- Accessibility pass: keyboard-operable cards (`article onClick` today),
  labels on inputs, `aria-live` on status regions, focus management on view
  change, `prefers-reduced-motion`, nav glyphs `aria-hidden`.
- Slim the permanent chrome: the hero header + 4 metric cards render on every
  view and push content below the fold; collapse to a compact bar outside
  the dashboard. Consolidate the five ad-hoc breakpoints; fix the ≤980px nav
  strip. Favicon + meta in `index.html`.
- Persist UI prefs (nav collapsed, admin mode, filters, metrics timeframe)
  in localStorage.

### Exit criteria

- Any view/service/filter state is a shareable URL that survives refresh.
- Every mutation shows success or failure feedback without refetching all 14
  endpoints; one down connector no longer blanks the app.
- Audit/incidents/checks can page through full history from the API.
- Keyboard-only walkthrough of the main flows works; core views pass an axe
  scan; light and dark themes both render.
- Component tests exist and run in CI.

---

## Phase 9: Operational Depth

Goal: the ledger practices what it preaches — its own recovery story, checks
that cover the promised surface, incidents as a real system of record.

- Ledger self-backup + restore. The product thesis is "recovery matters as
  much as uptime," and the ledger's own RPO story is currently "the operator
  remembered to cron `backup-db.sh`." Ship: scheduled snapshot (`VACUUM INTO`
  + retention), `POST /api/system/backup` + snapshot download, a documented
  and once-actually-performed restore drill, and a self-heartbeat proving the
  backup job runs.
- Close the export/import loop. `/api/export` emits JSON with
  `schemaVersion: 1` that nothing can consume. Add `POST /api/import/json`
  (full-fidelity restore/migrate path), CSV export to round-trip the sheet
  workflow, and expose the lab-profile import (checks + dependencies +
  recovery points) via API/UI instead of CLI-only.
- New check kinds on the existing registry: `ping` (ICMP or TCP-echo), `dns`
  (the docs' own worked example), `ssh` disk-free and systemd-unit (the
  product plan promised these from day one). Registry seam already exists.
- Incident CRUD: manual create ("power blip took out the rack" belongs in the
  ledger), edit severity/title/notes, reopen, un-acknowledge, and a simple
  timeline (opened → acked by → resolved). Product plan defines incidents as
  check-created *or operator-created*; only the first half shipped.
- Notifications v2: a delivery-history table (failures currently vanish into
  `console.error`), per-severity routing, quiet hours, email (SMTP — the
  client half exists in the smtp check) and Telegram providers, optional
  daily digest (the preview builder already computes it).
- Observability of the ledger itself: `/api/system/info` (version — surfaced
  in the UI footer, DB size, row counts, last run + last error per scheduler:
  docker sync, backup sync, retention are invisible today), compose
  healthcheck stanza, optional Prometheus `/metrics`.
- Data-model hygiene: move `WORKLOAD_TIER0..3_VMIDS` from env into host
  fields (tier membership is inventory, not config); enums for
  criticality/exposure/environment; audit rows record entity id + field-level
  diff (today: route pattern + status code only); index
  `check_results(check_id, checked_at)`.
- Docker ↔ inventory linking: map containers to hosts (FK instead of
  free-text `host_label`) and optionally to services, so restart-loop
  incidents get suppression/maintenance semantics and containers join
  dependencies and blast radius.
- Discovery v2: background scan job (today a /24 scan holds the HTTP request
  2-3 minutes), scheduled re-scan with "device disappeared" detection,
  hostname resolution, create-service-from-candidate, un-ignore/delete.

### Exit criteria

- A ledger restore from a scheduled snapshot has been performed for real and
  documented.
- A missed cron heartbeat, an expiring cert, and a manually opened incident
  all reach a phone, and the delivery attempt is queryable.
- The UI shows the running version and the last run of every scheduler.
- A JSON export from one install becomes a working second install.

---

## Phase 10: Route & Cert Loop (+ reach)

Goal: finish the homeops-platform-plan's designated next phases and pick up
the two cheap parked items.

- Certificate health (platform plan Phase 4): cert inventory view (issuer,
  expiry, TLS mode per service — expiry data already flows through HTTPS
  checks), expiry timeline, ACME/wildcard setup guide. Small delta, high
  daily value; do it before the apply connector.
- Caddy apply connector (platform plan Phase 3): SSH deploy of the generated
  Caddyfile with `caddy validate` before reload and rollback on failure.
  This is the project's first write operation against infrastructure — gate
  it behind explicit opt-in config + a confirm flow, keep the export-only
  path as default. DNS connector behind an abstraction (Windows DNS first
  per the plan, others later).
- Family status page (parked item): unauthenticated-safe read-only route over
  existing summary/status data — deliberately no names/IPs, just "is Plex
  up." Cheap and immediately shareable.
- Single-operator auth option: static API token / basic auth toggle. Roadmap
  said "auth option or reverse-proxy guide" and only the guide shipped; the
  reverse-proxy doc itself concedes every mutating endpoint is open. Not
  multi-user, not SSO — one shared secret, off by default.
- Review Queue v2 if appetite remains: persistent tickets with
  ignore-with-reason and due dates, new lanes (cert expiring, DNS drift,
  discovery unreviewed) per platform plan §8.

### Exit criteria

- A route goes from intent → validated Caddy config → applied → verified in
  DNS without leaving the app, and a failed apply rolls back.
- Cert expiries are visible as an inventory, not just per-check messages.
- The status page renders on a phone with zero setup.

---

## Parallel workstream: docs & release engineering

Independent of the phases; highest credibility-per-hour for public testers.

Docs refresh:

- README: still describes v0.1.0 (says so at line 81) — none of Phase 6-7
  (notifications, heartbeats, Docker view, update tracking, maintenance
  windows, tags, audit viewer, Metrics view) is mentioned, and the shipped
  Proxy/DNS planner never appears. Update status list, check kinds
  (heartbeat missing), version, screenshot (pre-Phase-7 nav).
- Write the missing operator guide for Proxy/DNS route planning — the
  product's differentiator has zero user docs (only CHANGELOG lines).
- `docs/extending-checks.md`: says built-ins are `http`/`tcp`/`smtp`;
  `heartbeat` is missing from the one doc whose job is check kinds.
- Prune the private-ops narrative from `docs/proxmox-pbs-backup-plan.md`
  (rollout diary, "Open questions for Bo") per the repo's own genericization
  rule, and update its stale claims (connector shipped; four-tier thresholds
  exist in `proxmoxBackupPolicy.ts:30-35`).
- Mark ROADMAP phases 0-7 as done (currently all eight read as future);
  document `/ready`, starter-pack endpoint, discovery guardrails,
  restore-test workflow (shipped but still described as future in the PBS
  plan); fix `docs/discovery-plan.md` port list vs
  `shared/src/constants.ts:1`.

Release engineering:

- Publish versioned images to ghcr on tag + GitHub Release automation
  (CI already builds and smoke-tests the image, then discards it).
- CI: add a compose-file test (the `.env` bug lived exactly in the untested
  path), a gitleaks job (public-release-plan's own standing instruction),
  and dependabot/renovate.
- Tests for the untested seams: `importer.ts` (CSV parser), discovery CIDR
  guards, 404 semantics after the error-handler fix.
- Later, per traction: LXC install script (public-release-plan §56), docs
  site (roadmap Phase 5 leftover).

---

## Sequencing and sizing

| Batch | Size | Why this order |
|---|---|---|
| Fix-first | ~2-4 days | Trust: the pane of glass must not lie or leak |
| Phase 8 | ~2-3 weeks | Everything after lands on routed, tested UI |
| Docs/release | ~2-3 days, anytime | Public testers judge README + `docker compose up` first |
| Phase 9 | ~2 weeks | Self-backup + incidents + check kinds |
| Phase 10 | ~2+ weeks | First write-path feature; wants the Phase 8/9 foundation |

Suggested first PR: fix-first batch items 1-5 (interval honoring, check
resurrection, CORS, error semantics, export token redaction) — each is small,
none has UI dependencies, and together they close the most surprising
behaviors the audit found.

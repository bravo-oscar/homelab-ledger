# Changelog

All notable changes to Homelab Ledger are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[SemVer](https://semver.org) (0.x while the schema and API are still settling).

## [Unreleased]

### Added (UI revamp + hardening)

- **Command palette** (`⌘K` / `Ctrl-K`, or the header Search button): keyboard-first
  jump to any view, device, service, or quick action, with live filtering
- **Dashboard cockpit**: the eight stacked panels collapse into a focused
  hierarchy — KPI row, a single prioritized **Action Plan** (which supersedes
  the former Operator Brief, Next Actions, and Risk Radar), posture detail, and
  the data-quality punch list
- Refreshed visual system: a shape/spacing/elevation token scale, a flat
  primary/secondary/ghost button hierarchy with visible focus rings, an SVG
  icon set replacing the Unicode nav glyphs, and an icon-based theme control
- **Mobile navigation drawer**: the side nav becomes an off-canvas drawer with a
  hamburger toggle and dimmed backdrop below 980px (was a cramped scrolling strip)
- **Loading affordances**: a slim top progress bar during any fetch, skeleton
  rows for the inventory lists, and a per-view error boundary so one view's
  render error no longer blanks the whole shell
- Pre-wipe safety snapshot: a destructive `?replace=true` JSON restore now takes
  a self-backup first and returns its name as `safetyBackup`

### Internal / quality

- Web entity types (`Host`, `Service`, `Check`, `RecoveryPoint`) are now derived
  from the shared Zod schemas, so the enums and field shapes have a single source
  of truth and schema drift surfaces as a type error
- ESLint (flat config: typescript-eslint + react-hooks) with a `lint` script and
  a CI lint step; Node `engines` (`>=24`) and `.nvmrc`
- New unit tests for the previously-untested connector parsers
  (`proxmoxClient`, `pfsenseClient`) and the CSV `importer`; fixed a flaky SMTP
  test. Test suite: 127 API + 83 web

### Changed

- Suppressed downstream incidents are **promoted to independent, visible
  incidents** once their root incident clears but the service is still failing
  on its own (previously they could sit silent or auto-resolve unnoticed)
- Explicit 50 MB request body limit (`BODY_LIMIT_BYTES`); large exports/imports
  no longer `413`
- Manual check runs are serialized with the scheduler, preventing a transient
  incident flap; constraint conflicts return a friendly, non-leaky message
- Process-level `unhandledRejection` / `uncaughtException` logging safety net
- README status/feature list and version brought up to date; Node `engines`
  (`>=24`) and `.nvmrc` pinned

### Added (Phase 9b)

- SSH check kinds on the registry: `ssh-disk` (remote `df -P`, degraded at
  85% and down at 95% or unreachable) and `ssh-systemd`
  (`systemctl is-active`), via the system ssh binary with BatchMode,
  connect timeouts, and strictly validated targets — setup guide in
  `docs/extending-checks.md`
- Notification providers: `telegram` (bot token + chat id) and `email` — a
  minimal dependency-free SMTP client (plain/STARTTLS/implicit TLS,
  AUTH LOGIN), plus `NOTIFICATIONS_MIN_SEVERITY` and
  `NOTIFICATIONS_QUIET_HOURS` (critical always sends)
- Containers link to inventory: migration v8 adds
  `docker_containers.host_id`, matched from the DOCKER_HOSTS label against
  host names/hostnames at sync; the Containers view gets an "Open device"
  button
- Backup-tier membership moves into inventory: `hosts.proxmox_vmid` +
  `hosts.backup_tier` (editable on the device form) drive the
  Proxmox freshness tiers, with the `WORKLOAD_TIER*_VMIDS` env vars as
  fallback for unmapped workloads
- Discovery scans run as background jobs (`202` + status polling instead of
  holding the request for minutes), resolve reverse-DNS hostnames for found
  candidates, and can re-scan one CIDR on a schedule
  (`DISCOVERY_RESCAN_CIDR`/`_INTERVAL_MS`/`_PORTS`)
- Dependency-free Prometheus endpoint at `/metrics`: entity counts, one-hot
  service status, DB size, and per-scheduler last-success timestamps
- Audit rows now record the entity id from the route; criticality,
  exposure, proxy mode, TLS mode, and backup tier are validated enums
  instead of free-form strings

### Added (Phase 9: operational depth)

- The ledger backs itself up: `VACUUM INTO` snapshots at boot and daily
  (`LEDGER_BACKUP_DIR`, `LEDGER_BACKUP_INTERVAL_MS`, `LEDGER_BACKUP_KEEP`),
  `POST /api/system/backup`, snapshot listing/download, a "Back up ledger
  now" button on Monitoring → Ledger System, and a documented restore drill
  in `docs/deployment.md`
- `POST /api/import/json` closes the export loop: a `/api/export` snapshot
  restores into a fresh install (or over an existing one with
  `?replace=true`) with IDs and cross-references preserved and integrity
  verified before commit; redacted heartbeat tokens are regenerated. Paired
  "Restore From JSON Export" panel under Bulk Import
- New check kinds on the plugin registry: `ping` (system ping binary,
  argument-safe target validation) and `dns` (A/AAAA resolution with a 5s
  timeout)
- Manual incident lifecycle: `POST /api/incidents` (operator-opened
  incidents notify like automatic ones), `PATCH` for title/severity/notes,
  reopen, and unacknowledge — plus the matching form and buttons on the
  Incidents view
- Notification delivery history: every attempt on a configured provider
  (including dry runs and failures) lands in `notification_log`
  (migration v7), queryable via `GET /api/notifications/history`, shown on
  the Monitoring view, and pruned by retention
  (`NOTIFICATION_LOG_RETENTION_DAYS`, default 90)
- `GET /api/system/info`: app version, database size, row counts, last run
  and last error of every background scheduler, and self-backup status —
  surfaced as the Ledger System panel and a version stamp in the header
- Docker Compose healthcheck stanza

### Fixed

- The scheduler now honors per-check `interval_seconds`: a check runs only
  when its latest result is older than its interval (heartbeats are still
  evaluated every tick — their interval is the ping window). Previously every
  enabled check ran on every global tick. Manual "Run checks" still runs everything
- Deleted auto-derived checks stay deleted: check deletions (and re-targets)
  are tombstoned so the scheduler's URL sync no longer resurrects them within
  one tick; changing a service's URL/route/port now prunes the checks derived
  from the old values instead of leaving them to fail forever
- HTTPS checks retry without TLS verification only when the first failure was
  actually a certificate/TLS error — a down HTTPS service no longer burns two
  8-second timeouts per run
- Editing a heartbeat check without re-supplying the target no longer
  silently rotates its ping token (which broke deployed cron lines)
- Deleting a service now auto-resolves its open incidents with an annotation;
  previously they were orphaned (`service_id` nulled) with no path to ever
  auto-resolve
- Docker restart-loop incidents auto-resolve when the container disappears or
  is renamed; previously the title-matched incident stayed open forever
- `docker compose` now actually passes `.env` into the container — the
  documented `cp .env.example .env` step previously did nothing (compose had
  no `env_file`)
- Web: resolving an incident now shows busy/error feedback instead of failing
  silently; the Export JSON and CSV-template links respect `VITE_API_URL`

### Changed

- API errors carry real HTTP semantics: validation failures → 400 with field
  detail, missing rows on PUT/DELETE/action routes → 404, uniqueness
  conflicts → 409, anything unexpected → sanitized 500. Previously every
  error returned 400 with the raw internal message
- Docker Compose deployments start with an empty ledger
  (`SEED_DEMO_DATA` defaults to `false` there); local dev still seeds demo data
- Web app rebuilt on URL routing: every view, inventory selection, filter,
  and edit flow is now a shareable URL that survives refresh
  (`/inventory/service/12?status=down`, `/admin?service=12`,
  `/monitoring?check=7`), and browser back/forward work
- Data loading is per-endpoint with targeted refetch after each mutation
  instead of refetching all 14 endpoints; a failing connector no longer
  blanks the app (its panel keeps the last data and the failing feed is named
  in a retry strip); core data auto-refreshes every 60s while the tab is
  visible, with a "data as of" stamp in the header
- Destructive flows use an in-app confirm dialog (keeping the blast-radius
  detail) instead of `window.confirm`/`window.prompt`; resolving an incident
  and ending a maintenance window now ask for confirmation too
- Timestamps render as relative times ("3h ago") in the operator's timezone
  with the exact local time on hover, instead of raw SQLite UTC strings
- The hero header collapses to a compact bar outside the dashboard, and the
  four summary metric cards render on the dashboard only, so view content
  starts above the fold
- Review Queue "Edit source" is a real button (it was a clickable element
  nested inside another button — unreachable by keyboard)

### Added

- `POST /api/checks/:id/rotate-token` explicitly rotates a heartbeat ping
  token and re-arms the check (`unknown` until the job pings the new URL)
- Retention sweeper now also prunes `pfsense_interface_samples`
  (`PFSENSE_SAMPLE_RETENTION_DAYS`, default 30; the pfSense dashboard writes a
  sample row on every poll)
- Migration v6: `check_tombstones` table and an index on
  `check_results(check_id, checked_at)`
- SQLite `busy_timeout` (5s) so a concurrent reader (backup script, sqlite3
  shell) waits briefly instead of failing with `SQLITE_BUSY`
- `.env.example` now documents `ALLOW_INSECURE_TLS`, `CHECK_CONCURRENCY`,
  `PROXY_BASE_DOMAIN`, `CORS_ALLOWED_ORIGINS`, and
  `PFSENSE_SAMPLE_RETENTION_DAYS`
- Toast notifications for every action's success or failure, replacing the
  single global error banner and scattered inline status strings
- UI error boundary (a render bug shows a recoverable panel instead of a
  white screen) and persisted UI preferences (nav collapsed, admin mode,
  metrics timeframe/auto-refresh, proxy planner inputs)
- Component test harness (jsdom + Testing Library) with tests for the route
  codec, data store, toasts, dialogs, and the incidents view
- Vite dev proxy for `/api` and React Fast Refresh via `vite.config.ts` (the
  plugin was installed but never loaded); favicon and page metadata
- Metrics polling aborts stale requests when the timeframe changes, closing
  a race where an old response could overwrite a newer one
- `limit`/`offset` pagination on `/api/incidents`, `/api/audit-log`, and
  `/api/backup-artifacts` (defaults unchanged, caps enforced), with
  "Load older" buttons in the incidents and audit views — history beyond the
  first page is finally reachable
- `POST /api/checks/:id/run` and a per-check "Run now" button: one manual
  probe that updates service status and incidents exactly like a scheduled
  pass
- List filters: checks (text/status/kind/enabled-only), containers
  (text/state/updates-only), audit log text filter, incident text search,
  discovery candidate status tabs
- Inventory surfaces data it always stored: tags as clickable chips (chip →
  filtered search), a warranty chip on devices expiring within 60 days or
  already expired, an editable environment field, dependency notes as graph
  edge tooltips, and a copy button for the heartbeat `curl` snippet
- Light theme with a persisted dark/light/system toggle; the entire palette
  (charts included) moved to CSS variables
- Accessibility: keyboard-operable inventory cards and graph nodes,
  `prefers-reduced-motion` support, `aria-current` navigation, labels on
  filter controls, and scroll-to-top on view changes

### Security

- CORS no longer reflects arbitrary origins. Same-origin and localhost (dev)
  work as before; anything else must be listed in `CORS_ALLOWED_ORIGINS`.
  Previously any website open in a LAN browser could call the unauthenticated
  API cross-origin
- `/api/export` redacts heartbeat ping tokens — they are bearer credentials
  for the unauthenticated ping endpoint and no longer travel with shared
  export files

## [0.2.0] - 2026-06-11

### Changed

- Genericized remaining public docs/examples/defaults that referenced a specific
  lab domain, NAS brand, datastore name, or private project names.

### Added

- Real notification delivery on incident open/resolve: generic webhook, ntfy,
  Gotify, and Discord providers (plain HTTP, no new dependencies), triple-gated
  behind `NOTIFICATIONS_ENABLED`, a URL, and `NOTIFICATIONS_DRY_RUN=false`
- `POST /api/notifications/test` and a "Send test notification" button on the
  Monitoring view
- Dependency-aware incident suppression: downstream incidents link to the
  upstream root-cause incident (`root_incident_id`) and stay out of
  notifications; root alerts include the dependent-service count
- TLS cert-expiry warnings: HTTPS checks degrade within
  `CERT_EXPIRY_WARN_DAYS` (default 14) with `CERT_EXPIRING_IN_<n>D` in the
  check message
- Daily retention sweeper for `check_results` (default 90 days) and
  `audit_log` (default 365 days)
- Heartbeat (dead-man's-switch) checks: generated ping URLs, expected-window
  evaluation, `unknown` until first ping, critical incident when overdue —
  one `curl` line proves a backup/cron job ran
- Read-only Docker connector (`DOCKER_HOSTS`): containers as a first-class
  view with states and restart counts; restart-looping containers open
  auto-resolving incidents
- Container image update tracking: daily registry digest comparison
  (Docker Hub, ghcr.io, generic v2) with "update available" badges —
  show, never apply
- Maintenance windows (per-service or global) that silence notifications
  during planned work, plus incident acknowledgment
- Check uptime % (last 50 runs) and latency sparklines on the Monitoring view
- Tags on devices and services, searchable from the inventory filter
- Optional purchase-date/warranty fields on devices with a 60-day expiry
  reminder in the notification preview
- Audit log viewer (admin)

## [0.1.0] - 2026-06-09

First versioned release. Covers roadmap phases 0–4 plus public-packaging groundwork.

### Added

- Host/service inventory with criticality, runbooks, rollback plans, and parent/child devices
- HTTP/HTTPS, TCP, and SMTP health checks with TLS validation and cert-expiry reporting, on a configurable scheduler
- Pluggable check-kind registry (`registerCheckKind`) — see `docs/extending-checks.md`
- Automatic incident open/resolve lifecycle from check results
- Backup policies, recovery points with freshness windows, restore-order planning, and risk radar
- Read-only Proxmox VE / Proxmox Backup Server connector: workloads, storage, backup jobs, snapshot artifacts, backup freshness by tier
- Scheduled PBS backup-artifact sync (`BACKUP_SYNC_INTERVAL_MS`)
- Read-only pfSense connector (pfREST) for system, gateway, and interface metrics
- Live Proxmox node metrics view (CPU/memory/network/load RRD series)
- Dependency map: service-to-service dependencies, blast radius, host impact, SVG graph, starter-pack suggestions
- Delete confirmations that spell out dependency and link impact
- CSV inventory import with preview-first flow, CSV template, JSON export
- Example homelab dataset (`examples/example-homelab.csv`)
- Network discovery scan with candidate review/import
- Proxy/DNS route planning with Caddyfile and DNS plan generation plus live DNS verification
- Dashboard command plan, operator brief, risk radar, and data-quality panels
- Docker multi-stage image, Docker Compose quickstart, systemd/LXC deployment docs
- Reverse-proxy auth guide (`docs/reverse-proxy-auth.md`)
- Audit log of mutating API requests with `Remote-User` attribution
- Issue templates, CONTRIBUTING.md, CODE_OF_CONDUCT.md, security disclosure policy
- CI: tests, typecheck, build, and Docker image build + container smoke test

### Fixed

- Docker build was missing the `@homelab-ledger/shared` workspace (package.json
  and built dist), which broke image builds since the shared package was introduced
- `npm test` failed on fresh checkouts (and in CI) because the shared workspace
  was never built before tests resolved `@homelab-ledger/shared`; a `pretest`
  hook now builds it first

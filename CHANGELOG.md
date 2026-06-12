# Changelog

All notable changes to Homelab Ledger are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[SemVer](https://semver.org) (0.x while the schema and API are still settling).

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

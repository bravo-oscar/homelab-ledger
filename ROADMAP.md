# Homelab Ledger Roadmap

## Phase 0: Shape the Tool

Goal: make the project real and easy to resume.

- Define product principles
- Define core entities
- Scaffold API/web/database
- Seed with Bo's real-ish homelab examples
- Run locally in the OpenClaw workspace

## Phase 1: Inventory MVP

Goal: manually model the homelab.

Features:

- Host CRUD
- Service CRUD
- Tags and criticality
- Service URL, host, port, type, notes
- Runbook markdown per service
- Basic dashboard counts

Exit criteria:

- Add automation VM, public VPS, Proxmox, Unraid, NAS, event app, review app, OpenClaw Gateway
- Dashboard shows hosts/services by status and criticality

## Phase 2: Health Checks

Goal: make it useful daily.

Features:

- HTTP/HTTPS checks
- TCP port checks
- TLS expiry checks
- Scheduled check runner
- Check result history
- Incident open/resolve lifecycle

Exit criteria:

- At least 5 services checked automatically
- Failures create visible incidents

## Phase 3: Backup Awareness

Goal: stop guessing about recoverability.

Features:

- Backup policy per service/host
- Last backup freshness check
- Restore instructions
- Last restore-test date
- Risk flags for stale/untested backups
- Proxmox/PBS backup plan documented in `docs/proxmox-pbs-backup-plan.md`
- Read-only Proxmox/PBS connector design for importing backup jobs, recent artifacts, and restore-test evidence

Exit criteria:

- Critical services have backup policy + runbook
- Dashboard has backup risk section
- At least one real restore test is recorded as a recovery point
- PVE/PBS connector can sync backup visibility without destructive permissions

## Phase 4: Dependency Map

Goal: answer “what breaks if this dies?”

Features:

- Service-to-service dependencies
- Host-to-service impact view
- Dependency graph UI
- Incident blast-radius hints

Exit criteria:

- NAS/Unraid/Proxmox/Caddy dependencies are visible

## Phase 5: Public/Test Packaging

Goal: keep the private repo capable of becoming public later for tester feedback, issues, bugs, and feature requests.

Features:

- Docker image and Docker Compose quickstart
- Generic demo data only
- config examples
- auth option or reverse-proxy auth guide
- import/export
- plugin/check interface
- issue templates
- contributor docs
- docs site

Exit criteria:

- Fresh install under 10 minutes
- Example homelab can be imported from YAML/JSON
- Repo passes a privacy/security review before visibility changes

See `docs/public-release-plan.md`.

## Phase 6: Close the Alerting Loop

Goal: incidents reach the operator, and one failure means one alert.

Features:

- Real notification delivery: generic webhook, ntfy, Gotify, Discord (no new deps)
- Notify only on incident open/resolve, honoring `NOTIFICATIONS_DRY_RUN`
- Dependency-aware suppression: downstream incidents link to the root-cause
  incident and stay quiet; the root alert carries the blast count
- TLS cert-expiry warnings (degrade checks inside the warning window)
- Retention pruning for check results and audit log

Exit criteria:

- A down service produces exactly one notification on a real provider
- Killing an upstream service yields one root alert, not N
- check_results stops growing unbounded

## Phase 7: Self-Reporting Operations

Goal: jobs and workloads report themselves; the ledger sees everything that runs.

Features:

- Heartbeat (dead-man's-switch) checks: per-check ping URL, grace period,
  silence opens an incident; backup jobs update their own freshness
- Read-only Docker connector: containers as inventory, restart-loop incidents
- "Update available" tracking for container images (show, never apply)
- Maintenance windows and incident acknowledgment
- Check latency/uptime sparklines, tags + filters, audit log viewer,
  optional warranty/purchase fields with expiry reminders

Exit criteria:

- A cron/backup job can prove liveness with one curl line
- Docker containers appear in inventory without manual entry
- Planned downtime produces zero alerts

Parked for later: family-facing status page, YAML config-as-code round-trip,
IPAM-lite (subnets/VLANs fed by discovery). Deliberately out of scope:
multi-user/SSO, on-call rotations, Postgres, auto-applying updates, any write
operation against infrastructure.

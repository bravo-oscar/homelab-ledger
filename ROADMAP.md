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

- Add Claw VM, Spacity VPS, Proxmox, Unraid, UGREEN, TimeSplit, Review Monitor, OpenClaw Gateway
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

- UGREEN/Unraid/Proxmox/Caddy dependencies are visible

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

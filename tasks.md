# Project: Homelab Ledger Phase 6 — Sprint 1: Close the Alerting Loop

Goal: incidents reach the operator, and one failure means one alert.

## Progress
- [x] Step 1: Phase 6/7 plan recorded in ROADMAP.md -> Status: Done
- [x] Step 2: Notification delivery (webhook/ntfy/Gotify/Discord) -> Status: Done
- [x] Step 3: Dependency-aware incident suppression -> Status: Done
- [x] Step 4: TLS cert-expiry warnings -> Status: Done
- [x] Step 5: Retention pruning (check_results, audit_log) -> Status: Done
- [x] Step 6: QA + live end-to-end verification -> Status: Done

## Delivered
- `deliverNotification`/`dispatchNotification` in `lib/notifications.ts`: four
  providers via plain HTTP, triple-gated (enabled + URL + dry-run off), never
  throws into the check runner. `POST /api/notifications/test` + UI button.
- Migration v4 adds `incidents.root_incident_id`. New incidents whose service
  sits downstream of an open upstream incident link to it and skip
  notification; root alerts and resolves are the only ones delivered, and
  carry the dependent-service count. IncidentsView shows a suppressed badge.
- HTTPS checks degrade within `CERT_EXPIRY_WARN_DAYS` (default 14) with
  `CERT_EXPIRING_IN_<n>D` in the message.
- Daily retention sweeper (`lib/retention.ts`): check_results 90d,
  audit_log 365d by default, 0 disables.

## QA
- 101 tests pass (40 api / 61 web; 14 new), `npm run check` and build clean.
- Live verification on a scratch DB with a local webhook receiver:
  test endpoint delivered; failing Proxmox+Wiki (Wiki depends on Proxmox)
  produced 2 incidents but exactly 1 critical alert with blast count;
  healing both produced exactly 1 recovery notification. Wiki stayed
  silent in both directions.

## Next (per Bo): one big sprint for phases 2–5 of the plan
- Heartbeat (dead-man's-switch) checks wired into backup freshness
- Read-only Docker connector (containers as inventory + restart-loop incidents)
- Container image update-available tracking (show, never apply)
- Maintenance windows + incident acknowledgment, latency/uptime sparklines,
  tags + filters, audit log viewer, warranty fields

## State/Context
- Repo: /Users/bobaker/_DEV/homelab-ledger/homelab-ledger
- Branch: main
- Last update: 2026-06-11
- Blockers: None.

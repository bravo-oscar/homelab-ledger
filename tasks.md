# Project: Homelab Ledger Phase 9 — Operational Depth

Goal: the ledger practices what it preaches — its own recovery story, richer
checks, incidents as a system of record. Plan: `docs/phase-8-plan.md` (Phase 9
section). Phase 8 shipped in 04ea780 + 6eed852.

## Progress (9a — this sprint)
- [x] Step 1: Ledger self-backup — VACUUM INTO snapshots (boot + daily), prune to keep-count, POST /api/system/backup, list/download routes, Monitoring UI, restore drill in docs/deployment.md -> Status: Done
- [x] Step 2: JSON import — POST /api/import/json (empty-or-replace, id-preserving, FK-checked before commit, heartbeat tokens regenerated), Restore panel under Bulk Import -> Status: Done
- [x] Step 3: ping + dns check kinds on the registry (arg-safe ping target validation; resolver timeout); kind selects + extending-checks doc updated -> Status: Done
- [x] Step 4: Incident CRUD — manual create (notifies), PATCH, reopen, unacknowledge + IncidentsView form/buttons -> Status: Done
- [x] Step 5: Notification delivery history — migration v7 notification_log, recorded in deliverNotification (configured installs only), GET /api/notifications/history, retention sweep, Monitoring panel -> Status: Done
- [x] Step 6: /api/system/info (version, DB size, counts, scheduler last-runs via new schedulerStatus registry) + Ledger System panel + header version + compose healthcheck -> Status: Done

## Remaining for 9b
- [ ] SSH check kinds (disk free, systemd unit) — needs key-setup docs and hang-safety; deferred deliberately
- [ ] Notifications v2: email (SMTP) + Telegram providers, per-severity routing, quiet hours, optional daily digest
- [ ] Data-model hygiene: WORKLOAD_TIER*_VMIDS → host fields, criticality/exposure enums, audit entity ids + field diffs
- [ ] Docker ↔ inventory linking (host FK instead of free-text label)
- [ ] Discovery v2: background scan job, scheduled re-scan + disappeared detection, hostname resolution, create-service-from-candidate
- [ ] Optional Prometheus /metrics

## QA
- 162 tests pass (79 api / 83 web; 9 new), typecheck + builds clean.
- Live smoke on the built app: boot-time self-backup created (system info
  shows it + scheduler statuses), manual snapshot + full-size download,
  manual incident create→resolve→reopen, a real ping check
  ("Ping reply from 127.0.0.1 in 0.05ms"), export → replace-restore
  roundtrip preserving inventory.
- Exit criteria still owed: a restore drill on the lab box (doc is written;
  do it once for real), and "reaches a phone" needs NOTIFICATIONS_DRY_RUN
  off against a real provider.

## State/Context
- Repo: /Users/bobaker/_DEV/homelab-ledger/homelab-ledger
- Branch: main (Phase 9a uncommitted)
- Last update: 2026-07-13
- Blockers: None.

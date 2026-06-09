# Project: Homelab Ledger Roadmap Sprint
Goal: Work down Bo's 7-item roadmap today, starting with pfSense metric history/deltas, then Proxmox/PBS, recovery, Proxy/DNS/Caddy, inventory language, discovery UX, and notifications.

## Progress
- [x] Step 1: Inspect current metrics/db/UI architecture -> Status: Done (read db.ts, metrics routes, server, MetricsView, types)
- [x] Step 2: Implement pfSense metric delta/history visibility -> Status: Done (added pfsense_interface_samples migration, interface sample recording, error delta UI, targeted test/typecheck passed)
- [x] Step 3: Improve Proxmox/PBS backup visibility -> Status: Done (Backup Posture summary added)
- [x] Step 4: Improve recovery workflow UX -> Status: Done (Recovery Checklist added)
- [x] Step 5: Advance Proxy/DNS/Caddy planner -> Status: Done (Plan Summary upgraded with readiness/DNS drift cards)
- [x] Step 6: Clean inventory terminology where safe -> Status: Done (focused inventory user-facing host wording moved to device)
- [x] Step 7: Improve discovery scanner UX -> Status: Done (candidate buckets and port intent labels added)
- [x] Step 8: Add first notification hook scaffolding -> Status: Done (dry-run /api/notifications/preview endpoint and env docs)
- [ ] Step 9: QA, test/build, commit, push -> Status: Running

## State/Context
- Repo: /home/claudio/.openclaw/workspace/projects/homelab-ledger
- Branch: main
- Constraint: Push allowed by Bo for this sprint.
- Last Heartbeat Update: 2026-06-09 11:25 CDT
- Blockers: None. Fixing/validating build.

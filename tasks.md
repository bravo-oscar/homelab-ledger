# Project: Homelab Ledger recovery points
Goal: Add manual recovery point records for snapshots/config exports/backups so rollback readiness can be tracked before automation.

## Progress
- [ ] Step 1: Add recovery point schema/API -> Status: Done
- [ ] Step 2: Add Recovery UI -> Status: Done
- [ ] Step 3: Verify, commit, push, watch CI -> Status: Done

## State/Context
- Project path: /home/claudio/.openclaw/workspace/projects/homelab-ledger
- Safety: Recovery points are records only. No snapshot/restore automation yet.
- Blockers: None
- QA: npm run check passed, npm run build passed, local API verified recovery point add/list/delete, GitHub Actions CI passed for commit 8f176f4.
- Last Heartbeat Update: 2026-05-29 23:20 CDT

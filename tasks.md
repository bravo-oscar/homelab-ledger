# Project: Homelab Ledger recovery freshness
Goal: Make recovery points actionable by tracking when they were verified and surfacing stale backup/snapshot/config records as risks.

## Progress
- [ ] Step 1: Inspect recovery schema/UI -> Status: Done
- [ ] Step 2: Add recovery freshness fields/API -> Status: Done
- [ ] Step 3: Show stale recovery points in UI/Risk Radar -> Status: Done
- [ ] Step 4: Verify, commit, push, watch CI -> Status: Done

## State/Context
- Project path: /home/claudio/.openclaw/workspace/projects/homelab-ledger
- Safety: Read/write app-local metadata only. No actual restore/snapshot automation.
- Blockers: None
- QA: npm run check passed, npm run build passed, local API verified stale recovery detection, /api/risks recovery warning, mark verified endpoint, GitHub Actions CI passed for commit 85d0b95.
- Last Heartbeat Update: 2026-05-30 02:18 CDT

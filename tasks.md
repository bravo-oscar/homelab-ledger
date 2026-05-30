# Project: Homelab Ledger dependency blast radius
Goal: Make service dependencies more actionable by showing what would be affected when a service is down/degraded.

## Progress
- [ ] Step 1: Add blast-radius API summary -> Status: Done
- [ ] Step 2: Show affected/dependent services in UI -> Status: Done
- [ ] Step 3: Verify, commit, push, watch CI -> Status: Done

## State/Context
- Project path: /home/claudio/.openclaw/workspace/projects/homelab-ledger
- Safety: Read-only relationship summary, no automation or changes to inventory.
- Blockers: None
- QA: npm run check passed, npm run build passed, local API verified /api/dependencies/blast-radius, GitHub Actions CI passed for commit 07720fd.
- Last Heartbeat Update: 2026-05-30 00:46 CDT

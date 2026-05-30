# Project: Homelab Ledger service relationships
Goal: Add visible service dependency management so apps can declare what they depend on, separate from device parent relationships.

## Progress
- [ ] Step 1: Add dependency API -> Status: Done
- [ ] Step 2: Add Relationships UI -> Status: Done
- [ ] Step 3: Verify, commit, push, watch CI -> Status: Done

## State/Context
- Project path: /home/claudio/.openclaw/workspace/projects/homelab-ledger
- Relationship model: parent device = runs on, service dependency = needs this service to work.
- Blockers: None
- QA: npm run check passed, npm run build passed, local API verified dependency add/list/delete, GitHub Actions CI passed for commit b901f34.
- Last Heartbeat Update: 2026-05-29 23:16 CDT

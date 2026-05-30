# Project: Homelab Ledger CSV bulk import
Goal: Add a template-driven CSV import for devices and services so initial setup can happen in a spreadsheet and bulk load safely.

## Progress
- [ ] Step 1: Add import template/docs/API -> Status: Done
- [ ] Step 2: Add CSV parser/upsert behavior -> Status: Done
- [ ] Step 3: Add Import UI and clean duplicate section -> Status: Done
- [ ] Step 4: Verify, commit, push, watch CI -> Status: Done

## State/Context
- Project path: /home/claudio/.openclaw/workspace/projects/homelab-ledger
- Safety: Upsert by name. Devices imported first, services second, services link by service_device_name/device_name.
- Blockers: None
- QA: npm run check passed, npm run build passed, local API verified template download/import/idempotent re-import, GitHub Actions CI passed for commit 092285f.
- Last Heartbeat Update: 2026-05-29 23:30 CDT

# Project: Homelab Ledger Roadmap Deep Sprint
Goal: Continue the operator roadmap with deeper visibility beyond the first-pass sprint: pfSense history visualization, backup gap drilldowns, notification preview UI, and safe QA/push.

## Progress
- [x] Step 1: Inspect current code after first sprint -> Status: Done
- [x] Step 2: Add pfSense history visualization/API support -> Status: Done
- [x] Step 3: Add backup gap/action drilldowns -> Status: Done
- [x] Step 4: Add notification preview UI -> Status: Done
- [x] Step 5: QA, commit, push -> Status: Done

## Delivered
- pfSense interfaces now include a 24-sample history payload and show sparklines for error counter, inbound bytes, and outbound bytes.
- Proxmox/PBS Critical Risks cards now include next manual actions for unscheduled, missing, stale, stopped, and failed backup task issues.
- Failed backup tasks are expandable with node/user/VMID/time/UPID details.
- Monitoring tab now includes a dry-run Notification Preview panel backed by `/api/notifications/preview`.

## QA
- `npm test` passed.
- `npm run check` passed.
- `npm run build` passed.

## State/Context
- Repo: /home/claudio/.openclaw/workspace/projects/homelab-ledger
- Branch: main
- Safe-mode constraints honored: preview-first, no infra mutation, no notification sends.
- Last Heartbeat Update: 2026-06-09 11:53 CDT
- Blockers: None.

# Project: Homelab Ledger Roadmap Sprint
Goal: Work down Bo's 7-item roadmap today, starting with pfSense metric history/deltas, then Proxmox/PBS, recovery, Proxy/DNS/Caddy, inventory language, discovery UX, and notifications.

## Progress
- [x] Step 1: Inspect current metrics/db/UI architecture -> Done
- [x] Step 2: Implement pfSense metric delta/history visibility -> Done
- [x] Step 3: Improve Proxmox/PBS backup visibility -> Done
- [x] Step 4: Improve recovery workflow UX -> Done
- [x] Step 5: Advance Proxy/DNS/Caddy planner -> Done
- [x] Step 6: Clean inventory terminology where safe -> Done
- [x] Step 7: Improve discovery scanner UX -> Done
- [x] Step 8: Add first notification hook scaffolding -> Done
- [x] Step 9: QA, test/build, commit, push -> Done

## Delivered
- pfSense interface sample history and error deltas since prior refresh.
- Backup Posture summary for protected, unscheduled, missing, stale, failed, and backup age range.
- Recovery Checklist with critical/high service coverage gaps.
- Proxy/DNS/Caddy readiness summary with DNS drift/missing visibility.
- Safe user-facing terminology cleanup toward “device.”
- Discovery candidate review buckets and port-intent labels.
- Dry-run notification preview endpoint at `/api/notifications/preview`.

## QA
- `npm test` passed.
- `npm run check` passed.
- `npm run build` passed.

## Commit
- `8001c02 Advance Homelab Ledger operator roadmap` pushed to `origin/main`.

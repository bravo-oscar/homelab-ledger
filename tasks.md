# Project: Homelab Ledger backup awareness and PBS integration

Goal: Turn the proven PBS restore test into durable backup posture tracking, then build read-only Proxmox/PBS automation.

## Progress
- [x] Step 1: Capture current PBS restore milestone in a durable backup plan doc
- [x] Step 2: Update roadmap/platform notes to point Phase 3 at Proxmox/PBS backup awareness
- [ ] Step 3: Add real recovery point for `LXC 100 -> LXC 910` in Bo's running Ledger instance
- [x] Step 4: Add connector schema/API scaffold for read-only backup sources/artifacts
- [x] Step 5: Build PVE read-only API collector for backup jobs, VM/LXC inventory, node health, storage usage, and recent task outcomes
- [x] Step 6: Build Proxmox core dashboard in Ledger: node metrics, VM/LXC status, storage pressure, backup posture
- [x] Step 7: Build PBS read-only snapshot collector for datastore snapshots and backup freshness
- [x] Step 8: Surface backup freshness in Infrastructure risks and workload cards
- [ ] Step 9: Verify locally, deploy, and record first automated backup sync

## State/Context
- Project path: `/home/claudio/.openclaw/workspace/projects/homelab-ledger`
- Current proof: PBS backup/restore pipeline succeeded for LXC 100 restored to LXC 910.
- New doc: `docs/proxmox-pbs-backup-plan.md`
- Safety: first connector must be read-only. No delete, prune, overwrite, or automated production restore.
- Recommended order: PVE connector first, then PBS connector.
- Live validation: Ledger host can reach PVE/PBS. PVE 401 was caused by expired `claw@pam` user, fixed with `pveum user modify claw@pam -expire 0`. Dashboard now works from Ledger host. Claw VM remains VLAN-restricted from direct TCP access, expected.

## QA
- `npm run check` passed after PBS snapshot connector/UI work.
- `npm run build` passed after PBS snapshot connector/UI work.
- Temp API smoke test passed for `/api/proxmox/dashboard` using a throwaway SQLite DB with connector env unset.

# Proxmox + PBS Backup Plan

Goal: make restore confidence visible in Homelab Ledger instead of relying on memory, scattered PBS screens, or vibes.

Current proof point:

- Proxmox Backup Server is installed on NAS and reachable from Proxmox.
- Test backup completed for LXC `100` (`heimdall-dashboard`).
- Restore validation completed by restoring that backup to LXC `910`, booting it, and confirming the dashboard was reachable.
- Result: PBS backup/restore pipeline is proven for at least one LXC.

Current rollout state, late 2026-06-03:

- PBS was restored from OVA and returned to static IP `192.168.1.4`.
- The accidental root-disk-backed datastore was removed after filling the PBS root disk.
- A larger datastore disk is mounted at `/mnt/pbs-datastore`; PBS datastore `HOMELAB_PBS` was recreated there.
- Proxmox VE storage ID `PBS` targets PBS datastore `HOMELAB_PBS` with token `proxmox@pbs!PBS-api`.
- Tier 0 backups for `103,107,117,129` completed cleanly after the datastore repair.
- Tier 1 backups for `100,124,125,133` landed; `134` was rerun after a signal interruption and needs confirmation before marking Tier 1 complete.

## Operating policy

### Tier 0, core control plane

Examples: Proxmox nodes, PBS, Caddy/reverse proxy, DNS/DC, firewall/router configs, OpenClaw.

Policy:

- Backup cadence: daily where supported, plus pre-change snapshot/config export.
- Retention target: at least 7 daily, 4 weekly, 3 monthly recovery points.
- Restore test cadence: monthly for one representative workload, quarterly for critical workloads.
- Required notes in Ledger:
  - backup policy
  - backup method
  - rollback plan
  - runbook
  - last verified recovery point

### Tier 1, critical services

Examples: public website, review app, event app, Home Assistant, important LXCs/VMs.

Policy:

- Backup cadence: daily.
- Retention target: 7 daily, 4 weekly, 1 to 3 monthly depending on storage impact.
- Restore test cadence: quarterly, or after major infrastructure changes.
- Ledger risk if restore test is older than 90 days.

### Tier 2, normal services

Examples: dashboards, convenience tools, game servers, disposable lab VMs.

Policy:

- Backup cadence: daily or weekly depending on rebuild cost.
- Restore test cadence: manual or annual.
- Ledger risk if no backup policy/runbook exists.

## Proxmox backup design

Use Proxmox VE backup jobs for VM/LXC coverage, targeting PBS storage.

Minimum checks:

- Every important VM/LXC is included in at least one PVE backup job.
- Backup jobs target PBS, not only local storage.
- Failed backup jobs create alerts or Ledger risk items.
- Restores are tested into a non-conflicting VMID/CTID, like the `100 -> 910` test.

Recommended restore-test pattern:

1. Pick a recent backup for a representative workload.
2. Restore to unused ID, never overwrite production during tests.
3. Boot isolated or on a safe network if the workload could conflict.
4. Verify one service-specific health check.
5. Record a Homelab Ledger recovery point with:
   - source VMID/CTID
   - restore-test VMID/CTID
   - PBS datastore/snapshot reference
   - verification date
   - result notes
6. Remove or stop the test restore after evidence is captured.

## Homelab Ledger integration plan

Ledger already has service backup fields and `recovery_points`. The next step is a read-only connector that imports observable backup state from PVE/PBS.

Because Proxmox is the core of Bo's infrastructure, the same connector should eventually power a Proxmox infrastructure dashboard, not just backup status.

Dashboard goals:

- Cluster/node health: online status, uptime, quorum/cluster status when applicable.
- Resource pressure: CPU, memory, disk usage, storage usage, and suspicious trends.
- VM/LXC inventory: running/stopped state, node placement, VMID/CTID, tags/notes when available.
- Backup posture: last backup, job coverage, failed `vzdump` tasks, PBS artifact freshness, restore-test age.
- Risk flags: no recent backup, no restore test, host disk pressure, stopped critical workload, storage nearly full.
- Links back to Ledger hosts/services so infrastructure state and service ownership stay connected.

### Phase A, manual ledger records, now

Use the Recovery view to record proven backups and restore tests.

For the completed test:

- Label: `PBS restore test, LXC 100 to LXC 910`
- Kind: `pbs-restore-test`
- Status: `available`
- Artifact/ref: `source=lxc/100 restore=lxc/910 datastore=HOMELAB PBS`
- Verified at: `2026-06-02`
- Review after days: `90`
- Notes: `Backup restored, LXC 910 booted, dashboard reachable.`

### Phase B, read-only PVE/PBS connector

Connector goals:

- Import PVE backup jobs.
- Import recent PBS snapshots per datastore.
- Match backup snapshots to Ledger hosts/services using VMID/CTID metadata.
- Create or update `recovery_points` for latest successful backups.
- Flag missing/stale/failed backups in Risk Radar.
- Never trigger backup, prune, delete, or restore from Ledger in the first version.

Current implementation notes:

- `/api/proxmox/dashboard` reads PVE node/resource/storage/task/backup-job data.
- `/api/proxmox/dashboard` also reads PBS datastore status and snapshots from `PBS_DATASTORE`.
- Infrastructure UI shows PBS latest backup per VM/LXC, snapshot count, missing Tier 0/Tier 1 backups, and stale Tier 0/Tier 1 backups.
- Stale backup threshold is currently conservative/hard-coded at greater than 2 days for Tier 0/Tier 1 while the policy model is still being shaped.
- PBS snapshot read uses `GET /api2/json/admin/datastore/{datastore}/snapshots`; if PBS permissions/path differ, connector warnings show the raw HTTP error.

Useful PVE API areas to confirm against the local API viewer:

- `GET /api2/json/cluster/backup`, configured PVE backup jobs.
- `GET /api2/json/nodes/{node}/tasks`, recent task outcomes, filter for `vzdump` tasks.
- `GET /api2/json/nodes/{node}/storage/{storage}/content`, backup content visible through PVE storage.
- `GET /api2/json/cluster/resources`, VM/LXC inventory for VMID/CTID matching.
- `GET /api2/json/nodes`, node status and resource summary.
- `GET /api2/json/nodes/{node}/status`, node CPU/memory/uptime/load details.
- `GET /api2/json/nodes/{node}/qemu` and `/lxc`, per-node VM/LXC state.
- `GET /api2/json/nodes/{node}/storage`, storage status and usage.

Useful PBS API areas to confirm against the PBS API viewer:

- datastore snapshot/group listing under `/api2/json/admin/datastore/{datastore}/...`
- verify job listing/results under `/api2/json/admin/verify...` or datastore verify job routes
- task listing under `/api2/json/nodes/{node}/tasks`
- datastore status/usage under admin datastore status routes

Authentication:

- Use API tokens, not passwords.
- Scope tokens read-only wherever possible.
- Store secrets in environment variables, not SQLite:
  - `PVE_API_URL`
  - `PVE_API_TOKEN_ID`
  - `PVE_API_TOKEN_SECRET`
  - `PBS_API_URL`
  - `PBS_API_TOKEN_ID`
  - `PBS_API_TOKEN_SECRET`
- Ledger database stores connector names, endpoints, last sync status, and backup metadata only.

### Morning verification checklist after datastore rebuild

1. Confirm VM/CT `134` has a successful snapshot in `HOMELAB_PBS`.
2. Confirm Homelab Ledger's Proxmox dashboard sees Tier 0 and Tier 1 PBS snapshots.
3. Run one non-destructive restore test into an unused VMID/CTID.
4. Record the restore proof in Ledger, including source ID, restore-test ID, PBS snapshot reference, date, health check result, and any cleanup performed.
5. Only after snapshot visibility and restore proof are recorded, add scheduled PVE backup jobs targeting storage ID `PBS`.

### Phase C, verified restore workflow

Add a Ledger workflow that guides restore testing without doing dangerous writes:

- Pick workload.
- Show latest backup candidates.
- Generate a restore-test checklist.
- Require operator-entered evidence: restored ID, boot status, health check result.
- Record/refresh a recovery point.

### Phase D, optional controlled automation later

Only after the read-only connector is boring and trustworthy:

- Trigger a backup job.
- Start a PBS verify job.
- Generate restore command previews.
- Maybe support lab-only restore automation.

Hard rule: Ledger should not delete, prune, overwrite, or restore production workloads automatically.

## Ledger schema ideas for connector work

Keep `recovery_points` as the human-facing source of restore confidence. Add connector tables only for raw sync state.

Possible tables:

```sql
CREATE TABLE backup_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL, -- pve, pbs, nas, git, config-export
  endpoint TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'unknown',
  last_synced_at TEXT,
  notes TEXT NOT NULL DEFAULT ''
);

CREATE TABLE backup_artifacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id INTEGER NOT NULL REFERENCES backup_sources(id) ON DELETE CASCADE,
  service_id INTEGER REFERENCES services(id) ON DELETE SET NULL,
  external_id TEXT NOT NULL,
  workload_ref TEXT NOT NULL DEFAULT '', -- vm/100, ct/100, host config, repo path, etc.
  kind TEXT NOT NULL DEFAULT 'backup',
  status TEXT NOT NULL DEFAULT 'available',
  backup_started_at TEXT,
  backup_finished_at TEXT,
  size_bytes INTEGER,
  verified_at TEXT,
  notes TEXT NOT NULL DEFAULT '',
  UNIQUE(source_id, external_id)
);
```

Then derive recovery risks from both manual recovery points and imported backup artifacts.

## Open questions for Bo

- Final retention policy for `HOMELAB_PBS` once scheduled backup jobs are added.
- Whether Tier 0/Tier 1 membership should be encoded in Ledger service/device metadata instead of hard-coded in the dashboard logic.
- Which representative workload should be used for the first post-rebuild restore test.

Recommendation: keep syncing both PVE and PBS read-only: PVE for job coverage, inventory, and task outcomes; PBS for datastore snapshot freshness and restore evidence.

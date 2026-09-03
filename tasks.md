# Project: Homelab Ledger Phase 9 — Operational Depth

Goal: the ledger practices what it preaches — its own recovery story, richer
checks, incidents as a system of record. Plan: `docs/phase-8-plan.md`
(Phase 9 section). 9a shipped in 6e9bfd9.

## Progress (9b — this sprint)
- [x] Step 1: SSH check kinds — ssh-disk (df -P, 85/95 thresholds) + ssh-systemd via system ssh (BatchMode, validated targets, safe remote quoting); setup guide in extending-checks -> Status: Done
- [x] Step 2: Notification providers telegram + email (dependency-free SMTP client with STARTTLS/implicit TLS/AUTH LOGIN, fake-server tested) + NOTIFICATIONS_MIN_SEVERITY + NOTIFICATIONS_QUIET_HOURS (critical always passes) -> Status: Done
- [x] Step 3: Migration v8 — docker_containers.host_id auto-matched from DOCKER_HOSTS label; Open-device button in Containers. hosts.proxmox_vmid + backup_tier feed the Proxmox tier map (env VMIDs as fallback); device form fields -> Status: Done
- [x] Step 4: Discovery — background scan job (202 + /api/discovery/scan/status polling, 409 while running), reverse-DNS hostnames, optional scheduled re-scan -> Status: Done
- [x] Step 5: /metrics Prometheus exposition, audit entity ids, zod enums for criticality/exposure/proxy_mode/tls_mode/backup_tier -> Status: Done

## Remaining for 9c / Phase 10
- [ ] Notifications: true multi-channel per-severity routing; optional daily digest (preview builder exists)
- [ ] Audit field-level before/after diffs
- [ ] Phase 10 per plan: cert inventory view, Caddy apply connector (validate+rollback), family status page, single-token auth option
- [ ] Real-world verifications on the lab box: one restore drill from a snapshot; one real notification (DRY_RUN=false); real-Docker + SSH-check smoke
- [ ] Docker visibility follow-up: research Unraid/UGREEN Docker exposure modes, confirm whether Docker is bridged/private socket only, and prefer a socket proxy or SSH tunnel over raw `2375` before enabling container inventory

## QA
- 177 tests pass (94 api / 83 web; 15 new), typecheck + builds clean.
- SMTP client tested against an in-process scripted server (delivery,
  AUTH LOGIN, dot-stuffing, rejected recipient). SSH target/df parsing and
  ping-target safety unit-tested; live SSH not possible on this Mac.
- Integration-tested: async discovery job lifecycle (400 public CIDR, 202,
  poll to completion), vmid/tier roundtrip + enum rejections, /metrics
  content, docker→host linking, severity floor + quiet hours gates.

## State/Context
- Repo: /Users/bobaker/_DEV/homelab-ledger/homelab-ledger
- Branch: main (Phase 9b uncommitted)
- Last update: 2026-07-13
- Blockers: None.

## Private HomeOps Inventory Sprint - 2026-09-01

Goal: turn Claw's new multi-VLAN visibility into a safe Homelab Ledger operating loop.

## Progress
- [x] Step 1: Confirm Claw can see management, IoT/DMZ, and user LAN interfaces
- [x] Step 2: Run read-only TCP census across directly connected local VLANs
- [x] Step 3: Push discovered endpoints into Ledger's discovery review queue, not live host inventory
- [x] Step 4: Write private census report under ignored `data/`
- [x] Step 5: Clean live Ledger data quality issues: archive demo rows, merge duplicate Proxmox records, normalize criticality casing
- [x] Step 6: Add multi-homed host/interface modeling so one device can own several VLAN IPs
- [x] Step 7: Improve discovery scanner with bounded concurrency, progress/status, stale-lock recovery, HTTP title/server capture, and known-host matching
- [ ] Step 8: Review/import core infra candidates first, then service platforms, then IoT devices -> Status: Core infra pass imported live; service-platform pass imported/normalized Ledger + TimeSplit, filled Jellyfin/Omada recovery metadata, imported obvious IoT/peripheral candidates, imported obvious running Unraid container services from Docker visibility, and imported identifiable Cisco CIMC/TP-Link management endpoints; mystery IPs, stopped/created containers, NVIDIA/Widevine 8443 endpoints, and ambiguous management UIs remain staged
- [x] Step 9: Add first useful checks/risk rules for plain HTTP management UIs, SMB exposure, SSH exposure, stale backups, and missing runbooks -> Status: Deployed live in commit `eabafd8`
- [ ] Step 10: Docker visibility research/action item -> Status: Unraid visibility working through a restricted `tecnativa/docker-socket-proxy`; read endpoints work and mutating requests are blocked. Unraid `DOCKER-USER` firewall now returns Ledger-only traffic to Docker's normal rules and drops other Docker proxy clients; Ledger sync sees Unraid containers linked to the Unraid host. UGREEN still has no Docker listener; repeat the safe proxy/SSH-tunnel pattern there later if wanted.
- [ ] Follow-up: CSV service upsert can leave stale derived checks until manually deleted; service `PUT` prunes old derived checks correctly. Align CSV import behavior with service update pruning.

## Private Data Handling
- Real census details stay in ignored `data/` or the private Ledger database.
- Tracked docs/tasks should describe workflow and engineering work only, not private IP maps.

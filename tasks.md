# Project: Homelab Ledger Phase 7 — Big Sprint: Self-Reporting Operations

Goal: jobs and workloads report themselves; the ledger sees everything that runs.

## Progress
- [x] Step 1: Migration v5 (heartbeats, docker, maintenance, tags, warranty, ack) -> Status: Done
- [x] Step 2: Heartbeat (dead-man's-switch) checks -> Status: Done
- [x] Step 3: Read-only Docker connector + restart-loop incidents -> Status: Done
- [x] Step 4: Container image update tracking (registry digest compare) -> Status: Done
- [x] Step 5: Maintenance windows + incident acknowledgment -> Status: Done
- [x] Step 6: QoL (uptime %, latency sparklines, tags, warranty, audit viewer) -> Status: Done
- [x] Step 7: QA + live end-to-end verification -> Status: Done

## Delivered
- Heartbeat check kind: generated `hb_` ping tokens, `GET|POST /api/ping/:token`
  (excluded from audit log), `unknown` until armed (no incident), critical
  incident when overdue. Monitoring view shows ping URL + curl snippet.
- Docker connector (`dockerClient.ts`, `routes/docker.ts`): unix-socket/tcp,
  list+inspect only, 2-minute scheduled sync, Containers view, restart-loop
  incidents (state=restarting or restart-count jump ≥2) that auto-resolve.
- Update tracking (`updateChecker.ts`): generic v2 registry bearer-challenge
  flow, daily digest comparison, "update available" badges + preview event.
- Maintenance windows (per-service or global) silence notifications across
  check and docker incident paths; incidents annotate the suppression.
  Acknowledge endpoint + UI badge.
- Checks list now carries uptime % (last 50) and a latency series rendered as
  a sparkline. Tags on hosts/services (searchable), purchase/warranty fields
  with 60-day expiry reminder, audit log viewer (admin).

## QA
- 117 tests pass (56 api / 61 web; 16 new), typecheck + builds clean.
- Live verification on scratch DB: token generation, unarmed→unknown with no
  incident, ping→healthy, bogus token 404, maintenance suppression noted,
  acknowledge, uptime/latency fields, docker graceful when unconfigured,
  audit log capture, tags/warranty roundtrip + reminder event.

## State/Context
- Repo: /Users/bobaker/_DEV/homelab-ledger/homelab-ledger
- Branch: main
- Last update: 2026-06-11
- Phase 7 exit criteria met except real-Docker smoke (no docker on this Mac —
  verify against a real socket on the lab box when convenient).
- Blockers: None.

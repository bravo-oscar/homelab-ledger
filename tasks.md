# Project: Homelab Ledger — Fix-First Batch (pre-Phase 8)

Goal: close the correctness/trust gaps found in the 2026-07-12 audit before
starting Phase 8 (see `docs/phase-8-plan.md` for the full plan).

## Progress
- [x] Step 1: Honor per-check `interval_seconds` in the scheduler (dueOnly mode; heartbeats exempt) -> Status: Done
- [x] Step 2: Tombstone deleted/re-targeted checks; prune derived checks on service URL change (migration v6) -> Status: Done
- [x] Step 3: Scope CORS to localhost + `CORS_ALLOWED_ORIGINS` allowlist -> Status: Done
- [x] Step 4: Real HTTP error semantics (zod→400, missing row→404, constraint→409, unexpected→sanitized 500) across all routes -> Status: Done
- [x] Step 5: Heartbeat token hygiene: redacted in export, PUT preserves token, `POST /api/checks/:id/rotate-token` -> Status: Done
- [x] Step 6: Compose reads `.env` (optional env_file); SEED_DEMO_DATA=false for compose; `.env.example` completeness -> Status: Done
- [x] Step 7: Auto-resolve incidents on service delete and on Docker container disappearance -> Status: Done
- [x] Step 8: Web: resolveIncident busy/error handling; export + CSV-template links respect VITE_API_URL -> Status: Done
- [x] Step 9: SQLite busy_timeout(5000); pfSense sample retention (default 30d) -> Status: Done
- [x] Step 10: Retry-insecure only on real TLS errors (no more double timeout on down HTTPS) -> Status: Done

## QA
- 127 tests pass (66 api / 61 web; 10 new), typecheck + builds clean.
- Live smoke on scratch DB against the compiled build: CORS (evil origin gets
  no ACAO, localhost reflected), 404 on missing host PUT, 409 on duplicate
  name, zod 400 with field detail, graceful SIGTERM shutdown, migration v6.
- Not yet verified: `docker compose config` (no docker on this Mac — the
  `env_file: {path, required: false}` long syntax needs Compose v2.24+;
  validate on the lab box).

## State/Context
- Repo: /Users/bobaker/_DEV/homelab-ledger/homelab-ledger
- Branch: main (changes uncommitted)
- Last update: 2026-07-12
- CHANGELOG.md has an [Unreleased] section describing this batch.
- Next: Phase 8 (UI foundation & polish) per `docs/phase-8-plan.md`.
- Blockers: None.

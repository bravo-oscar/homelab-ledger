# Project: Homelab Ledger Phase 5 Packaging Sprint

Goal: Knock out the remaining Phase 5 / public-release checklist items and cut v0.1.0.

## Progress
- [x] Step 1: Community docs (issue templates, CONTRIBUTING, CODE_OF_CONDUCT) -> Status: Done
- [x] Step 2: Security disclosure process in SECURITY.md -> Status: Done
- [x] Step 3: Example homelab import (`examples/example-homelab.csv`) -> Status: Done, verified via live import (6 devices, 7 services, 0 warnings)
- [x] Step 4: Pluggable check-kind registry + `docs/extending-checks.md` -> Status: Done, 5 new tests
- [x] Step 5: Docker build verified in CI (and fixed missing shared workspace in Dockerfile) -> Status: Done
- [x] Step 6: README screenshot via headless Chrome -> Status: Done
- [x] Step 7: Secret scan of full history -> Status: Done (no secrets found)
- [x] Step 8: CHANGELOG.md + version 0.1.0 + tag -> Status: Done
- [x] Step 9: Scrub real lab subnet from docs/profiles/tests -> Status: Done (now `192.168.1.x` placeholders; history retains old IPs, accepted as low risk)

## Remaining before flipping repo public
- Nothing blocking — gitleaks pass over full history (130 commits) came back clean 2026-06-09; every release-plan checkbox is checked. Re-run gitleaks right before flipping visibility if more commits land.
- Optional: built-in auth (reverse-proxy auth is the documented path), docs site.

## QA
- `npm test` (87 tests), `npm run check`, `npm run build` all pass.
- Example CSV verified through `/api/import/preview` + `/api/import/inventory` on a live server.
- Docker image build + `/health` smoke test now runs in CI (docker unavailable locally).

## State/Context
- Repo: /Users/bobaker/_DEV/homelab-ledger/homelab-ledger
- Branch: main
- Last update: 2026-06-09
- Blockers: None.

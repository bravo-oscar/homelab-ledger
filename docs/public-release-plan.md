# Public Release Plan

**The repo went public on 2026-06-09** with all checklist items below complete.
GitHub private vulnerability reporting, secret scanning, and push protection are
enabled on the repo. This doc is kept as the record of what was required.

Homelab Ledger starts private, but should stay packageable enough to become public later without a rewrite.

## Public-ready principles

- No real inventory, hostnames, IPs, credentials, backup paths, or private runbooks in Git.
- Demo data must stay generic and safe.
- All real deployment state lives in SQLite, `.env`, or private backups.
- Install path should work for strangers with Docker Compose first.
- Local-first remains the default. Cloud is optional, not required.
- Auth is required before recommending exposure outside LAN/VPN.

## Before making the repo public

- [x] Add authentication or document reverse-proxy auth clearly (see `docs/reverse-proxy-auth.md`).
- [x] Add import/export for generic sample data (`examples/example-homelab.csv`, CSV import + JSON export).
- [x] Add first-run setup wizard or empty-state onboarding (empty-state guidance + data-quality panel; no wizard).
- [x] Add screenshots/GIF to README (`docs/images/dashboard.png`).
- [x] Add issue templates for bugs, feature requests, and environment reports.
- [x] Add CONTRIBUTING.md.
- [x] Add CODE_OF_CONDUCT.md if outside contributors are expected.
- [x] Verify Docker image build locally or in CI (CI `docker` job builds the image and smoke-tests `/health`).
- [x] Add versioned releases and changelog (`CHANGELOG.md`, tags from v0.1.0).
- [x] Add a security disclosure/contact process (SECURITY.md reporting section).
- [x] Review repo with secret scanning before flipping visibility.
  - 2026-06-09 pattern scan of full history: no credentials, keys, tokens, or
    webhooks found.
  - 2026-06-09: `10.2.3.x` was the real lab subnet; the working tree is now
    scrubbed to `192.168.1.x` placeholders. Git history still contains the old
    addresses — accepted as low risk (private IP space, per Bo), so no history
    rewrite.
  - 2026-06-09: `gitleaks git` over the full history (130 commits): no leaks
    found. Re-run before actually flipping visibility if more commits land.

## Feedback-friendly packaging target

A tester should be able to run:

```bash
git clone https://github.com/OWNER/homelab-ledger.git
cd homelab-ledger
cp .env.example .env
docker compose up -d --build
```

Then open `http://localhost:4010` and see demo data within 5 minutes.

## Future distribution options

1. Docker Compose from source, best first public test path.
2. Published container image, best for casual testers.
3. Single LXC install script, good for Proxmox users.
4. Debian package, only if the project gets serious traction.

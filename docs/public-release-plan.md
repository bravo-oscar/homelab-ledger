# Public Release Plan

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
- [ ] Add import/export for generic sample data.
- [ ] Add first-run setup wizard or empty-state onboarding.
- [ ] Add screenshots/GIF to README.
- [ ] Add issue templates for bugs, feature requests, and environment reports.
- [ ] Add CONTRIBUTING.md.
- [ ] Add CODE_OF_CONDUCT.md if outside contributors are expected.
- [ ] Verify Docker image build locally or in CI.
- [ ] Add versioned releases and changelog.
- [ ] Add a security disclosure/contact process.
- [ ] Review repo with secret scanning before flipping visibility.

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

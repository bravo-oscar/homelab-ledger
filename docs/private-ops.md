# Private Ops Notes

The public/private repo should remain safe to share internally because source code uses generic demo seed data only.

Keep these out of Git:

- Real host inventory
- Internal IP ranges
- DNS/private domain maps
- SSH usernames, keys, jump hosts, and command snippets with secrets
- Backup storage paths if they reveal sensitive infrastructure
- API keys, tokens, webhook URLs
- Runbooks containing credentials or exact recovery secrets

Recommended pattern:

- Source repo: app code, generic docs, generic examples
- SQLite DB: real inventory and runbooks
- `.env`: local deployment settings
- Private backup: encrypted copy of SQLite DB and `.env`

For Bo's deployment, start with LAN/VPN-only access. Add auth before any public reverse proxy route.

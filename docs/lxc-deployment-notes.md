# Proxmox LXC Deployment Notes

Preferred deployment shape for Bo's environment:

- Dedicated unprivileged Ubuntu LXC
- Static DHCP/IP reservation
- Docker optional, but direct Node service is fine for MVP
- SQLite database stored under `/var/lib/homelab-ledger/`
- App config under `/etc/homelab-ledger.env`
- Reverse proxy through existing Caddy/nginx path when ready
- LAN/VPN-only exposure at first

## Minimum LXC resources

- 1 vCPU
- 512MB RAM for MVP, 1GB comfortable
- 4-8GB disk

## Systemd target later

`homelab-ledger-api.service` running Node API and serving built web assets.

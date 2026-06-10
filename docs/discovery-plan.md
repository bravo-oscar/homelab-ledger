# Discovery Plan

Homelab Ledger should discover cautiously. Scans must create reviewable candidates first, not silently mutate inventory.

## First pass

- ✅ CIDR input, e.g. `192.168.1.0/24`
- ✅ TCP probe common management ports: 22, 25, 53, 80, 443, 465, 587, 8006, 8080, 8443
- ✅ Store candidates with IP, open ports, guessed kind, first_seen_at, last_seen_at, status
- ✅ UI review actions:
  - create host
  - create service/check
  - ignore

## Later connectors

- Proxmox API: hosts, LXCs, VMs, snapshots
- pfSense config export/status
- switch/AP config backup via SSH/SFTP/SNMP where safe
- SMTP/IMAP probes for mail services
- Notification targets: email, Telegram, Discord/webhook, SMS last

## Safety rules

- No automatic imports without review.
- No credentialed connector without explicit config.
- No rollback or snapshot restore without manual approval.
- Keep scan ranges local/LAN by default. Current scanner only accepts RFC1918 IPv4 `/24` through `/32`.

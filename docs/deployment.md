# Deployment

## Recommended flow

1. Develop locally.
2. Push to GitHub.
3. CI runs typecheck/build.
4. Proxmox LXC pulls from GitHub.
5. LXC runs either Docker Compose or direct systemd Node service.

For Bo's homelab, start LAN/VPN-only. Do not expose publicly until auth exists.

## Docker Compose

```bash
git clone https://github.com/YOUR_USER/homelab-ledger.git
cd homelab-ledger
cp .env.example .env
docker compose up -d --build
```

Open `http://LXC_IP:4010`.

## Direct Node service in an Ubuntu LXC

```bash
sudo useradd --system --home /opt/homelab-ledger --shell /usr/sbin/nologin homelab-ledger
sudo mkdir -p /opt/homelab-ledger /var/lib/homelab-ledger
sudo chown -R homelab-ledger:homelab-ledger /opt/homelab-ledger /var/lib/homelab-ledger
sudo git clone https://github.com/YOUR_USER/homelab-ledger.git /opt/homelab-ledger
cd /opt/homelab-ledger
sudo npm ci
sudo npm run build
sudo cp .env.example /etc/homelab-ledger.env
sudo sed -i 's#HOMELAB_LEDGER_DB=.*#HOMELAB_LEDGER_DB=/var/lib/homelab-ledger/homelab-ledger.sqlite#' /etc/homelab-ledger.env
sudo cp deploy/homelab-ledger.service /etc/systemd/system/homelab-ledger.service
sudo systemctl daemon-reload
sudo systemctl enable --now homelab-ledger
```

## Update from Git

Preferred:

```bash
cd /opt/homelab-ledger
sudo ./scripts/update-lxc.sh
```

Manual equivalent:

```bash
cd /opt/homelab-ledger
sudo git pull --ff-only
sudo npm ci
sudo npm run build
sudo systemctl restart homelab-ledger
```

## Data

SQLite DB path defaults to `data/homelab-ledger.sqlite`. In production, use `/var/lib/homelab-ledger/homelab-ledger.sqlite` or a Docker volume.

Back up the DB file plus `-wal` and `-shm` files when WAL mode is active.

## Backup helper

Install `sqlite3` if available, then run:

```bash
sudo HOMELAB_LEDGER_DB=/var/lib/homelab-ledger/homelab-ledger.sqlite ./scripts/backup-db.sh
```

Backups default to `/var/backups/homelab-ledger/` and include SHA256 checksums.

The UI also has an `Export JSON` link for a portable inventory/check/runbook export. The SQLite backup is the authoritative restore artifact.

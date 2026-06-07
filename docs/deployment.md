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
sudo sed -i 's#HOST=.*#HOST=0.0.0.0#' /etc/homelab-ledger.env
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

## Optional Proxmox/PBS connector

The Proxmox infrastructure dashboard is read-only and uses API tokens from the service environment. Do not commit real token values.

Add these to `/etc/homelab-ledger.env` on the deployed Ledger host:

```bash
PVE_API_URL=https://10.2.3.5:8006
PVE_API_TOKEN_ID=claw@pam!claw-api
PVE_API_TOKEN_SECRET=REDACTED
PBS_API_URL=https://10.2.3.4:8007
PBS_API_TOKEN_ID=claw@pbs!claw-api
PBS_API_TOKEN_SECRET=REDACTED
PBS_DATASTORE=UGREEN_PBS
PROXMOX_ALLOW_SELF_SIGNED=true
PROXY_BASE_DOMAIN=example.lab
WORKLOAD_TIER0_VMIDS=103,107,117,129
WORKLOAD_TIER1_VMIDS=100,133,124,125,134
WORKLOAD_TIER2_VMIDS=120,128,106,130
WORKLOAD_TIER3_VMIDS=101,108,109,110,111,112,115,116
```

Then restart:

```bash
sudo systemctl restart homelab-ledger
```

The connector currently reads node status, cluster resources, VM/LXC inventory, storage usage, backup jobs, recent tasks, PBS datastore status, and PBS datastore snapshots from `PBS_DATASTORE`. Workload tiers drive backup freshness policy: Tier 0 is stale after 2 days, Tier 1 after 4 days, Tier 2 after 10 days, and Tier 3 after 45 days. It does not trigger backups, restores, pruning, deletes, or writes.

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

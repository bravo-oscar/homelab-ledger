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

## Where configuration lives (important)

The running systemd service reads its environment **only** from
`/etc/homelab-ledger.env` (see `EnvironmentFile=` in
`deploy/homelab-ledger.service`). The app has no `dotenv` loader, so it does
**not** read any `.env` inside `/opt/homelab-ledger`.

- Real config + secrets (PVE/PBS/pfSense tokens): `/etc/homelab-ledger.env`
- `/opt/homelab-ledger/.env.example`: just the tracked template. Seeing only
  `.env.example` there is normal — there is no `/opt/homelab-ledger/.env` in use.
- `.env` is git-ignored, so `git pull`, `npm ci`, `npm run build`, and
  `update-lxc.sh` never create, overwrite, or delete it. Editing `.env.example`
  in the repo cannot affect your deployed config.
- The `cp .env.example .env` step under Docker Compose is for that flow only;
  the systemd deployment uses `/etc/homelab-ledger.env` instead.

To confirm what the service uses:

```bash
sudo systemctl cat homelab-ledger | grep EnvironmentFile
sudo ls -l /etc/homelab-ledger.env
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

Add these to `/etc/homelab-ledger.env` on the deployed Ledger host. All IP
addresses in the examples below (and throughout these docs) are `192.168.1.x`
placeholders — substitute the real addresses or hostnames of your PVE node,
PBS instance, and firewall. The token IDs, datastore name, and VMID tiers are
likewise examples; use the values from your own cluster:

```bash
PVE_API_URL=https://192.168.1.5:8006
PVE_API_TOKEN_ID=claw@pam!claw-api
PVE_API_TOKEN_SECRET=REDACTED
PBS_API_URL=https://192.168.1.4:8007
PBS_API_TOKEN_ID=claw@pbs!claw-api
PBS_API_TOKEN_SECRET=REDACTED
PBS_DATASTORE=HOMELAB_PBS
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

When the PBS connector is configured, the server also auto-syncs PBS snapshot
artifacts into the Recovery view on a schedule (default every 6 hours, plus once
at startup). Tune or disable with `BACKUP_SYNC_INTERVAL_MS` (`0` disables;
`DISABLE_SCHEDULER=true` also turns it off). Manual sync from the Infrastructure
view still works the same way.

The live **Metrics** view reuses these same `PVE_API_*` tokens to pull per-node CPU/memory/network/load RRD time-series — no extra config is needed once the Proxmox connector is set.

## Optional pfSense connector

The Metrics view can also show pfSense system, gateway, and interface stats via
the read-only [pfREST REST API package](https://github.com/pfrest/pfSense-pkg-RESTAPI).
Install `pfSense-pkg-RESTAPI` on the firewall, issue an API key, then add to
`/etc/homelab-ledger.env`:

```bash
# Either https://firewall:port or https://firewall:port/api/v2 works.
# 192.168.1.1 is a placeholder — use your firewall's address.
PFSENSE_API_URL=https://192.168.1.1:10443
PFSENSE_API_KEY=REDACTED
# Header the key is sent in (pfREST default is X-API-Key).
PFSENSE_API_KEY_HEADER=X-API-Key
PFSENSE_ALLOW_SELF_SIGNED=true
PFSENSE_API_TIMEOUT_MS=8000
# Optional comma-separated endpoint overrides if your package exposes older/different paths.
PFSENSE_SYSTEM_PATHS=
PFSENSE_GATEWAYS_PATHS=
PFSENSE_INTERFACES_PATHS=
```

Then `sudo systemctl restart homelab-ledger`. Until configured, the pfSense
panel shows a clean "not configured" state. The connector is read-only. By
default it tries pfREST v2 status endpoints first, then legacy v1 status
endpoints, then safe read-only config fallbacks for gateway/interface lists.
Connector warnings include the exact path that failed so endpoint mismatches are
diagnosable instead of mystery HTML 404s.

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

## Optional notification scaffold

Homelab Ledger has a preview-only notification summary endpoint at `/api/notifications/preview`.
It reports notification-worthy events such as down services, open incidents, stale recovery points,
and failed backup artifacts. Delivery is intentionally not enabled yet.

```bash
NOTIFICATIONS_ENABLED=false
NOTIFICATION_PROVIDER=webhook
NOTIFICATION_WEBHOOK_URL=
NOTIFICATIONS_DRY_RUN=true
```

Future delivery connectors should stay opt-in and dry-run first.

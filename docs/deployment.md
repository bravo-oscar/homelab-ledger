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

Compose passes `.env` into the container (`env_file`, optional — starting
without one works). `HOST`, `PORT`, and `HOMELAB_LEDGER_DB` are pinned in
`docker-compose.yml` to container-internal values and ignore `.env`. Compose
deployments start with an empty ledger; set `SEED_DEMO_DATA=true` in `.env`
before the first boot if you want the demo inventory.

## Ledger self-backup and restore

The ledger snapshots its own SQLite database with `VACUUM INTO`: once at every
boot and then daily (`LEDGER_BACKUP_INTERVAL_MS`, 0 disables), into
`LEDGER_BACKUP_DIR` (default `data/backups`, inside the Docker volume for
compose deployments), keeping the newest `LEDGER_BACKUP_KEEP` (default 7).
Snapshot now / download from **Monitoring → Ledger System** (admin), or
`POST /api/system/backup` / `GET /api/system/backups`.

To restore onto the same or a new machine, either:

1. **File restore** — stop the service, copy a snapshot over the database
   (`cp data/backups/homelab-ledger-<stamp>.sqlite data/homelab-ledger.sqlite`,
   removing any leftover `-wal`/`-shm` files), start the service. Snapshots
   are complete databases; nothing else is needed.
2. **JSON restore** — on a fresh install, upload an Export JSON file under
   **Bulk Import → Restore From JSON Export** (or
   `POST /api/import/json`, add `?replace=true` to overwrite existing data).
   IDs and cross-references are preserved. Heartbeat ping tokens are
   regenerated (exports redact them) — update the cron lines afterwards.

Copy `LEDGER_BACKUP_DIR` off the machine on your own schedule (rsync, PBS,
whatever you trust) — a backup on the same disk protects against mistakes,
not hardware.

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

## Optional Docker connector

Set `DOCKER_HOSTS` to comma-separated `label=endpoint` pairs and the Containers
view fills itself from the Docker Engine API:

```bash
DOCKER_HOSTS=local=unix:///var/run/docker.sock,nas=tcp://192.168.1.20:2375
DOCKER_SYNC_INTERVAL_MS=120000
UPDATE_CHECK_INTERVAL_MS=86400000
```

The connector is read-only — it lists and inspects containers and images, and
never starts, stops, pulls, or prunes anything. Containers stuck restarting
(or whose restart count jumps between syncs) open warning incidents that
auto-resolve when the container stabilizes.

Once a day it also compares each running image's digest against its registry
(Docker Hub, ghcr.io, and any standard v2 registry with anonymous pulls) and
badges containers with updates available. Updates are shown, never applied.

If the Ledger runs in Docker itself, mount the socket read-only to watch the
local host: `-v /var/run/docker.sock:/var/run/docker.sock:ro`.

For remote hosts, do not expose a raw unauthenticated Docker daemon on
`0.0.0.0:2375`. Docker's remote API is effectively host-root control, even when
Ledger only performs GET requests. Prefer one of these patterns:

- Put a Docker socket proxy on the Docker host, allow only the API sections
  Ledger reads (`/containers/json`, container inspect, and image inspect), keep
  mutating methods disabled, and firewall the proxy so only Ledger can reach it.
- Use an SSH tunnel from the Ledger host to a loopback-only Docker endpoint on
  the remote host, then point `DOCKER_HOSTS` at the local tunnel port.
- Use Docker's TLS-protected remote daemon on `2376` if the deployment has a
  proper CA/client certificate workflow and firewall rules. Add client TLS
  support to Ledger before choosing this path.

Unraid bridge-mode containers are unrelated to this setting: bridge mode governs
how each application container publishes its own ports, while `DOCKER_HOSTS`
needs access to the host Docker daemon API or a proxy in front of that socket.

## Heartbeat (dead-man's-switch) checks

HTTP checks can't tell you whether last night's backup ran. Heartbeat checks
invert the direction: the job pings the Ledger, and silence past the window
opens a critical incident.

Create a check with kind `heartbeat` (leave the target blank to generate a
token; `interval_seconds` is the expected ping window). The Monitoring view
shows the ping URL — append it to the job:

```bash
borgmatic && curl -fsS http://ledger.lan:4010/api/ping/hb_<token>
```

Size the window with slack: a nightly job should get ~90000s (25h), not 86400.
A new heartbeat shows `unknown` until its first ping and opens no incident.

## Maintenance windows

Start a window from the Incidents view (admin controls) before planned work —
per-service or global. While a window is active, incidents still open and
resolve for the record but nothing notifies. Open incidents can also be
acknowledged so the queue shows what's already being handled.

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

## Notifications

Incidents notify on open and resolve through one of four providers — generic
webhook, ntfy, Gotify, or Discord — all plain HTTP POSTs, no extra services.
Dependency-aware suppression keeps the noise down: when an upstream service
already has an open incident, downstream incidents link to it and stay silent,
so a dead Proxmox node means one alert, not twelve. Root-cause alerts include
the number of dependent services that may be impacted.

Delivery is triple-gated and off by default. To go live, set all three:

```bash
NOTIFICATIONS_ENABLED=true
NOTIFICATION_PROVIDER=ntfy            # webhook | ntfy | gotify | discord
NOTIFICATION_WEBHOOK_URL=https://ntfy.sh/your-topic
NOTIFICATIONS_DRY_RUN=false
```

Provider URL formats: ntfy URLs include the topic; Gotify URLs look like
`https://gotify.host/message?token=...`; Discord takes the full webhook URL;
`webhook` POSTs a JSON body (`severity`, `title`, `detail`, `source`,
`occurredAt`) anywhere you point it.

Use the **Send test notification** button on the Monitoring view (or
`POST /api/notifications/test`) to verify the pipeline — with dry run on it
reports what would happen without sending anything.

## Data retention

A daily sweeper prunes old check results (default 90 days) and audit log
entries (default 365 days) so the SQLite file stops growing unbounded:

```bash
CHECK_RESULTS_RETENTION_DAYS=90
AUDIT_LOG_RETENTION_DAYS=365   # 0 disables pruning for that table
```

## TLS certificate expiry

HTTPS checks degrade (and open a warning incident) when the certificate
expires within `CERT_EXPIRY_WARN_DAYS` (default 14). Check messages include
`CERT_EXPIRING_IN_<n>D` so the deadline is visible at a glance.

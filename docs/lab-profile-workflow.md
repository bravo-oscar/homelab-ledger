# Lab Profile Workflow

Lab profiles are JSON seed packs for loading realistic homelab data into Homelab Ledger. They are meant for validation, demos, and local private data entry.

## Commands

Preview a profile without writing data:

```bash
npm run lab-profile -- preview lab-profiles/validation-homelab.json
```

Apply a profile to the configured database:

```bash
npm run lab-profile -- apply lab-profiles/validation-homelab.json
```

Apply to a specific database:

```bash
HOMELAB_LEDGER_DB=/opt/homelab-ledger/data/homelab-ledger.sqlite npm run lab-profile -- apply lab-profiles/validation-homelab.json
```

For production, preserve the existing deployment context:

- App path: `/opt/homelab-ledger/`
- Env file: `/etc/homelab-ledger.env`

Example production-safe flow:

```bash
cd /opt/homelab-ledger
set -a
source /etc/homelab-ledger.env
set +a
npm run lab-profile -- preview lab-profiles/validation-homelab.json
npm run lab-profile -- apply lab-profiles/validation-homelab.json
```

## Local private profile

The committed `lab-profiles/validation-homelab.json` is private-safe validation data. To enter your real lab details, copy it to a local ignored file:

```bash
cp lab-profiles/validation-homelab.json lab-profiles/local.private.json
npm run lab-profile -- preview lab-profiles/local.private.json
```

Keep `*.private.json` out of git.

## Supported profile sections

```json
{
  "name": "My Lab",
  "hosts": [],
  "services": [],
  "checks": [],
  "dependencies": [],
  "recovery_points": []
}
```

### Hosts

Hosts are upserted by `name`.

Useful fields:

- `name`
- `hostname`
- `ip_address`
- `kind`
- `environment`
- `criticality`
- `parent`, referencing another host by name
- `notes`

### Services

Services are upserted by `name`.

Useful fields:

- `name`
- `host`, referencing a host by name
- `kind`
- `url`
- `port`
- `criticality`
- `status`
- route intent: `desired_hostname`, `exposure`, `proxy_mode`, `tls_mode`, `target_scheme`, `target_host`, `target_port`
- recovery docs: `backup_policy`, `backup_method`, `snapshot_policy`, `rollback_plan`, `runbook`
- `notes`

### Checks

Checks are matched by `service + kind + target` and updated if they already exist.

Useful fields:

- `service`, referencing a service by name
- `kind`, usually `http`
- `target`
- `interval_seconds`
- `enabled`

### Dependencies

Dependencies are matched by `service + depends_on`.

Useful fields:

- `service`, referencing a service by name
- `depends_on`, referencing another service by name
- `notes`

### Recovery points

Recovery points are matched by `service + label`; service may be omitted for manual/device-level recovery notes.

Useful fields:

- `service`, optional service name
- `label`
- `kind`
- `status`
- `artifact_ref`
- `verified_at`
- `review_after_days`
- `notes`

## What the validation profile exercises

The default validation profile intentionally includes:

- healthy, degraded, and unknown services
- plain HTTP services to trigger route/security review
- upstream self-signed TLS services for Caddy transport planning
- stale recovery evidence for Risk Radar
- dependency chains for blast radius views
- Proxmox/PBS/Caddy/Home Assistant/media-style records for realistic dashboards

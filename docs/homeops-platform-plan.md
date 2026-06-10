# Homelab Ledger HomeOps Platform Plan

Homelab Ledger should become a single pane of glass for the annoying homelab work that normally gets scattered across pfSense, Caddy, DNS, spreadsheets, shell history, appliance UIs, and memory.

The product principle: **operator-first, automation-assisted, rollback-aware**. Show what matters. Hide dangerous knobs until Admin mode. Never automate destructive changes without preview, confirmation, and an exportable rollback.

## Problem Statement

Homelabs mostly work until they do not. The pain is not one missing dashboard, it is the connective tissue:

- Internal HTTP services stay unsecured because cert issuance/renewal/deployment is fragmented.
- Non-standard ports make clean URLs annoying to maintain.
- DNS names live in too many places or only in someone’s head.
- Patching status is unknown until something breaks.
- Logs are scattered across services, appliances, and VMs.
- Backups exist, but restore confidence is low.
- There is rarely a week-by-week review queue for what needs attention.

## North Star

A homelab operator should be able to import or discover services, assign names like `service.home.arpa`, generate a reviewed Caddy/DNS/certificate plan, apply the plan safely, monitor patch/security/logging/backup health, and open tickets when something drifts.

## Product Shape

### 1. Inventory as the Source of Truth

Current Homelab Ledger devices/services become the canonical model:

- Device: physical host, VM, LXC, NAS, router, switch, AP, appliance.
- Service: UI/API/application/protocol endpoint running on a device.
- Endpoint: hostname, port, scheme, path, desired public/private exposure.
- Ownership: environment, criticality, tags, dependency map.
- Operational metadata: backup policy, rollback plan, runbook, patch profile, logging profile.

Needed schema additions:

- `desired_hostname`, e.g. `proxmox.home.arpa`
- `internal_target`, e.g. `192.168.1.20:8006`
- `desired_scheme`, usually `https`
- `exposure`, e.g. `lan`, `vpn`, `public`, `blocked`
- `tls_mode`, e.g. `caddy_internal`, `acme_dns01`, `self_signed`, `upstream_tls`, `none`
- `dns_zone`, `dns_provider`, `dns_status`
- `proxy_status`, `cert_status`, `last_cert_renewal`, `cert_expires_at`
- `patch_profile`, `last_patch_seen_at`, `patch_status`
- `log_profile`, `log_source_status`
- `review_status`, e.g. `needs_review`, `ready`, `managed`, `ignored`

### 2. Secure Internal HTTP Without Appliance Hell

The easiest sane default for a homelab is usually **central reverse proxy termination**:

- Caddy owns trusted HTTPS on `*.home.arpa`.
- Internal apps can keep listening on weird ports.
- Users browse clean names like `https://proxmox.home.arpa`.
- Caddy proxies to `http://192.168.1.20:8006` or `https://192.168.1.20:8006` as needed.
- DNS points names to the Caddy LXC/IP.

This avoids uploading certificates into every random appliance unless the appliance truly requires its own cert.

#### Certificate Strategy Options

1. **Recommended default: Caddy + ACME DNS-01 wildcard**
   - One wildcard cert for `*.home.arpa`.
   - Caddy renews automatically.
   - DNS provider API token handles ACME challenge.
   - Best UX for most internal web UIs.

2. **Caddy internal CA**
   - Very easy technically.
   - Requires trusting Caddy’s root CA on client devices.
   - Good for lab-only setups, less good for phones/work devices.

3. **pfSense ACME central cert manager**
   - Works, especially if pfSense already owns DNS/firewall responsibilities.
   - Distribution/upload into services is still the hard part.
   - Good for firewall/VPN certs, not ideal as universal cert deployer.

4. **Smallstep step-ca / Vault PKI**
   - Powerful internal PKI.
   - More complex than most homelabs need.
   - Better for mTLS, device identity, advanced lab setups.

5. **Per-service appliance cert upload automation**
   - Useful later for Proxmox, pfSense, Unifi, NAS, etc.
   - Treat as connectors, not the default.

Recommendation: **make Caddy wildcard reverse proxy the golden path**. Add appliance cert upload as optional connectors later.

### 3. Caddy Plan Generator

Homelab Ledger should generate Caddy config from inventory.

Flow:

1. Service has desired hostname, target IP/port/scheme.
2. Ledger shows a **Proxy Plan Preview**:
   - create/update Caddy route
   - expected hostname
   - upstream target
   - TLS mode
   - warnings, e.g. upstream has invalid TLS, target port closed, hostname conflict
3. User exports or pushes config.
4. Ledger runs validation:
   - `caddy validate`
   - optional test request against generated hostname
5. User applies.
6. Ledger monitors proxy/cert health.

Example generated Caddyfile fragment:

```caddyfile
proxmox.home.arpa {
  reverse_proxy https://192.168.1.20:8006 {
    transport http {
      tls_insecure_skip_verify
    }
  }
}

homeassistant.home.arpa {
  reverse_proxy http://192.168.1.30:8123
}
```

Safety rules:

- Never overwrite unmanaged Caddy config blindly.
- Use generated include files, e.g. `/etc/caddy/sites-enabled/homelab-ledger.caddy`.
- Always keep last-good generated config.
- Validate before reload.
- Roll back on failed reload.

Implementation modes:

- **Export-only MVP:** download generated Caddyfile.
- **SSH deploy:** Ledger connects to Caddy host, writes include, validates, reloads.
- **Agent mode:** tiny ledger-agent runs on Caddy host and accepts signed config deploys.

### 4. DNS Plan Generator

Ledger should treat DNS like proxy config: desired state, preview, apply, verify.

Targets:

- Windows DNS / AD-integrated DNS
- Samba AD DNS, if replacing Windows DC later
- pfSense DNS Resolver host overrides
- Cloudflare or other public DNS provider
- CoreDNS/Technitium/PowerDNS if Bo chooses a DNS appliance route

Flow:

1. Service desired hostname: `service.home.arpa`
2. Ledger knows route target:
   - usually Caddy IP for web services
   - direct device IP for non-web services if desired
3. Ledger shows DNS Plan:
   - A/CNAME record to create/update
   - current observed DNS result
   - drift status
4. Apply through connector or export instructions.
5. Verify resolution from Ledger host.

Recommendation:

- If using Caddy as a central proxy, most web service DNS records should point to the Caddy IP.
- Keep appliance/device hostnames direct only when needed.
- Use a connector abstraction so Windows DNS today can become Samba AD DNS later.

### 5. Patch Health and Tickets

This does not need full SaltStack on day one. Start with visibility.

Possible approaches:

1. **Agentless SSH collectors**
   - Linux: `apt list --upgradable`, `needs-restarting`, `uname`, reboot-required file.
   - Proxmox: `pveversion`, `apt`, cluster update status.
   - pfSense/TrueNAS/Unifi: API or scraped version endpoints when available.
   - Windows: later via WinRM/PowerShell.

2. **Lightweight ledger-agent**
   - Installed on Linux hosts.
   - Reports OS, packages pending, reboot needed, services failed, disk pressure.
   - Easier than full Salt, safer for a community MVP.

3. **Integrate existing tools**
   - SaltStack, Ansible, Rundeck, FleetDM, Wazuh, Checkmk, Netdata.
   - Ledger should not try to replace all of these immediately.

Recommendation:

- Build patch health as **read-only first**.
- Add tickets when stale:
  - patches older than N days
  - reboot required
  - unsupported OS
  - package manager errors
- Later add controlled “maintenance runbook” automation.

### 6. Logging / ELK / Graylog / Loki

Logs are a huge need, but should probably be a connected subsystem, not built into Ledger.

Options:

- **Graylog:** great homelab syslog destination, batteries-included UI, heavier.
- **ELK/OpenSearch:** powerful, heavier, more operational overhead.
- **Loki + Promtail/Alloy + Grafana:** lighter for logs, pairs well with metrics.
- **Vector as collector:** excellent pipeline tool for syslog/file/docker logs.

Recommendation:

- Ledger tracks **logging coverage**, not raw logs at first.
- For each device/service:
  - log source configured? yes/no
  - destination: Graylog/Loki/ELK/syslog
  - last log seen timestamp
  - parser/status health
- Open incidents/tickets when logging goes dark.

Later Ledger can deep-link into Graylog/Grafana searches.

### 7. Backup and Restore Confidence

Ledger should keep pressing on restore readiness:

- Backup exists?
- Last successful backup?
- Last restore test?
- Recovery point fresh?
- Rollback plan documented?
- Dependency-aware restore order?

Connectors later:

- Proxmox VE backup jobs and task history
- Proxmox Backup Server datastore snapshots and verify jobs
- Proxmox snapshots
- TrueNAS/NAS snapshots
- pfSense config backups
- Caddy config snapshots
- Git repo config backups

Detailed current plan: `docs/proxmox-pbs-backup-plan.md`.

Golden feature: **Restore Card** per service/device:

- “If this dies, do this first.”
- Last known backup.
- Last verified recovery point.
- Dependencies to restore first.
- Links to runbook.

### 8. Tickets / Review Queue

Current Review Queue is the beginning. Expand it into HomeOps tickets:

Ticket sources:

- Service down/degraded
- Missing TLS / HTTP exposed internally
- Cert expiring
- Missing DNS record
- Caddy route drift
- Missing backup or stale restore test
- Missing runbook/rollback plan
- Patch overdue
- Logs not seen
- Discovery candidate unreviewed

Tickets should be quiet and useful:

- grouped by device/service
- severity and due date
- “why this matters” context
- admin action links only in Admin mode
- archive/ignore with reason

### 9. T.U.N.A.

Bo mentioned **T.U.N.A. - The Utilities for Network Management** as a future idea. Capture this as a possible standalone toolkit or companion module.

Potential shape:

- Network utilities service used by Ledger:
  - DNS lookup from multiple vantage points
  - port checks
  - CIDR scans
  - traceroute/path checks
  - TLS inspection
  - certificate chain checks
  - reverse DNS
  - subnet/IPAM helpers
- Could be standalone CLI/API with Homelab Ledger integration.
- Recommended architecture: keep T.U.N.A. as a separate package/library initially, then expose it inside Ledger as “Network Tools.”

## Off-the-Shelf Comparison

Existing tools can cover pieces:

- **NetBox / Nautobot:** excellent source of truth/IPAM, heavier and less home-operator friendly.
- **Homepage / Heimdall / Homarr:** nice dashboards, not an operations brain.
- **Uptime Kuma:** excellent uptime checks, weak inventory/ops context.
- **Checkmk / Zabbix / LibreNMS:** monitoring-heavy, not service lifecycle/control-plane focused.
- **Ansible Semaphore / Rundeck:** automation runners, not inventory-first HomeOps.
- **Authentik/Authelia + Caddy/Traefik:** access/proxy pieces, not full operations picture.
- **Wazuh:** security/agent monitoring, heavier.
- **Graylog/Loki/ELK:** logs, not inventory/restore/DNS/proxy orchestration.

Homelab Ledger’s opportunity is not to replace all of these. It should coordinate them through a small, understandable HomeOps model.

## Proposed Roadmap

### Phase 1: Review and Routing

- Add explicit `review_status` and `managed_status`.
- Add service fields for desired hostname, target, exposure, TLS mode.
- Expand Review Queue into categories: unconfigured, insecure HTTP, missing DNS, missing proxy, no checks, missing backup/rollback/runbook.
- Add import result review links.

### Phase 2: Caddy/DNS Preview

- Generate Caddyfile from services.
- Add export-only Proxy Plan.
- Add DNS Plan export.
- Add validation checks for hostname resolution and target reachability.

### Phase 3: Safe Apply Connectors

- Caddy connector via SSH or local agent.
- DNS connector for selected provider, likely Windows/Samba/pfSense first depending on Bo’s direction.
- Preview, validate, apply, rollback.

### Phase 4: Certificate Health

- Cert inventory and expiry scanner.
- TLS mode recommendations per service.
- ACME DNS-01 wildcard setup guide.
- Optional connector for Caddy cert status.

### Phase 5: Patch and Logging Health

- Read-only patch collectors.
- Logging coverage model.
- Tickets for stale patch/log/backups.
- Deep links to Graylog/Grafana/whatever logging stack is chosen.

### Phase 6: Community Packaging

- Generic connectors and docs.
- Example Compose/LXC deployment.
- Safe defaults.
- Demo seed lab.
- Public docs with “bring your own Caddy/DNS/logging.”

## Near-Term Implementation Recommendation

Do not start with SaltStack or ELK. Start with Caddy/DNS/cert review because that directly attacks Bo’s current internal HTTP pain.

Next concrete build:

1. Add service fields: desired hostname, target scheme/host/port, exposure, TLS mode.
2. Add Review Queue category: “Insecure / no clean URL.”
3. Add Proxy Plan page that generates Caddy config for selected services.
4. Add DNS Plan page that says where each hostname should point.
5. Keep it export-only until the preview is obviously right.

That creates immediate value and avoids dangerous automation too early.

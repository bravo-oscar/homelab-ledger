import { useEffect, useRef, useState, type FormEvent } from 'react';
import { saveHost, saveService } from '../state/actions.js';
import { emptyHost, emptyService } from '../state/initialForms.js';
import { hostToForm, seedServiceFormForHost, serviceToForm } from '../lib/formMappers.js';
import type { Host, Service } from '../types.js';

type AdminInventoryFormsProps = {
  hosts: Host[];
  services: Service[];
  proxyBaseDomain: string;
  editHostId: number | null;
  editServiceId: number | null;
  newKind: 'device' | 'service' | null;
  seedHostId: number | null;
  seedPort: number | null;
  onSavedHost: (hostId: number) => void;
  onSavedService: (serviceId: number) => void;
  onCancelEdit: () => void;
};

// Owns its form state; the URL (/admin?host=5, /admin?service=12,
// /admin?new=service&host=5&port=443) decides what is being edited or seeded,
// which makes edit flows deep-linkable and refresh-safe.
export function AdminInventoryForms({ hosts, services, proxyBaseDomain, editHostId, editServiceId, newKind, seedHostId, seedPort, onSavedHost, onSavedService, onCancelEdit }: AdminInventoryFormsProps) {
  const [hostForm, setHostForm] = useState(emptyHost);
  const [serviceForm, setServiceForm] = useState(emptyService);
  const [busy, setBusy] = useState<string | null>(null);

  const editingHost = editHostId ? hosts.find(host => host.id === editHostId) ?? null : null;
  const editingService = editServiceId ? services.find(service => service.id === editServiceId) ?? null : null;
  const seedHost = seedHostId ? hosts.find(host => host.id === seedHostId) ?? null : null;

  // Re-seed only when the route intent changes or the record first becomes
  // available (deep link before the store loaded) — never while typing.
  const seededKey = useRef('');
  useEffect(() => {
    const key = [editHostId ?? '', editServiceId ?? '', newKind ?? '', seedHostId ?? '', seedPort ?? '', editingHost ? 'h' : '', editingService ? 's' : '', seedHost ? 'x' : ''].join(':');
    if (seededKey.current === key) return;
    seededKey.current = key;
    setHostForm(editingHost ? hostToForm(editingHost) : emptyHost);
    if (editingService) setServiceForm(serviceToForm(editingService));
    else if (newKind === 'service' && seedHost) setServiceForm(seedServiceFormForHost(seedHost, seedPort));
    else if (newKind === 'service' && seedHostId) setServiceForm({ ...emptyService, host_id: String(seedHostId) });
    else setServiceForm(emptyService);
  }, [editHostId, editServiceId, newKind, seedHostId, seedPort, editingHost, editingService, seedHost]);

  async function submitHost(event: FormEvent) {
    event.preventDefault();
    setBusy('add-host');
    const saved = await saveHost(hostForm, editHostId);
    setBusy(null);
    if (saved) {
      setHostForm(emptyHost);
      onSavedHost(saved.id);
    }
  }

  async function submitService(event: FormEvent) {
    event.preventDefault();
    setBusy('add-service');
    const saved = await saveService(serviceForm, editServiceId);
    setBusy(null);
    if (saved) {
      setServiceForm(emptyService);
      onSavedService(saved.id);
    }
  }

  return <section className="gridTwo">
    <form className="panel form" onSubmit={submitHost}><h2>{editHostId ? 'Edit Device' : 'Add Device'}</h2><input placeholder="Name" value={hostForm.name} onChange={event => setHostForm({ ...hostForm, name: event.target.value })} required /><input placeholder="Hostname" value={hostForm.hostname} onChange={event => setHostForm({ ...hostForm, hostname: event.target.value })} /><input placeholder="IP address" value={hostForm.ip_address} onChange={event => setHostForm({ ...hostForm, ip_address: event.target.value })} /><div className="row"><input placeholder="Kind, e.g. proxmox, switch, access-point, lxc" value={hostForm.kind} onChange={event => setHostForm({ ...hostForm, kind: event.target.value })} /><select aria-label="Device criticality" value={hostForm.criticality} onChange={event => setHostForm({ ...hostForm, criticality: event.target.value })}><option>normal</option><option>high</option><option>critical</option><option>low</option></select></div><input placeholder="Environment, e.g. homelab, production" value={hostForm.environment} onChange={event => setHostForm({ ...hostForm, environment: event.target.value })} /><select value={hostForm.parent_host_id} onChange={event => setHostForm({ ...hostForm, parent_host_id: event.target.value })}><option value="">No parent device / physical gear</option>{hosts.filter(host => host.id !== editHostId).map(host => <option key={host.id} value={host.id}>Runs on / depends on {host.name}</option>)}</select><input placeholder="Tags, comma-separated, e.g. media, critical-path" value={hostForm.tags} onChange={event => setHostForm({ ...hostForm, tags: event.target.value })} /><div className="row"><input placeholder="Purchase date, YYYY-MM-DD" value={hostForm.purchase_date} onChange={event => setHostForm({ ...hostForm, purchase_date: event.target.value })} /><input placeholder="Warranty expires, YYYY-MM-DD" value={hostForm.warranty_expires_at} onChange={event => setHostForm({ ...hostForm, warranty_expires_at: event.target.value })} /></div><div className="row"><input type="number" min="1" placeholder="Proxmox VMID, for backup-tier mapping" value={hostForm.proxmox_vmid} onChange={event => setHostForm({ ...hostForm, proxmox_vmid: event.target.value })} /><select aria-label="Backup tier" value={hostForm.backup_tier} onChange={event => setHostForm({ ...hostForm, backup_tier: event.target.value })}><option value="">No backup tier</option><option value="tier0">tier0 (2d freshness)</option><option value="tier1">tier1 (4d)</option><option value="tier2">tier2 (10d)</option><option value="tier3">tier3 (45d)</option></select></div><textarea placeholder="Notes" value={hostForm.notes} onChange={event => setHostForm({ ...hostForm, notes: event.target.value })} /><div className="formActions"><button disabled={busy === 'add-host'}>{busy === 'add-host' ? 'Saving...' : editHostId ? 'Save device' : 'Add device'}</button>{editHostId && <button type="button" className="secondary" onClick={onCancelEdit}>Cancel</button>}</div></form>
    <form className="panel form" onSubmit={submitService}><h2>{editServiceId ? 'Edit Service' : 'Add Service'}</h2><input placeholder="Name" value={serviceForm.name} onChange={event => setServiceForm({ ...serviceForm, name: event.target.value })} required /><select value={serviceForm.host_id} onChange={event => setServiceForm({ ...serviceForm, host_id: event.target.value })}><option value="">No device</option>{hosts.map(host => <option key={host.id} value={host.id}>{host.name}</option>)}</select><div className="row"><input placeholder="Kind" value={serviceForm.kind} onChange={event => setServiceForm({ ...serviceForm, kind: event.target.value })} /><select value={serviceForm.criticality} onChange={event => setServiceForm({ ...serviceForm, criticality: event.target.value })}><option>normal</option><option>high</option><option>critical</option><option>low</option></select></div><input placeholder="Health URL, what checks should probe" value={serviceForm.url} onChange={event => setServiceForm({ ...serviceForm, url: event.target.value })} /><input placeholder="Port" value={serviceForm.port} onChange={event => setServiceForm({ ...serviceForm, port: event.target.value })} /><div className="formSubhead"><strong>Route Intent</strong><span>How this should be reached, not necessarily how it is reached today.</span></div><input placeholder={`Desired hostname, e.g. proxmox-web-ui.${proxyBaseDomain}`} value={serviceForm.desired_hostname} onChange={event => setServiceForm({ ...serviceForm, desired_hostname: event.target.value })} /><div className="row"><select value={serviceForm.exposure} onChange={event => setServiceForm({ ...serviceForm, exposure: event.target.value })}><option value="lan">LAN only</option><option value="vpn">VPN only</option><option value="public">Public</option><option value="blocked">Blocked / no access</option></select><select value={serviceForm.proxy_mode} onChange={event => setServiceForm({ ...serviceForm, proxy_mode: event.target.value })}><option value="caddy">Caddy proxy</option><option value="direct">Direct DNS</option><option value="none">No route</option></select></div><div className="row"><select value={serviceForm.tls_mode} onChange={event => setServiceForm({ ...serviceForm, tls_mode: event.target.value })}><option value="caddy_public_cert">Caddy trusted cert</option><option value="caddy_internal">Caddy internal CA</option><option value="upstream_self_signed">Upstream self-signed TLS</option><option value="none">No TLS</option></select><input placeholder="Target scheme, http/https" value={serviceForm.target_scheme} onChange={event => setServiceForm({ ...serviceForm, target_scheme: event.target.value })} /></div><div className="row"><input placeholder="Target host override, e.g. 192.0.2.10" value={serviceForm.target_host} onChange={event => setServiceForm({ ...serviceForm, target_host: event.target.value })} /><input placeholder="Target port override" value={serviceForm.target_port} onChange={event => setServiceForm({ ...serviceForm, target_port: event.target.value })} /></div><textarea placeholder="Backup policy, what is protected and how often" value={serviceForm.backup_policy} onChange={event => setServiceForm({ ...serviceForm, backup_policy: event.target.value })} /><input placeholder="Backup method, e.g. Proxmox snapshot, pfSense config export" value={serviceForm.backup_method} onChange={event => setServiceForm({ ...serviceForm, backup_method: event.target.value })} /><textarea placeholder="Snapshot/config policy, when to capture before changes" value={serviceForm.snapshot_policy} onChange={event => setServiceForm({ ...serviceForm, snapshot_policy: event.target.value })} /><textarea placeholder="Rollback plan, how to restore after a bad update" value={serviceForm.rollback_plan} onChange={event => setServiceForm({ ...serviceForm, rollback_plan: event.target.value })} /><textarea placeholder="Runbook" value={serviceForm.runbook} onChange={event => setServiceForm({ ...serviceForm, runbook: event.target.value })} /><input placeholder="Tags, comma-separated" value={serviceForm.tags} onChange={event => setServiceForm({ ...serviceForm, tags: event.target.value })} /><div className="formActions"><button disabled={busy === 'add-service'}>{busy === 'add-service' ? 'Saving...' : editServiceId ? 'Save service' : 'Add service'}</button>{editServiceId && <button type="button" className="secondary" onClick={onCancelEdit}>Cancel</button>}</div></form>
  </section>;
}

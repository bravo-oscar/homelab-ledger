import { jsonFetch } from '../lib/api.js';
import { invalidate } from '../lib/apiStore.js';
import { toast, toastError } from '../lib/toast.js';
import { checkPayload, dependencyPayload, hostPayload, recoveryPointPayload, servicePayload } from '../lib/formPayloads.js';
import type { emptyCandidate, emptyCheck, emptyDependency, emptyHost, emptyRecoveryPoint, emptyService } from './initialForms.js';
import type { DependencyStarterPackResult, DnsVerifyResult, Host, ImportPreview, JsonImportResult, NotificationTestResult, ScanStatus, SelfBackupInfo, Service } from '../types.js';

type HostForm = typeof emptyHost;
type ServiceForm = typeof emptyService;
type CheckForm = typeof emptyCheck;
type RecoveryForm = typeof emptyRecoveryPoint;
type DependencyForm = typeof emptyDependency;
type CandidateForm = typeof emptyCandidate;

// Every mutation lives here: call the API, toast the outcome, refetch exactly
// the resources the change touched (instead of the old refetch-all-14).
// Actions return the payload (or true) on success and null/false on failure —
// the failure toast has already been shown, so callers only branch, not report.

export async function saveHost(form: HostForm, editingId: number | null): Promise<Host | null> {
  try {
    const host = await jsonFetch<Host>(editingId ? `/api/hosts/${editingId}` : '/api/hosts', {
      method: editingId ? 'PUT' : 'POST',
      body: JSON.stringify(hostPayload(form))
    });
    toast.success(editingId ? `Device "${host.name}" saved.` : `Device "${host.name}" added.`);
    invalidate('hosts', 'services', 'summary');
    return host;
  } catch (error) {
    toastError(error, 'Failed to save device');
    return null;
  }
}

export async function deleteHost(id: number): Promise<boolean> {
  try {
    await jsonFetch(`/api/hosts/${id}`, { method: 'DELETE' });
    toast.success('Device deleted.');
    invalidate('hosts', 'services', 'checks', 'incidents', 'dependencies', 'blastRadius', 'summary');
    return true;
  } catch (error) {
    toastError(error, 'Failed to delete device');
    return false;
  }
}

export async function saveService(form: ServiceForm, editingId: number | null): Promise<Service | null> {
  try {
    const service = await jsonFetch<Service>(editingId ? `/api/services/${editingId}` : '/api/services', {
      method: editingId ? 'PUT' : 'POST',
      body: JSON.stringify(servicePayload(form))
    });
    toast.success(editingId ? `Service "${service.name}" saved.` : `Service "${service.name}" added.`);
    invalidate('services', 'checks', 'summary', 'blastRadius');
    return service;
  } catch (error) {
    toastError(error, 'Failed to save service');
    return null;
  }
}

export async function deleteService(id: number): Promise<boolean> {
  try {
    await jsonFetch(`/api/services/${id}`, { method: 'DELETE' });
    toast.success('Service deleted.');
    invalidate('services', 'checks', 'incidents', 'dependencies', 'blastRadius', 'summary', 'recoveryPoints');
    return true;
  } catch (error) {
    toastError(error, 'Failed to delete service');
    return false;
  }
}

export async function runChecks(): Promise<boolean> {
  try {
    await jsonFetch('/api/checks/run', { method: 'POST' });
    toast.success('Checks finished.');
    invalidate('checks', 'services', 'incidents', 'summary');
    return true;
  } catch (error) {
    toastError(error, 'Failed to run checks');
    return false;
  }
}

export async function syncChecks(): Promise<boolean> {
  try {
    await jsonFetch('/api/checks/sync', { method: 'POST' });
    await jsonFetch('/api/checks/run', { method: 'POST' });
    toast.success('Derived checks synced and run.');
    invalidate('checks', 'services', 'incidents', 'summary');
    return true;
  } catch (error) {
    toastError(error, 'Failed to sync URL checks');
    return false;
  }
}

export async function saveCheck(form: CheckForm, editingId: number | null): Promise<boolean> {
  try {
    await jsonFetch(editingId ? `/api/checks/${editingId}` : '/api/checks', {
      method: editingId ? 'PUT' : 'POST',
      body: JSON.stringify(checkPayload(form))
    });
    toast.success(editingId ? 'Check saved.' : 'Check added.');
    invalidate('checks', 'services');
    return true;
  } catch (error) {
    toastError(error, 'Failed to save check');
    return false;
  }
}

export async function toggleCheck(id: number): Promise<boolean> {
  try {
    await jsonFetch(`/api/checks/${id}/toggle`, { method: 'POST' });
    invalidate('checks');
    return true;
  } catch (error) {
    toastError(error, 'Failed to toggle check');
    return false;
  }
}

export async function deleteCheck(id: number): Promise<boolean> {
  try {
    await jsonFetch(`/api/checks/${id}`, { method: 'DELETE' });
    toast.success('Check deleted. It will not be re-derived.');
    invalidate('checks', 'services');
    return true;
  } catch (error) {
    toastError(error, 'Failed to delete check');
    return false;
  }
}

export async function runCheckNow(id: number): Promise<boolean> {
  try {
    const result = await jsonFetch<{ status: string; message: string }>(`/api/checks/${id}/run`, { method: 'POST' });
    toast.success(`Check ran: ${result.status}.`);
    invalidate('checks', 'services', 'incidents', 'summary');
    return true;
  } catch (error) {
    toastError(error, 'Failed to run check');
    return false;
  }
}

export async function createIncident(input: { title: string; severity: string; service_id: number | null; notes: string }): Promise<boolean> {
  try {
    await jsonFetch('/api/incidents', { method: 'POST', body: JSON.stringify(input) });
    toast.success('Incident opened.');
    invalidate('incidents', 'summary');
    return true;
  } catch (error) {
    toastError(error, 'Failed to open incident');
    return false;
  }
}

export async function reopenIncident(id: number): Promise<boolean> {
  try {
    await jsonFetch(`/api/incidents/${id}/reopen`, { method: 'POST' });
    toast.success('Incident reopened.');
    invalidate('incidents', 'summary');
    return true;
  } catch (error) {
    toastError(error, 'Failed to reopen incident');
    return false;
  }
}

export async function unacknowledgeIncident(id: number): Promise<boolean> {
  try {
    await jsonFetch(`/api/incidents/${id}/unacknowledge`, { method: 'POST' });
    toast.success('Acknowledgement cleared.');
    invalidate('incidents');
    return true;
  } catch (error) {
    toastError(error, 'Failed to clear acknowledgement');
    return false;
  }
}

export async function runSelfBackup(): Promise<boolean> {
  try {
    const result = await jsonFetch<SelfBackupInfo & { ok: boolean }>('/api/system/backup', { method: 'POST' });
    toast.success(`Snapshot written: ${result.name}.`);
    invalidate('systemInfo');
    return true;
  } catch (error) {
    toastError(error, 'Failed to create ledger snapshot');
    return false;
  }
}

export async function importJsonExport(data: unknown, replace: boolean): Promise<JsonImportResult | null> {
  try {
    const result = await jsonFetch<JsonImportResult>(`/api/import/json${replace ? '?replace=true' : ''}`, { method: 'POST', body: JSON.stringify(data) });
    const total = Object.values(result.imported).reduce((sum, count) => sum + count, 0);
    toast.success(`Restored ${total} record(s).${result.heartbeatTokensRegenerated ? ` ${result.heartbeatTokensRegenerated} heartbeat token(s) regenerated — update the cron lines.` : ''}`);
    invalidate('hosts', 'services', 'checks', 'incidents', 'dependencies', 'recoveryPoints', 'backupArtifacts', 'blastRadius', 'candidates', 'summary', 'systemInfo');
    return result;
  } catch (error) {
    toastError(error, 'Failed to import JSON export');
    return null;
  }
}

export async function resolveIncident(id: number): Promise<boolean> {
  try {
    await jsonFetch(`/api/incidents/${id}/resolve`, { method: 'POST' });
    toast.success('Incident resolved.');
    invalidate('incidents', 'summary');
    return true;
  } catch (error) {
    toastError(error, 'Failed to resolve incident');
    return false;
  }
}

export async function acknowledgeIncident(id: number): Promise<boolean> {
  try {
    await jsonFetch(`/api/incidents/${id}/acknowledge`, { method: 'POST' });
    toast.success('Incident acknowledged.');
    invalidate('incidents');
    return true;
  } catch (error) {
    toastError(error, 'Failed to acknowledge incident');
    return false;
  }
}

export async function createMaintenanceWindow(input: { service_id: number | null; label: string; duration_minutes: number }): Promise<boolean> {
  try {
    await jsonFetch('/api/maintenance-windows', { method: 'POST', body: JSON.stringify(input) });
    toast.success('Maintenance window started.');
    invalidate('maintenanceWindows');
    return true;
  } catch (error) {
    toastError(error, 'Failed to create maintenance window');
    return false;
  }
}

export async function deleteMaintenanceWindow(id: number): Promise<boolean> {
  try {
    await jsonFetch(`/api/maintenance-windows/${id}`, { method: 'DELETE' });
    toast.success('Maintenance window ended.');
    invalidate('maintenanceWindows');
    return true;
  } catch (error) {
    toastError(error, 'Failed to delete maintenance window');
    return false;
  }
}

export async function syncDocker(): Promise<boolean> {
  try {
    const result = await jsonFetch<{ configured: boolean; errors: string[] }>('/api/docker/sync', { method: 'POST' });
    if (!result.configured) toast.info('Docker connector is not configured (set DOCKER_HOSTS).');
    else if (result.errors.length) toast.error(`Docker sync finished with warnings: ${result.errors.join('; ')}`);
    else toast.success('Docker sync finished.');
    invalidate('docker');
    return true;
  } catch (error) {
    toastError(error, 'Failed to sync Docker hosts');
    return false;
  }
}

export async function saveRecoveryPoint(form: RecoveryForm): Promise<boolean> {
  try {
    await jsonFetch('/api/recovery-points', { method: 'POST', body: JSON.stringify(recoveryPointPayload(form)) });
    toast.success('Recovery point saved.');
    invalidate('recoveryPoints');
    return true;
  } catch (error) {
    toastError(error, 'Failed to save recovery point');
    return false;
  }
}

export async function verifyRecoveryPoint(id: number): Promise<boolean> {
  try {
    await jsonFetch(`/api/recovery-points/${id}/verify`, { method: 'POST' });
    toast.success('Recovery point marked verified.');
    invalidate('recoveryPoints');
    return true;
  } catch (error) {
    toastError(error, 'Failed to verify recovery point');
    return false;
  }
}

export async function deleteRecoveryPoint(id: number): Promise<boolean> {
  try {
    await jsonFetch(`/api/recovery-points/${id}`, { method: 'DELETE' });
    toast.success('Recovery point deleted.');
    invalidate('recoveryPoints');
    return true;
  } catch (error) {
    toastError(error, 'Failed to delete recovery point');
    return false;
  }
}

export async function saveDependency(form: DependencyForm): Promise<boolean> {
  try {
    await jsonFetch('/api/dependencies', { method: 'POST', body: JSON.stringify(dependencyPayload(form)) });
    toast.success('Dependency added.');
    invalidate('dependencies', 'blastRadius');
    return true;
  } catch (error) {
    toastError(error, 'Failed to save dependency');
    return false;
  }
}

export async function deleteDependency(id: number): Promise<boolean> {
  try {
    await jsonFetch(`/api/dependencies/${id}`, { method: 'DELETE' });
    toast.success('Dependency removed.');
    invalidate('dependencies', 'blastRadius');
    return true;
  } catch (error) {
    toastError(error, 'Failed to delete dependency');
    return false;
  }
}

export async function previewStarterPack(): Promise<DependencyStarterPackResult | null> {
  try {
    return await jsonFetch<DependencyStarterPackResult>('/api/dependencies/starter-pack', { method: 'POST' });
  } catch (error) {
    toastError(error, 'Failed to preview dependency starter pack');
    return null;
  }
}

export async function applyStarterPack(): Promise<DependencyStarterPackResult | null> {
  try {
    const result = await jsonFetch<DependencyStarterPackResult>('/api/dependencies/starter-pack?apply=true', { method: 'POST' });
    toast.success(result.message);
    invalidate('dependencies', 'blastRadius');
    return result;
  } catch (error) {
    toastError(error, 'Failed to apply dependency starter pack');
    return null;
  }
}

export async function startDiscoveryScan(cidr: string, ports: string): Promise<boolean> {
  try {
    await jsonFetch('/api/discovery/scan', { method: 'POST', body: JSON.stringify({ cidr, ports }) });
    return true;
  } catch (error) {
    toastError(error, 'Failed to start discovery scan');
    return false;
  }
}

export async function fetchScanStatus(): Promise<ScanStatus | null> {
  try {
    return await jsonFetch<ScanStatus>('/api/discovery/scan/status');
  } catch {
    // Polling failure: leave the UI spinner running; the next tick retries.
    return null;
  }
}

export async function cancelDiscoveryScan(): Promise<ScanStatus | null> {
  try {
    return await jsonFetch<ScanStatus>('/api/discovery/scan/cancel', { method: 'POST' });
  } catch (error) {
    toastError(error, 'Failed to cancel discovery scan');
    return null;
  }
}

export async function saveCandidate(form: CandidateForm): Promise<boolean> {
  try {
    await jsonFetch('/api/discovery/candidates', { method: 'POST', body: JSON.stringify(form) });
    toast.success('Candidate saved.');
    invalidate('candidates');
    return true;
  } catch (error) {
    toastError(error, 'Failed to save discovery candidate');
    return false;
  }
}

export async function ignoreCandidate(id: number): Promise<boolean> {
  try {
    await jsonFetch(`/api/discovery/candidates/${id}/ignore`, { method: 'POST' });
    invalidate('candidates');
    return true;
  } catch (error) {
    toastError(error, 'Failed to ignore candidate');
    return false;
  }
}

export async function importCandidate(id: number, name: string, kind: string): Promise<Host | null> {
  try {
    const host = await jsonFetch<Host>(`/api/discovery/candidates/${id}/import-device`, { method: 'POST', body: JSON.stringify({ name, kind }) });
    toast.success(`Imported "${host.name}" into inventory.`);
    invalidate('candidates', 'hosts', 'summary');
    return host;
  } catch (error) {
    toastError(error, 'Failed to import candidate');
    return null;
  }
}

export async function previewImport(csv: string): Promise<ImportPreview | null> {
  try {
    return await jsonFetch<ImportPreview>('/api/import/preview', { method: 'POST', body: JSON.stringify({ csv }) });
  } catch (error) {
    toastError(error, 'Failed to preview import');
    return null;
  }
}

export async function importInventory(csv: string): Promise<{ devices: number; services: number; checksCreated: number; warnings: string[] } | null> {
  try {
    const result = await jsonFetch<{ devices: number; services: number; checksCreated: number; warnings: string[] }>('/api/import/inventory', { method: 'POST', body: JSON.stringify({ csv }) });
    toast.success(`Imported ${result.devices} device(s) and ${result.services} service(s).`);
    invalidate('hosts', 'services', 'checks', 'summary');
    return result;
  } catch (error) {
    toastError(error, 'Failed to import inventory');
    return null;
  }
}

export async function syncPbsArtifacts(): Promise<boolean> {
  try {
    const result = await jsonFetch<{ ok: boolean; synced: number; message?: string; errors?: string[] }>('/api/backup-sources/sync-proxmox', { method: 'POST' });
    if (result.ok) toast.success(result.message ?? `Synced ${result.synced} PBS artifact(s).`);
    else toast.error(`PBS sync needs attention: ${(result.errors ?? []).join('; ')}`);
    invalidate('backupArtifacts', 'proxmox', 'recoveryPoints');
    return result.ok;
  } catch (error) {
    toastError(error, 'Failed to sync PBS artifacts');
    return false;
  }
}

export async function sendTestNotification(): Promise<NotificationTestResult | null> {
  try {
    return await jsonFetch<NotificationTestResult>('/api/notifications/test', { method: 'POST' });
  } catch (error) {
    toastError(error, 'Failed to send test notification');
    return null;
  }
}

export async function verifyDnsPlan(records: Array<{ hostname: string; expectedIp: string }>): Promise<DnsVerifyResult[] | null> {
  try {
    const result = await jsonFetch<{ checked: number; results: DnsVerifyResult[] }>('/api/dns/verify', {
      method: 'POST',
      body: JSON.stringify({ records })
    });
    return result.results;
  } catch (error) {
    toastError(error, 'Failed to verify DNS plan');
    return null;
  }
}

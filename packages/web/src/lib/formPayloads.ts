import type { emptyCheck, emptyDependency, emptyHost, emptyRecoveryPoint, emptyService } from '../state/initialForms.js';

type HostForm = typeof emptyHost;
type ServiceForm = typeof emptyService;
type CheckForm = typeof emptyCheck;
type RecoveryPointForm = typeof emptyRecoveryPoint;
type DependencyForm = typeof emptyDependency;

export function hostPayload(form: HostForm) {
  return {
    ...form,
    parent_host_id: form.parent_host_id ? Number(form.parent_host_id) : null,
    proxmox_vmid: form.proxmox_vmid ? Number(form.proxmox_vmid) : null
  };
}

export function servicePayload(form: ServiceForm) {
  return {
    ...form,
    host_id: form.host_id ? Number(form.host_id) : null,
    port: form.port ? Number(form.port) : null,
    target_port: form.target_port ? Number(form.target_port) : null
  };
}

export function checkPayload(form: CheckForm) {
  return {
    ...form,
    service_id: Number(form.service_id),
    interval_seconds: Number(form.interval_seconds),
    enabled: form.enabled
  };
}

export function recoveryPointPayload(form: RecoveryPointForm) {
  return {
    ...form,
    service_id: form.service_id ? Number(form.service_id) : null,
    review_after_days: Number(form.review_after_days) || 30
  };
}

export function dependencyPayload(form: DependencyForm) {
  return {
    ...form,
    service_id: Number(form.service_id),
    depends_on_service_id: Number(form.depends_on_service_id)
  };
}

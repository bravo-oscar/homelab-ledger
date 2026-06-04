import { describe, expect, it } from 'vitest';
import { emptyCheck, emptyDependency, emptyHost, emptyRecoveryPoint, emptyService } from '../state/initialForms.js';
import { checkPayload, dependencyPayload, hostPayload, recoveryPointPayload, servicePayload } from './formPayloads.js';

describe('formPayloads', () => {
  it('normalizes host parent IDs', () => {
    expect(hostPayload({ ...emptyHost, parent_host_id: '' }).parent_host_id).toBeNull();
    expect(hostPayload({ ...emptyHost, parent_host_id: '42' }).parent_host_id).toBe(42);
  });

  it('normalizes service host and port fields', () => {
    expect(servicePayload({ ...emptyService, host_id: '', port: '', target_port: '' })).toMatchObject({ host_id: null, port: null, target_port: null });
    expect(servicePayload({ ...emptyService, host_id: '1', port: '443', target_port: '8443' })).toMatchObject({ host_id: 1, port: 443, target_port: 8443 });
  });

  it('normalizes check fields', () => {
    expect(checkPayload({ ...emptyCheck, service_id: '7', interval_seconds: '60', enabled: false })).toMatchObject({ service_id: 7, interval_seconds: 60, enabled: false });
  });

  it('normalizes recovery point fields with default review window', () => {
    expect(recoveryPointPayload({ ...emptyRecoveryPoint, service_id: '', review_after_days: '' })).toMatchObject({ service_id: null, review_after_days: 30 });
    expect(recoveryPointPayload({ ...emptyRecoveryPoint, service_id: '8', review_after_days: '14' })).toMatchObject({ service_id: 8, review_after_days: 14 });
  });

  it('normalizes dependency IDs', () => {
    expect(dependencyPayload({ ...emptyDependency, service_id: '1', depends_on_service_id: '2' })).toMatchObject({ service_id: 1, depends_on_service_id: 2 });
  });
});

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type PfsenseModule = typeof import('./pfsenseClient.js');

const tempDirs: string[] = [];
let mod: PfsenseModule;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hl-pfsense-test-'));
  tempDirs.push(dir);
  vi.resetModules();
  process.env.HOMELAB_LEDGER_DB = join(dir, 'test.sqlite');
  mod = await import('./pfsenseClient.js');
});

afterEach(async () => {
  while (tempDirs.length) await rm(tempDirs.pop()!, { recursive: true, force: true });
});

describe('buildPfsenseUrl', () => {
  it('appends the path to a bare base URL', () => {
    expect(mod.buildPfsenseUrl('https://fw.lan', '/api/v2/status/system').href).toBe('https://fw.lan/api/v2/status/system');
  });
  it('does not double the API prefix when the base already includes one', () => {
    expect(mod.buildPfsenseUrl('https://fw.lan/api/v2', '/api/v2/status/system').href).toBe('https://fw.lan/api/v2/status/system');
  });
  it('replaces a cross-version API prefix instead of nesting it', () => {
    expect(mod.buildPfsenseUrl('https://fw.lan/api/v1/', '/api/v2/status/gateway').href).toBe('https://fw.lan/api/v2/status/gateway');
  });
});

describe('parseUptimeSeconds', () => {
  it('parses the human "Days Hours Minutes Seconds" string', () => {
    expect(mod.parseUptimeSeconds('188 Days 04 Hours 52 Minutes 09 Seconds')).toBe(188 * 86400 + 4 * 3600 + 52 * 60 + 9);
  });
  it('accepts raw numbers and bare numeric strings as seconds', () => {
    expect(mod.parseUptimeSeconds(1_623_847)).toBe(1_623_847);
    expect(mod.parseUptimeSeconds('1623847')).toBe(1_623_847);
  });
  it('returns null for empty or non-uptime text', () => {
    expect(mod.parseUptimeSeconds('')).toBeNull();
    expect(mod.parseUptimeSeconds('unknown')).toBeNull();
    expect(mod.parseUptimeSeconds(null)).toBeNull();
  });
});

describe('resultAsArray', () => {
  it('returns [] for a failed fetch', () => {
    expect(mod.resultAsArray({ ok: false, error: 'boom' })).toEqual([]);
  });
  it('passes arrays through and unwraps an items/rows/results envelope', () => {
    expect(mod.resultAsArray({ ok: true, data: [{ a: 1 }] })).toEqual([{ a: 1 }]);
    expect(mod.resultAsArray({ ok: true, data: { items: [{ b: 2 }] } })).toEqual([{ b: 2 }]);
  });
  it('maps an object keyed by id into an array, preserving the key as id/name', () => {
    const rows = mod.resultAsArray<{ id: string; name: string; status?: string }>({ ok: true, data: { wan: { status: 'up' }, lan: { status: 'up' } } });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ id: 'wan', name: 'wan', status: 'up' });
  });
});

describe('normalizeInterface', () => {
  it('reads across the field-name variants pfSense versions use', () => {
    const iface = mod.normalizeInterface({ descr: 'WAN', status: 'up', hwif: 'igb0', macaddr: '00:11:22:33:44:55', mtu: 1500, bytes_in: '1024', outbytespass: 2048 });
    expect(iface.name).toBe('WAN');
    expect(iface.hardware).toBe('igb0');
    expect(iface.macAddress).toBe('00:11:22:33:44:55');
    expect(iface.mtu).toBe(1500);
    expect(iface.inBytes).toBe(1024);
    expect(iface.outBytes).toBe(2048);
  });
  it('falls back to sane defaults when fields are missing', () => {
    const iface = mod.normalizeInterface({});
    expect(iface.name).toBe('interface');
    expect(iface.status).toBe('unknown');
    expect(iface.inBytes).toBeNull();
  });
});

describe('normalizeSystem and normalizeGateway', () => {
  it('derives usage numbers and uptime from mixed field names', () => {
    const system = mod.normalizeSystem({ cpu: '12', memory_usage: 48, uptime: '1 Days 00 Hours 00 Minutes 00 Seconds' });
    expect(system.cpuUsage).toBe(12);
    expect(system.memUsage).toBe(48);
    expect(system.uptimeSeconds).toBe(86400);
  });
  it('normalizes gateway status and loss', () => {
    const gateway = mod.normalizeGateway({ name: 'WAN_DHCP', status: 'online', loss: '0', delay: 4.2 });
    expect(gateway.name).toBe('WAN_DHCP');
    expect(gateway.status).toBe('online');
    expect(gateway.lossPercent).toBe(0);
    expect(gateway.delayMs).toBe(4.2);
  });
});

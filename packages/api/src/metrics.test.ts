import { describe, expect, it } from 'vitest';
import { normalizeNodeSeries } from './proxmoxClient.js';
import { buildPfsenseUrl, normalizeGateway, normalizeInterface, normalizeSystem, parseUptimeSeconds, resultAsArray } from './pfsenseClient.js';

describe('normalizeNodeSeries', () => {
  it('splits RRD rows into parallel series and a memory fraction', () => {
    const series = normalizeNodeSeries([
      { time: 100, cpu: 0.1, memtotal: 1000, memused: 250, netin: 10, netout: 5, loadavg: 0.4 },
      { time: 160, cpu: 0.6, memtotal: 1000, memused: 750, netin: 20, netout: 8, loadavg: 0.9 }
    ]);
    expect(series.time).toEqual([100, 160]);
    expect(series.cpu).toEqual([0.1, 0.6]);
    expect(series.mem).toEqual([0.25, 0.75]);
    expect(series.latest).toEqual({ cpu: 0.6, mem: 0.75, netin: 20, netout: 8, loadavg: 0.9 });
  });

  it('keeps gaps as null and reports the last defined value as latest', () => {
    const series = normalizeNodeSeries([
      { time: 100, cpu: 0.5, memtotal: 100, memused: 40 },
      { time: 160, cpu: null, memtotal: 0, memused: 0 }
    ]);
    expect(series.cpu).toEqual([0.5, null]);
    expect(series.mem).toEqual([0.4, null]);
    expect(series.latest.cpu).toBe(0.5);
  });

  it('returns empty series for no rows', () => {
    const series = normalizeNodeSeries([]);
    expect(series.cpu).toEqual([]);
    expect(series.latest.cpu).toBeNull();
  });
});

describe('pfSense normalizers', () => {
  it('builds pfSense URLs without duplicating API prefixes', () => {
    expect(buildPfsenseUrl('https://pfsense.local:10443', '/api/v2/status/interfaces').toString()).toBe('https://pfsense.local:10443/api/v2/status/interfaces');
    expect(buildPfsenseUrl('https://pfsense.local:10443/api/v2', '/api/v2/status/interfaces').toString()).toBe('https://pfsense.local:10443/api/v2/status/interfaces');
    expect(buildPfsenseUrl('https://pfsense.local:10443/api/v2', '/api/v1/status/interface').toString()).toBe('https://pfsense.local:10443/api/v1/status/interface');
  });

  it('reads system resource fields with fallbacks', () => {
    const system = normalizeSystem({ cpu_usage: 23, mem_usage: 41, uptime: 99999, cpu_load_avg: ['0.1', '0.2', '0.3'] });
    expect(system.cpuUsage).toBe(23);
    expect(system.memUsage).toBe(41);
    expect(system.uptimeSeconds).toBe(99999);
    expect(system.loadAvg).toEqual([0.1, 0.2, 0.3]);
  });

  it('parses the real pfSense human uptime string and keeps the raw text', () => {
    const system = normalizeSystem({ temp_c: 57, uptime: '188 Days 04 Hours 52 Minutes 09 Seconds' });
    expect(system.tempC).toBe(57);
    expect(system.uptimeText).toBe('188 Days 04 Hours 52 Minutes 09 Seconds');
    expect(system.uptimeSeconds).toBe(188 * 86400 + 4 * 3600 + 52 * 60 + 9);
  });

  it('normalizes gateway health', () => {
    const gateway = normalizeGateway({ name: 'WAN_DHCP', status: 'online', delay: 12.5, loss: 0, monitorip: '8.8.8.8' });
    expect(gateway).toMatchObject({ name: 'WAN_DHCP', status: 'online', delayMs: 12.5, lossPercent: 0, monitor: '8.8.8.8' });
  });

  it('normalizes interface counters with key fallbacks', () => {
    const iface = normalizeInterface({ descr: 'WAN', status: 'up', hwif: 'igb0', ipaddr: '192.168.1.1', media: '1000baseT', inbytes: 1234, outbytes: 5678, inpkts: 90, outpkts: 80, inerrs: 2, outerrs: 1, collisions: 3 });
    expect(iface).toMatchObject({ name: 'WAN', status: 'up', hardware: 'igb0', ipv4: '192.168.1.1', media: '1000baseT', inBytes: 1234, outBytes: 5678, inPackets: 90, outPackets: 80, inErrors: 2, outErrors: 1, collisions: 3 });
  });

  it('accepts object-keyed pfSense collections', () => {
    const rows = resultAsArray({ ok: true, data: { wan: { descr: 'WAN', status: 'up' }, lan: { descr: 'LAN', status: 'up' } } });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ id: 'wan', name: 'wan', descr: 'WAN' });
  });

  it('accepts wrapped pfSense collections', () => {
    const rows = resultAsArray({ ok: true, data: { items: [{ name: 'WAN_DHCP' }] } });
    expect(rows).toEqual([{ name: 'WAN_DHCP' }]);
  });
});

describe('parseUptimeSeconds', () => {
  it('handles human strings, bare seconds, numbers, and junk', () => {
    expect(parseUptimeSeconds('2 Days 03 Hours')).toBe(2 * 86400 + 3 * 3600);
    expect(parseUptimeSeconds('45 Minutes 30 Seconds')).toBe(45 * 60 + 30);
    expect(parseUptimeSeconds('1623847')).toBe(1623847);
    expect(parseUptimeSeconds(99999)).toBe(99999);
    expect(parseUptimeSeconds('')).toBeNull();
    expect(parseUptimeSeconds('unknown')).toBeNull();
    expect(parseUptimeSeconds(null)).toBeNull();
  });
});

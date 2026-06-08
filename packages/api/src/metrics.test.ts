import { describe, expect, it } from 'vitest';
import { normalizeNodeSeries } from './proxmoxClient.js';
import { normalizeGateway, normalizeInterface, normalizeSystem } from './pfsenseClient.js';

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
  it('reads system resource fields with fallbacks', () => {
    const system = normalizeSystem({ cpu_usage: 23, mem_usage: 41, uptime: 99999, cpu_load_avg: ['0.1', '0.2', '0.3'] });
    expect(system.cpuUsage).toBe(23);
    expect(system.memUsage).toBe(41);
    expect(system.uptimeSeconds).toBe(99999);
    expect(system.loadAvg).toEqual([0.1, 0.2, 0.3]);
  });

  it('normalizes gateway health', () => {
    const gateway = normalizeGateway({ name: 'WAN_DHCP', status: 'online', delay: 12.5, loss: 0, monitorip: '8.8.8.8' });
    expect(gateway).toMatchObject({ name: 'WAN_DHCP', status: 'online', delayMs: 12.5, lossPercent: 0, monitor: '8.8.8.8' });
  });

  it('normalizes interface counters with key fallbacks', () => {
    const iface = normalizeInterface({ descr: 'WAN', status: 'up', inbytes: 1234, outbytes: 5678 });
    expect(iface).toMatchObject({ name: 'WAN', status: 'up', inBytes: 1234, outBytes: 5678 });
  });
});

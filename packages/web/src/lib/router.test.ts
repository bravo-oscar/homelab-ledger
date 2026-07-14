import { describe, expect, it } from 'vitest';
import { defaultRoute, parseRoute, routeToUrl } from './router.js';

function roundTrip(route: typeof defaultRoute) {
  const url = routeToUrl(route);
  const [path, query = ''] = url.split('?');
  return { url, parsed: parseRoute(path, query) };
}

describe('route codec', () => {
  it('renders the dashboard as / and omits defaults everywhere', () => {
    expect(routeToUrl(defaultRoute)).toBe('/');
    expect(routeToUrl({ ...defaultRoute, view: 'incidents' })).toBe('/incidents');
    expect(routeToUrl({ ...defaultRoute, view: 'inventory' })).toBe('/inventory');
  });

  it('round-trips inventory selection and filters', () => {
    const { url, parsed } = roundTrip({ ...defaultRoute, view: 'inventory', serviceId: 12, search: 'plex', statusFilter: 'down', criticalityFilter: 'high-critical' });
    expect(url).toBe('/inventory/service/12?q=plex&status=down&crit=high-critical');
    expect(parsed.view).toBe('inventory');
    expect(parsed.serviceId).toBe(12);
    expect(parsed.search).toBe('plex');
    expect(parsed.statusFilter).toBe('down');
    expect(parsed.criticalityFilter).toBe('high-critical');
  });

  it('round-trips a host selection', () => {
    const { url, parsed } = roundTrip({ ...defaultRoute, view: 'inventory', hostId: 5 });
    expect(url).toBe('/inventory/host/5');
    expect(parsed.hostId).toBe(5);
    expect(parsed.serviceId).toBeNull();
  });

  it('round-trips incident filters and monitoring edits', () => {
    expect(roundTrip({ ...defaultRoute, view: 'incidents', incidentFilter: 'resolved' }).parsed.incidentFilter).toBe('resolved');
    expect(roundTrip({ ...defaultRoute, view: 'monitoring', editCheckId: 7 }).parsed.editCheckId).toBe(7);
  });

  it('round-trips admin edit and seeded-new deep links', () => {
    const edit = roundTrip({ ...defaultRoute, view: 'admin', editServiceId: 12 });
    expect(edit.url).toBe('/admin?service=12');
    expect(edit.parsed.editServiceId).toBe(12);

    const seeded = roundTrip({ ...defaultRoute, view: 'admin', newKind: 'service', seedHostId: 5, seedPort: 443 });
    expect(seeded.url).toBe('/admin?new=service&host=5&port=443');
    expect(seeded.parsed.newKind).toBe('service');
    expect(seeded.parsed.seedHostId).toBe(5);
    expect(seeded.parsed.seedPort).toBe(443);
    expect(seeded.parsed.editHostId).toBeNull();
  });

  it('falls back to the dashboard for unknown paths and garbage ids', () => {
    expect(parseRoute('/nonsense', '').view).toBe('dashboard');
    expect(parseRoute('/inventory/host/banana', '').hostId).toBeNull();
    expect(parseRoute('/incidents', 'filter=bogus').incidentFilter).toBe('open');
  });
});

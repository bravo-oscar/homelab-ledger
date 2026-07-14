import { useSyncExternalStore } from 'react';
import type { ActiveView } from '../types.js';

// URL state for the whole app: view in the path, selection and filters in
// path/query. Everything here must survive a refresh and be shareable, so
// parse/build are pure and defaults are omitted from the URL.
export type AppRoute = {
  view: ActiveView;
  // Inventory selection + filters.
  hostId: number | null;
  serviceId: number | null;
  search: string;
  statusFilter: string;
  criticalityFilter: string;
  // Incidents.
  incidentFilter: string;
  // Admin (add/edit) deep links.
  editHostId: number | null;
  editServiceId: number | null;
  newKind: 'device' | 'service' | null;
  seedHostId: number | null;
  seedPort: number | null;
  // Monitoring.
  editCheckId: number | null;
};

export const defaultRoute: AppRoute = {
  view: 'dashboard',
  hostId: null,
  serviceId: null,
  search: '',
  statusFilter: 'all',
  criticalityFilter: 'all',
  incidentFilter: 'open',
  editHostId: null,
  editServiceId: null,
  newKind: null,
  seedHostId: null,
  seedPort: null,
  editCheckId: null
};

const VIEWS: ActiveView[] = ['dashboard', 'inventory', 'infrastructure', 'containers', 'metrics', 'monitoring', 'discovery', 'relationships', 'recovery', 'review', 'proxy', 'import', 'incidents', 'admin', 'audit'];

function numberOrNull(value: string | null): number | null {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function parseRoute(pathname: string, search: string): AppRoute {
  const route = { ...defaultRoute };
  const segments = pathname.split('/').filter(Boolean);
  const params = new URLSearchParams(search);

  const first = segments[0] ?? '';
  if (first && (VIEWS as string[]).includes(first)) route.view = first as ActiveView;

  if (route.view === 'inventory') {
    if (segments[1] === 'host') route.hostId = numberOrNull(segments[2] ?? null);
    if (segments[1] === 'service') route.serviceId = numberOrNull(segments[2] ?? null);
    route.search = params.get('q') ?? '';
    route.statusFilter = params.get('status') ?? 'all';
    route.criticalityFilter = params.get('crit') ?? 'all';
  }

  if (route.view === 'incidents') {
    const filter = params.get('filter');
    if (filter === 'resolved' || filter === 'all' || filter === 'open') route.incidentFilter = filter;
  }

  if (route.view === 'admin') {
    const newKind = params.get('new');
    if (newKind === 'device' || newKind === 'service') {
      route.newKind = newKind;
      route.seedHostId = numberOrNull(params.get('host'));
      route.seedPort = numberOrNull(params.get('port'));
    } else {
      route.editHostId = numberOrNull(params.get('host'));
      route.editServiceId = numberOrNull(params.get('service'));
    }
  }

  if (route.view === 'monitoring') route.editCheckId = numberOrNull(params.get('check'));

  return route;
}

export function routeToUrl(route: AppRoute): string {
  let path = route.view === 'dashboard' ? '/' : `/${route.view}`;
  const params = new URLSearchParams();

  if (route.view === 'inventory') {
    if (route.serviceId) path += `/service/${route.serviceId}`;
    else if (route.hostId) path += `/host/${route.hostId}`;
    if (route.search) params.set('q', route.search);
    if (route.statusFilter !== 'all') params.set('status', route.statusFilter);
    if (route.criticalityFilter !== 'all') params.set('crit', route.criticalityFilter);
  }

  if (route.view === 'incidents' && route.incidentFilter !== 'open') params.set('filter', route.incidentFilter);

  if (route.view === 'admin') {
    if (route.newKind) {
      params.set('new', route.newKind);
      if (route.seedHostId) params.set('host', String(route.seedHostId));
      if (route.seedPort) params.set('port', String(route.seedPort));
    } else if (route.editHostId) {
      params.set('host', String(route.editHostId));
    } else if (route.editServiceId) {
      params.set('service', String(route.editServiceId));
    }
  }

  if (route.view === 'monitoring' && route.editCheckId) params.set('check', String(route.editCheckId));

  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

// pushState does not fire popstate, so navigate() dispatches its own event to
// wake every useRoute() subscriber.
const NAVIGATE_EVENT = 'ledger:navigate';

let cached: { href: string; route: AppRoute } | null = null;

function currentRoute(): AppRoute {
  const href = window.location.pathname + window.location.search;
  if (!cached || cached.href !== href) cached = { href, route: parseRoute(window.location.pathname, window.location.search) };
  return cached.route;
}

export function navigate(route: AppRoute, options: { replace?: boolean } = {}) {
  const url = routeToUrl(route);
  if (url === window.location.pathname + window.location.search) return;
  window.history[options.replace ? 'replaceState' : 'pushState']({}, '', url);
  window.dispatchEvent(new Event(NAVIGATE_EVENT));
}

function subscribe(callback: () => void) {
  window.addEventListener('popstate', callback);
  window.addEventListener(NAVIGATE_EVENT, callback);
  return () => {
    window.removeEventListener('popstate', callback);
    window.removeEventListener(NAVIGATE_EVENT, callback);
  };
}

export function useRoute(): AppRoute {
  return useSyncExternalStore(subscribe, currentRoute);
}

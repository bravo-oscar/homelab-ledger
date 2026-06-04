import type { Service } from '../types.js';
import { proxyWarnings, serviceTarget, slugifyHostname } from './ledgerUi.js';

export type ProxyPlanItem = {
  service: Service;
  hostname: string;
  target: ReturnType<typeof serviceTarget>;
  warnings: string[];
};

export function buildProxyPlanItems(services: Service[], proxyDomain: string, onlyNeedsWork: boolean): ProxyPlanItem[] {
  const normalizedDomain = proxyDomain.replace(/^\*\.?/, '').trim() || 'local';
  return services
    .map(service => ({
      service,
      hostname: service.desired_hostname?.trim() || `${slugifyHostname(service.name)}.${normalizedDomain}`,
      target: serviceTarget(service),
      warnings: proxyWarnings(service)
    }))
    .filter(item => item.service.proxy_mode !== 'none' && (!onlyNeedsWork || item.warnings.length > 0 || item.service.url?.startsWith('http://') || !item.target));
}

export function buildCaddyPlan(items: ProxyPlanItem[]): string {
  return items
    .filter(item => item.target)
    .map(item => `${item.hostname} {\n  reverse_proxy ${item.target!.upstream}${item.target!.scheme === 'https' && item.service.tls_mode === 'upstream_self_signed' ? ` {\n    transport http {\n      tls_insecure_skip_verify\n    }\n  }` : ''}\n}`)
    .join('\n\n');
}

export function buildDnsPlan(items: ProxyPlanItem[], caddyTargetIp: string): string {
  return items.map(item => `${item.hostname}  A  ${caddyTargetIp || '<caddy-ip>'}`).join('\n');
}

import type { DnsVerifyResult, Service } from '../types.js';

type ProxyPlanItem = {
  service: Service;
  hostname: string;
  target: { upstream: string } | null;
  warnings: string[];
};

type ProxyDnsViewProps = {
  proxyDomain: string;
  caddyTargetIp: string;
  proxyOnlyNeedsWork: boolean;
  busy: string | null;
  copyStatus: string | null;
  caddyPlan: string;
  dnsPlan: string;
  dnsResults: DnsVerifyResult[];
  proxyPlanItems: ProxyPlanItem[];
  plainHttpCount: number;
  adminControls: boolean;
  onProxyDomainChange: (value: string) => void;
  onCaddyTargetIpChange: (value: string) => void;
  onProxyOnlyNeedsWorkChange: (value: boolean) => void;
  onCopyCaddyfile: () => void;
  onCopyDnsPlan: () => void;
  onVerifyDns: () => void;
  onShowService: (serviceId: number) => void;
  onEditService: (service: Service) => void;
};

export function ProxyDnsView({ proxyDomain, caddyTargetIp, proxyOnlyNeedsWork, busy, copyStatus, caddyPlan, dnsPlan, dnsResults, proxyPlanItems, plainHttpCount, adminControls, onProxyDomainChange, onCaddyTargetIpChange, onProxyOnlyNeedsWorkChange, onCopyCaddyfile, onCopyDnsPlan, onVerifyDns, onShowService, onEditService }: ProxyDnsViewProps) {
  const routable = proxyPlanItems.filter(item => item.target).length;
  const warningCount = proxyPlanItems.filter(item => item.warnings.length).length;
  const dnsOk = dnsResults.filter(result => result.status === 'ok').length;
  const dnsNeedsWork = dnsResults.filter(result => result.status !== 'ok').length;
  return <>
    <section className="gridTwo"><section className="panel form"><h2>Proxy / DNS Plan</h2><p className="muted">Preview-only for now. This turns inventory into clean hostnames, Caddy reverse-proxy blocks, and DNS records. Nothing is applied automatically.</p><div className="row"><input placeholder="Base domain" value={proxyDomain} onChange={event => onProxyDomainChange(event.target.value)} /><input placeholder="Caddy IP for DNS records" value={caddyTargetIp} onChange={event => onCaddyTargetIpChange(event.target.value)} /></div><label className="checkToggle"><input type="checkbox" checked={proxyOnlyNeedsWork} onChange={event => onProxyOnlyNeedsWorkChange(event.target.checked)} /> Show only services needing proxy/DNS attention</label><div className="formActions"><button type="button" className="secondary" onClick={onCopyCaddyfile}>Copy Caddyfile</button><button type="button" className="secondary" onClick={onCopyDnsPlan}>Copy DNS plan</button><button type="button" disabled={busy === 'verify-dns'} onClick={onVerifyDns}>{busy === 'verify-dns' ? 'Checking DNS...' : 'Verify DNS'}</button></div>{copyStatus && <p className="copyStatus">{copyStatus}</p>}</section><section className="panel"><div className="panelHeader"><h2>Plan Summary</h2><span>{proxyPlanItems.length} services</span></div><p className="muted">Golden path: DNS points clean names at Caddy. Caddy terminates trusted HTTPS and proxies to the weird internal IP/port.</p><div className="summaryCards"><article><span>Routable</span><strong>{routable}</strong><p>Services with enough target data to generate Caddy routes.</p></article><article><span>Warnings</span><strong>{warningCount}</strong><p>Routes needing review before apply.</p></article><article><span>Plain HTTP</span><strong>{plainHttpCount}</strong><p>Internal targets still reachable over plain HTTP.</p></article><article><span>DNS OK</span><strong>{dnsResults.length ? dnsOk : '-'}</strong><p>Verified names pointing at the expected Caddy IP.</p></article><article><span>DNS drift/missing</span><strong>{dnsResults.length ? dnsNeedsWork : '-'}</strong><p>Records to fix in Windows DNS or resolver overrides.</p></article><article><span>Mode</span><strong>preview</strong><p>No write automation. Copy, validate, reload manually.</p></article></div>{dnsResults.length > 0 && <div className="dnsResultList">{dnsResults.map(result => <div className="dnsResult" key={result.hostname}><span className={result.status === 'ok' ? 'transport https' : result.status === 'observed' ? 'transport pending' : result.status === 'drift' ? 'transport tlsWarn' : 'transport http'}>{result.status}</span><strong>{result.hostname}</strong><p>{result.addresses.length ? result.addresses.join(', ') : result.error || 'No A record found'}{result.expectedIp ? ` · expected ${result.expectedIp}` : ''}</p></div>)}</div>}</section></section>
    <section className="panel"><div className="panelHeader"><h2>Manual Apply Checklist</h2><span>safe order</span></div><div className="stepList"><div><strong>1. Copy DNS plan</strong><p>Add or update A records in Windows DNS so each hostname points at the Caddy IP.</p></div><div><strong>2. Copy Caddyfile</strong><p>Paste routes into the real Caddyfile or include file, then run format, validate, and reload on the Caddy host.</p></div><div><strong>3. Verify DNS</strong><p>Use Verify DNS here. Green means Ledger resolves the hostname to the expected Caddy IP.</p></div><div><strong>4. Test the clean URL</strong><p>Open the new hostname or run checks after DNS and Caddy both agree.</p></div></div></section>
    <section className="panel"><div className="panelHeader"><h2>Service Routes</h2><span>review before applying</span></div><div className="checkList">{proxyPlanItems.map(item => <article className="checkCard" key={item.service.id}><div><div className="cardTitle"><strong>{item.hostname}</strong><span className={item.target ? 'transport pending' : 'transport http'}>{item.target ? 'route planned' : 'needs target'}</span></div><span>{item.service.name} · {item.service.host_name || 'No device'} · {item.target?.upstream || 'No URL/port target'}</span>{item.warnings.length > 0 && <div className="serviceChips">{item.warnings.map(warning => <span className="transport tlsWarn" key={warning}>{warning}</span>)}</div>}</div><div className="manageActions"><button className="secondary small" onClick={() => onShowService(item.service.id)}>Open service</button>{adminControls && <button className="small" onClick={() => onEditService(item.service)}>Edit source</button>}</div></article>)}{proxyPlanItems.length === 0 && <div className="emptyState"><strong>No proxy/DNS work found.</strong><p>Turn off the filter to generate config for every service.</p></div>}</div></section>
    <section className="gridTwo"><section className="panel"><div className="panelHeader"><h2>Caddyfile Preview</h2><span>export only</span></div><pre className="configPreview">{caddyPlan || '# No routable services yet'}</pre></section><section className="panel"><div className="panelHeader"><h2>DNS Plan</h2><span>{proxyDomain}</span></div><pre className="configPreview">{dnsPlan || '# No DNS records yet'}</pre></section></section>
  </>;
}

import { Sparkline } from './Sparkline.js';
import { formatBytes, formatPercent, statusClass } from '../lib/ledgerUi.js';
import type { ProxmoxMetrics, PfsenseDashboard } from '../types.js';

const TIMEFRAMES = ['hour', 'day', 'week', 'month', 'year'];

type MetricsViewProps = {
  metrics: ProxmoxMetrics | null;
  pfsense: PfsenseDashboard | null;
  timeframe: string;
  autoRefresh: boolean;
  updatedAt: number | null;
  loading: boolean;
  onTimeframeChange: (timeframe: string) => void;
  onToggleAutoRefresh: () => void;
  onRefresh: () => void;
};

function formatRate(bytesPerSecond: number | null) {
  if (bytesPerSecond === null) return '-';
  return `${formatBytes(bytesPerSecond)}/s`;
}

function formatUptime(seconds: number | null) {
  if (!seconds || seconds <= 0) return '-';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  if (days > 0) return `${days}d ${hours}h`;
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${hours}h ${minutes}m`;
}

function Gauge({ label, fraction, display }: { label: string; fraction: number | null; display: string }) {
  const pct = fraction === null ? 0 : Math.max(0, Math.min(1, fraction)) * 100;
  const tone = pct >= 90 ? 'down' : pct >= 75 ? 'degraded' : 'healthy';
  return <div className="gauge"><div className="gaugeHead"><span>{label}</span><strong>{display}</strong></div><div className="gaugeTrack"><div className={`gaugeFill ${tone}`} style={{ width: `${pct}%` }} /></div></div>;
}

export function MetricsView({ metrics, pfsense, timeframe, autoRefresh, updatedAt, loading, onTimeframeChange, onToggleAutoRefresh, onRefresh }: MetricsViewProps) {
  const agoSeconds = updatedAt ? Math.max(0, Math.round((Date.now() - updatedAt) / 1000)) : null;
  return <>
    <section className="panel">
      <div className="panelHeader"><h2>Live Metrics</h2><span>{autoRefresh ? <span className="liveDot">live</span> : 'paused'}{agoSeconds !== null ? ` · updated ${agoSeconds}s ago` : ''}{loading ? ' · refreshing…' : ''}</span></div>
      <div className="metricsControls">
        <div className="timeframeTabs">{TIMEFRAMES.map(tf => <button key={tf} className={timeframe === tf ? 'activeTab small' : 'secondary small'} onClick={() => onTimeframeChange(tf)}>{tf}</button>)}</div>
        <div className="quickActions"><button className="secondary" onClick={onToggleAutoRefresh}>{autoRefresh ? 'Pause auto-refresh' : 'Resume auto-refresh'}</button><button className="secondary" onClick={onRefresh}>Refresh now</button></div>
      </div>
    </section>

    {metrics?.configured ? <section className="metricsGrid">{metrics.nodes.map(node => <section className="panel metricCard" key={node.node}>
      <div className="panelHeader"><h2>{node.node}</h2><span className={statusClass(node.status === 'online' ? 'healthy' : node.status)}>{node.status}</span></div>
      <Gauge label="CPU" fraction={node.series.latest.cpu} display={formatPercent(node.series.latest.cpu)} />
      <Sparkline values={node.series.cpu} domain={[0, 1]} color="#8dc8ff" />
      <Gauge label="Memory" fraction={node.series.latest.mem} display={formatPercent(node.series.latest.mem)} />
      <Sparkline values={node.series.mem} domain={[0, 1]} color="#79ffa8" />
      <div className="metricNetRow"><div><span className="muted">Net in</span><strong>{formatRate(node.series.latest.netin)}</strong><Sparkline values={node.series.netin} color="#9d8dff" height={28} /></div><div><span className="muted">Net out</span><strong>{formatRate(node.series.latest.netout)}</strong><Sparkline values={node.series.netout} color="#ffce64" height={28} /></div></div>
      <p className="muted">Load avg {node.series.latest.loadavg ?? '-'}</p>
      {node.error && <p className="checkMessage">{node.error}</p>}
    </section>)}{metrics.nodes.length === 0 && <p className="muted">No Proxmox nodes returned metrics.</p>}</section> : <section className="panel"><div className="panelHeader"><h2>Proxmox Metrics</h2><span>not configured</span></div><div className="emptyState"><strong>Proxmox metrics are waiting on connector env vars.</strong><p>Set PVE_API_URL and the API token in the Ledger service environment, then restart. Charts use Proxmox RRD history — no extra agent needed.</p></div></section>}

    {pfsense?.configured ? <section className="gridTwo">
      <section className="panel"><div className="panelHeader"><h2>pfSense System</h2><span>firewall</span></div>
        {pfsense.system ? <>
          <Gauge label="CPU" fraction={pfsense.system.cpuUsage === null ? null : pfsense.system.cpuUsage / 100} display={pfsense.system.cpuUsage === null ? '-' : `${Math.round(pfsense.system.cpuUsage)}%`} />
          <Gauge label="Memory" fraction={pfsense.system.memUsage === null ? null : pfsense.system.memUsage / 100} display={pfsense.system.memUsage === null ? '-' : `${Math.round(pfsense.system.memUsage)}%`} />
          {pfsense.system.diskUsage !== null && <Gauge label="Disk" fraction={pfsense.system.diskUsage / 100} display={`${Math.round(pfsense.system.diskUsage)}%`} />}
          <p className="muted">Uptime {pfsense.system.uptimeText ?? formatUptime(pfsense.system.uptimeSeconds)}{pfsense.system.tempC !== null ? ` · ${pfsense.system.tempC}°C` : ''}{pfsense.system.loadAvg ? ` · load ${pfsense.system.loadAvg.join(', ')}` : ''}</p>
        </> : <p className="muted">No system data returned.</p>}
        <div className="checkList">{pfsense.gateways.map(gateway => <article className="checkCard" key={gateway.name}><div><div className="cardTitle"><strong>{gateway.name}</strong><span className={statusClass(gateway.status === 'online' ? 'healthy' : gateway.status === 'down' ? 'down' : 'degraded')}>{gateway.status}</span></div><span>{gateway.monitor ? `monitor ${gateway.monitor} · ` : ''}delay {gateway.delayMs ?? '-'}ms · loss {gateway.lossPercent ?? '-'}%</span></div></article>)}{pfsense.gateways.length === 0 && <p className="muted">No gateways reported.</p>}</div>
      </section>
      <section className="panel"><div className="panelHeader"><h2>pfSense Interfaces</h2><span>{pfsense.interfaces.length} total</span></div><div className="checkList">{pfsense.interfaces.map(iface => <article className="checkCard" key={iface.name}><div><div className="cardTitle"><strong>{iface.name}</strong><span className={statusClass(iface.status === 'up' ? 'healthy' : iface.status === 'down' ? 'down' : 'degraded')}>{iface.status}</span></div><span>in {formatBytes(iface.inBytes)} · out {formatBytes(iface.outBytes)}{(iface.inErrors || iface.outErrors) ? ` · errors ${(iface.inErrors ?? 0) + (iface.outErrors ?? 0)}` : ''}</span></div></article>)}{pfsense.interfaces.length === 0 && <p className="muted">No interfaces reported.</p>}</div></section>
    </section> : <section className="panel"><div className="panelHeader"><h2>pfSense</h2><span>not configured</span></div><div className="emptyState"><strong>pfSense connector is waiting on the RESTful API package.</strong><p>Install pfSense-pkg-RESTful_API, issue an API key, then set PFSENSE_API_URL and PFSENSE_API_KEY in the Ledger service environment and restart.</p></div></section>}

    {(metrics?.errors?.length || pfsense?.errors?.length) ? <section className="panel"><div className="panelHeader"><h2>Connector Warnings</h2></div><div className="warningBox">{[...(metrics?.errors ?? []), ...(pfsense?.errors ?? [])].map(error => <p key={error}>{error}</p>)}</div></section> : null}
  </>;
}

import type { Summary } from '../types.js';

type DashboardMetricsProps = {
  summary: Summary | null;
  onOpenInventory: () => void;
  onOpenServices: () => void;
  onOpenCritical: () => void;
  onOpenIncidents: () => void;
};

function Metric({ label, value, hint, onClick }: { label: string; value: string | number; hint?: string; onClick?: () => void }) {
  return <button className="metric clickable" onClick={onClick}><span>{label}</span><strong>{value}</strong>{hint && <em>{hint}</em>}</button>;
}

export function DashboardMetrics({ summary, onOpenInventory, onOpenServices, onOpenCritical, onOpenIncidents }: DashboardMetricsProps) {
  return <section className="cards">
    <Metric label="Devices" value={summary?.hosts.count ?? '...'} hint="Open inventory" onClick={onOpenInventory} />
    <Metric label="Services" value={summary?.services.count ?? '...'} hint="Open services" onClick={onOpenServices} />
    <Metric label="Critical services" value={summary?.critical.count ?? '...'} hint="Open critical/high" onClick={onOpenCritical} />
    <Metric label="Open incidents" value={summary?.openIncidents.count ?? '...'} hint="Open tickets" onClick={onOpenIncidents} />
  </section>;
}

import { statusClass } from '../lib/ledgerUi.js';

export type DashboardRiskItem = {
  level: string;
  text: string;
  serviceId: number;
  action: string;
  target?: 'service' | 'recovery' | 'discovery';
};

type DashboardRiskRadarProps = {
  items: DashboardRiskItem[];
  onOpenRisk: (item: DashboardRiskItem) => void;
};

export function DashboardRiskRadar({ items, onOpenRisk }: DashboardRiskRadarProps) {
  return <section className="panel">
    <div className="panelHeader"><h2>Risk Radar</h2><span>{items.length} visible</span></div>
    {items.length > 0 ? <div className="riskList">
      {items.map((item, index) => <button key={`${item.text}-${index}`} className="riskItem clickable" onClick={() => onOpenRisk(item)}><span className={statusClass(item.level)}>{item.level}</span><strong>{item.text}</strong><em>{item.action}</em></button>)}
    </div> : <p className="muted">No obvious risks from current data. Suspiciously tidy.</p>}
  </section>;
}

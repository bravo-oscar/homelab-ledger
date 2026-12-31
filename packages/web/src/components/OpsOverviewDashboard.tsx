import { statusClass } from '../lib/ledgerUi.js';
import type { OpsOverview } from '../lib/opsOverview.js';

type OpsOverviewDashboardProps = {
  overview: OpsOverview;
  onOpenInfrastructure: () => void;
  onOpenRecovery: () => void;
  onOpenIncidents: () => void;
  onOpenProxy: () => void;
  onRefresh: () => void;
  // The Action Plan now owns "what needs attention", so the dashboard hides
  // this panel's duplicate urgent list; other callers keep it.
  showUrgent?: boolean;
};

export function OpsOverviewDashboard({ overview, onOpenInfrastructure, onOpenRecovery, onOpenIncidents, onOpenProxy, onRefresh, showUrgent = true }: OpsOverviewDashboardProps) {
  return <section className="panel opsOverviewPanel">
    <div className="opsHero">
      <div><span className={statusClass(overview.posture)}>{overview.posture}</span><h2>{overview.headline}</h2><p>{overview.summary}</p></div>
      <div className="opsHeroActions"><button className="secondary small" onClick={onRefresh}>Refresh</button><button className="secondary small" onClick={onOpenInfrastructure}>Infrastructure</button><button className="secondary small" onClick={onOpenProxy}>Routes</button><button className="secondary small" onClick={onOpenRecovery}>Recovery</button><button className="secondary small" onClick={onOpenIncidents}>Incidents</button></div>
    </div>
    {showUrgent && overview.urgent.length > 0 && <div className="warningBox opsUrgent"><strong>Needs eyes</strong>{overview.urgent.map(item => <p key={item}>{item}</p>)}</div>}
    <div className="opsSectionGrid">
      {overview.sections.map(section => <article className="opsSection" key={section.title}>
        <div className="panelHeader"><div><h3>{section.title}</h3><span>{section.subtitle}</span></div></div>
        <div className="opsTileGrid">{section.tiles.map(tile => <div className="opsTile" key={tile.label}><div className="cardTitle"><strong>{tile.label}</strong><span className={statusClass(tile.status)}>{tile.value}</span></div><p>{tile.detail}</p></div>)}</div>
      </article>)}
    </div>
  </section>;
}

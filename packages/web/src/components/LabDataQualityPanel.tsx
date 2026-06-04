import { statusClass } from '../lib/ledgerUi.js';
import type { LabQualityReport } from '../lib/labQuality.js';

type LabDataQualityPanelProps = {
  report: LabQualityReport;
  adminControls: boolean;
  onOpenImport: () => void;
  onOpenDiscovery: () => void;
  onOpenReview: () => void;
  onOpenRecovery: () => void;
};

export function LabDataQualityPanel({ report, adminControls, onOpenImport, onOpenDiscovery, onOpenReview, onOpenRecovery }: LabDataQualityPanelProps) {
  return <section className="panel">
    <div className="panelHeader"><h2>Lab Data Quality</h2><span>{report.score}% · {report.label}</span></div>
    <p className="muted">How ready this ledger is for real operational decisions. Use this as tonight's fill-in punch list.</p>
    <div className="qualityGrid">
      {report.items.map(item => <article className="qualityCard" key={item.label}>
        <div className="cardTitle"><strong>{item.label}</strong><span className={statusClass(item.status)}>{item.value}</span></div>
        <p>{item.detail}</p>
      </article>)}
    </div>
    <div className="operatorBrief qualityBrief">
      <div><strong>Next data moves</strong>{report.nextSteps.length > 0 ? report.nextSteps.map(step => <p key={step}>{step}</p>) : <p>Looks ready for deeper validation. Start tuning real services and runbooks.</p>}</div>
      <div className="briefActions">
        {adminControls && <button className="secondary small" onClick={onOpenImport}>Bulk import</button>}
        {adminControls && <button className="secondary small" onClick={onOpenDiscovery}>Discovery</button>}
        <button className="secondary small" onClick={onOpenReview}>Review queue</button>
        <button className="secondary small" onClick={onOpenRecovery}>Recovery</button>
      </div>
    </div>
  </section>;
}

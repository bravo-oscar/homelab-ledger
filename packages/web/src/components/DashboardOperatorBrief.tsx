type DashboardOperatorBriefProps = {
  adminControls: boolean;
  openIncidents: number;
  downServices: number;
  staleRecoveryPoints: number;
  unconfiguredServices: number;
  proxyPlanItems: number;
  onOpenIncidents: () => void;
  onShowDownServices: () => void;
  onOpenRecovery: () => void;
  onOpenReview: () => void;
  onOpenProxy: () => void;
};

export function DashboardOperatorBrief({ adminControls, openIncidents, downServices, staleRecoveryPoints, unconfiguredServices, proxyPlanItems, onOpenIncidents, onShowDownServices, onOpenRecovery, onOpenReview, onOpenProxy }: DashboardOperatorBriefProps) {
  return <section className="panel">
    <div className="panelHeader"><h2>Operator Brief</h2><span>{adminControls ? 'admin controls visible' : 'read-first mode'}</span></div>
    <div className="quickActions">
      <button className="secondary" onClick={onOpenIncidents}>{openIncidents} open incidents</button>
      <button className="secondary" onClick={onShowDownServices}>{downServices} down services</button>
      <button className="secondary" onClick={onOpenRecovery}>{staleRecoveryPoints} recovery items need review</button>
      <button className="secondary" onClick={onOpenReview}>{unconfiguredServices} services need configuration</button>
      <button className="secondary" onClick={onOpenProxy}>{proxyPlanItems} proxy/DNS items</button>
    </div>
    <p className="muted">Operator mode keeps the ledger readable. Flip on Admin controls only when you need to change inventory, imports, checks, or relationships.</p>
  </section>;
}

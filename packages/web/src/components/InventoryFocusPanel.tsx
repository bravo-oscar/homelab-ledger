import { statusClass } from '../lib/ledgerUi.js';
import type { DownstreamImpact, RestoreOrder } from '../lib/dependencyImpact.js';
import type { CheckResult, Dependency, Host, Service } from '../types.js';

type InventoryFocusPanelProps = {
  selectedHost: Host | null;
  selectedService: Service | null;
  selectedDependsOn: Dependency[];
  selectedDependents: Dependency[];
  downstreamImpact?: DownstreamImpact;
  restoreOrder?: RestoreOrder;
  history?: CheckResult[];
  adminControls: boolean;
  onLoadHistory: (serviceId: number) => void;
  onEditService: (service: Service) => void;
  onShowService: (serviceId: number) => void;
};

export function InventoryFocusPanel({ selectedHost, selectedService, selectedDependsOn, selectedDependents, downstreamImpact, restoreOrder, history, adminControls, onLoadHistory, onEditService, onShowService }: InventoryFocusPanelProps) {
  return <section className="panel focusPanel">
    <div className="panelHeader"><h2>{selectedService ? selectedService.name : selectedHost?.name}</h2><span>Focused view</span></div>
    {selectedHost && <p className="muted">{selectedHost.kind} · {selectedHost.hostname || selectedHost.ip_address || 'no address'} · {selectedHost.criticality}{selectedHost.parent_host_name ? ` · runs on ${selectedHost.parent_host_name}` : ''}</p>}
    {selectedService && <div className="focusActions"><button onClick={() => onLoadHistory(selectedService.id)}>Load check history</button>{adminControls && <button className="secondary" onClick={() => onEditService(selectedService)}>Edit service</button>}{selectedService.url && <a className="buttonLink secondaryLink" href={selectedService.url} target="_blank" rel="noreferrer">Open URL</a>}</div>}
    {selectedService?.last_check_message && <p className="checkMessage">{selectedService.last_check_message}</p>}
    {selectedService && <div className="dependencyContext"><div><strong>Depends on</strong>{selectedDependsOn.length ? selectedDependsOn.map(dep => <button key={dep.id} className="inlineLink" onClick={() => onShowService(dep.depends_on_service_id)}>{dep.depends_on_service_name}</button>) : <span className="muted">No upstream dependencies mapped.</span>}</div><div><strong>Impacts</strong>{selectedDependents.length ? selectedDependents.map(dep => <button key={dep.id} className="inlineLink" onClick={() => onShowService(dep.service_id)}>{dep.service_name}</button>) : <span className="muted">No downstream dependents mapped.</span>}</div></div>}
    {selectedService && downstreamImpact && downstreamImpact.affectedCount > 0 && <p className="blastHint"><strong>If this dies:</strong> {downstreamImpact.affectedCount} downstream service{downstreamImpact.affectedCount === 1 ? '' : 's'} may follow — {downstreamImpact.affectedServices.join(', ')}</p>}
    {selectedService && restoreOrder && restoreOrder.steps.length > 1 && <div className="restoreOrder"><strong>Restore order</strong>{restoreOrder.hasCycle && <span className="muted"> — dependency cycle detected, order is best-effort</span>}<ol className="restoreSteps">{restoreOrder.steps.map((step, index) => <li key={step.service_id}><span className="restoreIndex">{index + 1}</span><button className="inlineLink" onClick={() => onShowService(step.service_id)}>{step.service_name}</button><span className={statusClass(step.readiness === 'ready' ? 'available' : step.readiness === 'missing' ? 'failed' : 'stale')}>{step.readiness}</span><p>{step.detail}</p></li>)}</ol></div>}
    {selectedService && history?.length ? <ol className="historyList">{history.map(result => <li key={result.id}><span className={statusClass(result.status)}>{result.status}</span><span>{result.checked_at}</span><span>{result.latency_ms ?? '-'}ms</span><p>{result.message}</p></li>)}</ol> : selectedService ? <p className="muted">Click Load check history for recent probe details.</p> : null}
  </section>;
}

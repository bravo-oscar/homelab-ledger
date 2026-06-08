import type { FormEvent } from 'react';
import { DependencyGraph } from './DependencyGraph.js';
import { statusClass } from '../lib/ledgerUi.js';
import type { BlastRadius, Dependency, DependencyStarterPackResult, Service } from '../types.js';

type DependencyFormState = { service_id: string; depends_on_service_id: string; notes: string };

type RelationshipsViewProps = {
  adminControls: boolean;
  services: Service[];
  dependencies: Dependency[];
  blastRadius: BlastRadius[];
  selectedServiceId: number | null;
  dependencyForm: DependencyFormState;
  busy: string | null;
  onDependencyFormChange: (form: DependencyFormState) => void;
  onSaveDependency: (event: FormEvent) => void;
  onShowService: (serviceId: number) => void;
  onDeleteDependency: (dependencyId: number) => void;
  starterPackResult: DependencyStarterPackResult | null;
  onPreviewStarterPack: () => void;
  onApplyStarterPack: () => void;
};

export function RelationshipsView({ adminControls, services, dependencies, blastRadius, selectedServiceId, dependencyForm, busy, onDependencyFormChange, onSaveDependency, onShowService, onDeleteDependency, starterPackResult, onPreviewStarterPack, onApplyStarterPack }: RelationshipsViewProps) {
  return <>
    <DependencyGraph services={services} dependencies={dependencies} selectedServiceId={selectedServiceId} onShowService={onShowService} />
    {adminControls && <section className="gridTwo"><form className="panel form" onSubmit={onSaveDependency}><h2>Add Service Dependency</h2><select value={dependencyForm.service_id} onChange={event => onDependencyFormChange({ ...dependencyForm, service_id: event.target.value })} required><option value="">Service</option>{services.map(service => <option key={service.id} value={service.id}>{service.name}</option>)}</select><select value={dependencyForm.depends_on_service_id} onChange={event => onDependencyFormChange({ ...dependencyForm, depends_on_service_id: event.target.value })} required><option value="">Depends on</option>{services.filter(service => String(service.id) !== dependencyForm.service_id).map(service => <option key={service.id} value={service.id}>{service.name}</option>)}</select><textarea placeholder="Notes, e.g. needs DNS, NAS storage, reverse proxy" value={dependencyForm.notes} onChange={event => onDependencyFormChange({ ...dependencyForm, notes: event.target.value })} /><button disabled={busy === 'save-dependency'}>{busy === 'save-dependency' ? 'Saving...' : 'Add relationship'}</button></form><section className="panel"><div className="panelHeader"><h2>Blast Radius</h2><span>{blastRadius.length} roots</span></div><p className="muted">If one of these services breaks, these are the downstream services that may catch fire next.</p><div className="blastList">{blastRadius.map(item => <button key={item.service_id} className="blastItem clickable" onClick={() => onShowService(item.service_id)}><span className={statusClass(item.service_status)}>{item.service_status}</span><strong>{item.service_name}</strong><em>{item.affected_count} affected</em><p>{item.affected_services || 'No named dependents'}</p></button>)}{blastRadius.length === 0 && <p className="muted">No dependency blast radius yet. Add dependencies to map failure chains.</p>}</div></section><section className="panel"><div className="panelHeader"><h2>Starter Pack</h2><span>{starterPackResult?.candidates.length ?? 0} candidate(s)</span></div><p className="muted">Preview inferred core dependencies for Proxmox, PBS, Caddy, NAS, and app routes. Apply is idempotent.</p><div className="quickActions"><button className="secondary" disabled={busy === 'dependency-starter-preview'} onClick={onPreviewStarterPack}>{busy === 'dependency-starter-preview' ? 'Previewing...' : 'Preview starter pack'}</button><button disabled={busy === 'dependency-starter-apply'} onClick={onApplyStarterPack}>{busy === 'dependency-starter-apply' ? 'Applying...' : 'Apply starter pack'}</button></div>{starterPackResult && <div className="checkList">{starterPackResult.candidates.slice(0, 8).map(item => <article className="checkCard" key={`${item.service_id}-${item.depends_on_service_id}`}><div><div className="cardTitle"><strong>{item.service_name}</strong><span className="transport pending">depends on</span><strong>{item.depends_on_service_name}</strong></div><p className="checkMessage">{item.notes}</p></div></article>)}{starterPackResult.candidates.length === 0 && <p className="muted">No new starter dependencies found.</p>}</div>}</section></section>}
    <section className="panel"><div className="panelHeader"><h2>Service Dependencies</h2><span>{dependencies.length} total</span></div><div className="checkList">{dependencies.map(dep => <article className="checkCard" key={dep.id}><div><div className="cardTitle"><strong>{dep.service_name}</strong><span className="transport pending">depends on</span><strong>{dep.depends_on_service_name}</strong></div>{dep.notes && <p className="checkMessage">{dep.notes}</p>}</div>{adminControls && <div className="manageActions"><button className="danger small" disabled={busy === `dependency-${dep.id}`} onClick={() => onDeleteDependency(dep.id)}>Remove</button></div>}</article>)}{dependencies.length === 0 && <p className="muted">No service dependencies yet. Turn on Admin controls to map dependency chains.</p>}</div></section>
  </>;
}

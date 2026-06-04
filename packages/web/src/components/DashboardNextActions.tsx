import { statusClass } from '../lib/ledgerUi.js';

export type DashboardNextAction = {
  level: string;
  title: string;
  detail: string;
  action: string;
  onClick: () => void;
};

type DashboardNextActionsProps = {
  actions: DashboardNextAction[];
};

export function DashboardNextActions({ actions }: DashboardNextActionsProps) {
  return <section className="panel">
    <div className="panelHeader"><h2>Next Best Actions</h2><span>{actions.length ? 'prioritized' : 'clear'}</span></div>
    {actions.length > 0 ? <div className="actionList">
      {actions.map(item => <button key={item.title} className="actionCard clickable" onClick={item.onClick}><span className={statusClass(item.level)}>{item.level}</span><strong>{item.title}</strong><p>{item.detail}</p><em>{item.action}</em></button>)}
    </div> : <div className="emptyState"><strong>No urgent next action.</strong><p>Run checks, import more inventory, or use Proxy / DNS to keep polishing routes.</p></div>}
  </section>;
}

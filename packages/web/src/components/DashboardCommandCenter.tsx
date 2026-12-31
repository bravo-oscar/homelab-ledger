import { statusClass } from '../lib/ledgerUi.js';
import type { CommandPlanItem } from '../lib/commandPlan.js';

type DashboardCommandCenterProps = {
  items: CommandPlanItem[];
  onOpenItem: (item: CommandPlanItem) => void;
};

export function DashboardCommandCenter({ items, onOpenItem }: DashboardCommandCenterProps) {
  const top = items[0];
  return <section className="panel commandCenter">
    <div className="panelHeader"><h2>Action Plan</h2><span>{items.length ? `${items.length} ranked by urgency` : 'all clear'}</span></div>
    {top ? <div className="commandHero"><div><span className={statusClass(top.level)}>{top.level}</span><h3>{top.title}</h3><p>{top.impact}</p><strong>{top.evidence}</strong></div><button onClick={() => onOpenItem(top)}>Start here</button></div> : <div className="emptyState"><strong>Nothing needs attention.</strong><p>The cockpit has nothing obvious to yell about. Suspicious, but nice.</p></div>}
    {items.length > 1 && <div className="commandList">{items.slice(1).map(item => <button type="button" className="commandItem clickable" key={item.id} onClick={() => onOpenItem(item)}><span className="commandItemMain"><span className={statusClass(item.level)}>{item.lane}</span><strong>{item.title}</strong><span className="commandItemEvidence">{item.evidence}</span></span><em>{item.nextStep}</em></button>)}</div>}
  </section>;
}

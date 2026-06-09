import { statusClass } from '../lib/ledgerUi.js';
import type { CommandPlanItem } from '../lib/commandPlan.js';

type DashboardCommandCenterProps = {
  items: CommandPlanItem[];
  onOpenItem: (item: CommandPlanItem) => void;
};

export function DashboardCommandCenter({ items, onOpenItem }: DashboardCommandCenterProps) {
  const top = items[0];
  return <section className="panel commandCenter">
    <div className="panelHeader"><h2>Command Plan</h2><span>{items.length ? 'ranked by urgency' : 'clear'}</span></div>
    {top ? <div className="commandHero"><div><span className={statusClass(top.level)}>{top.level}</span><h3>{top.title}</h3><p>{top.impact}</p><strong>{top.evidence}</strong></div><button onClick={() => onOpenItem(top)}>Start here</button></div> : <div className="emptyState"><strong>No command-plan items.</strong><p>The cockpit has nothing obvious to yell about. Suspicious, but nice.</p></div>}
    {items.length > 0 && <div className="commandList">{items.map(item => <button className="commandItem clickable" key={item.id} onClick={() => onOpenItem(item)}><div><span className={statusClass(item.level)}>{item.lane}</span><strong>{item.title}</strong><p>{item.evidence}</p></div><em>{item.nextStep}</em></button>)}</div>}
  </section>;
}

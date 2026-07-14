import type { ActiveView } from '../types.js';

type NavItem = { view: ActiveView; label: string; icon: string; admin?: true };

type SideNavProps = {
  activeView: ActiveView;
  adminControls: boolean;
  navCollapsed: boolean;
  onToggleCollapsed: () => void;
  onNavigate: (view: ActiveView) => void;
};

const navGroups: Array<{ label: string; items: NavItem[] }> = [
  { label: 'Overview', items: [{ view: 'dashboard', label: 'Dashboard', icon: '⌂' }, { view: 'infrastructure', label: 'Infrastructure', icon: '▣' }, { view: 'containers', label: 'Containers', icon: '❒' }, { view: 'metrics', label: 'Metrics', icon: '∿' }, { view: 'review', label: 'Review Queue', icon: '◇' }, { view: 'incidents', label: 'Incidents', icon: '!' }] },
  { label: 'Inventory', items: [{ view: 'inventory', label: 'Devices & Services', icon: '▦' }, { view: 'admin', label: 'Add / Edit', icon: '+', admin: true }, { view: 'import', label: 'Bulk Import', icon: '⇪', admin: true }, { view: 'discovery', label: 'Discovery', icon: '⌕', admin: true }] },
  { label: 'Operations', items: [{ view: 'monitoring', label: 'Monitoring', icon: '◉' }, { view: 'proxy', label: 'Proxy / DNS', icon: '⇥' }, { view: 'relationships', label: 'Relationships', icon: '⇄' }, { view: 'recovery', label: 'Recovery', icon: '↺' }, { view: 'audit', label: 'Audit Log', icon: '≡', admin: true }] }
];

export function SideNav({ activeView, adminControls, navCollapsed, onToggleCollapsed, onNavigate }: SideNavProps) {
  return <aside className="sideNav" aria-label="Primary navigation">
    <div className="sideBrand"><div><strong>Ledger</strong><span>HomeOps</span></div><button className="navToggle" type="button" aria-label={navCollapsed ? 'Expand navigation' : 'Collapse navigation'} onClick={onToggleCollapsed}>{navCollapsed ? '›' : '‹'}</button></div>
    {navGroups.map(group => <div className="navGroup" key={group.label}>
      <span className="navGroupLabel">{group.label}</span>
      {group.items.filter(item => adminControls || !item.admin).map(item => <button key={item.view} className={activeView === item.view ? 'navItem activeNavItem' : 'navItem'} title={item.label} aria-current={activeView === item.view ? 'page' : undefined} onClick={() => onNavigate(item.view)}><span className="navIcon" aria-hidden="true">{item.icon}</span><span className="navText">{item.label}</span></button>)}
    </div>)}
  </aside>;
}

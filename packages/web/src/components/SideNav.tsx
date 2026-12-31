import type { ActiveView } from '../types.js';
import { Icon, type IconName } from './Icon.js';

type NavItem = { view: ActiveView; label: string; icon: IconName; admin?: true };

type SideNavProps = {
  activeView: ActiveView;
  adminControls: boolean;
  navCollapsed: boolean;
  mobileOpen: boolean;
  onToggleCollapsed: () => void;
  onToggleMobile: () => void;
  onCloseMobile: () => void;
  onNavigate: (view: ActiveView) => void;
};

const navGroups: Array<{ label: string; items: NavItem[] }> = [
  { label: 'Overview', items: [{ view: 'dashboard', label: 'Dashboard', icon: 'dashboard' }, { view: 'infrastructure', label: 'Infrastructure', icon: 'infrastructure' }, { view: 'containers', label: 'Containers', icon: 'containers' }, { view: 'metrics', label: 'Metrics', icon: 'metrics' }, { view: 'review', label: 'Review Queue', icon: 'review' }, { view: 'incidents', label: 'Incidents', icon: 'incidents' }] },
  { label: 'Inventory', items: [{ view: 'inventory', label: 'Devices & Services', icon: 'inventory' }, { view: 'admin', label: 'Add / Edit', icon: 'add', admin: true }, { view: 'import', label: 'Bulk Import', icon: 'import', admin: true }, { view: 'discovery', label: 'Discovery', icon: 'discovery', admin: true }] },
  { label: 'Operations', items: [{ view: 'monitoring', label: 'Monitoring', icon: 'monitoring' }, { view: 'proxy', label: 'Proxy / DNS', icon: 'proxy' }, { view: 'relationships', label: 'Relationships', icon: 'relationships' }, { view: 'recovery', label: 'Recovery', icon: 'recovery' }, { view: 'audit', label: 'Audit Log', icon: 'audit', admin: true }] }
];

export function SideNav({ activeView, adminControls, navCollapsed, mobileOpen, onToggleCollapsed, onToggleMobile, onCloseMobile, onNavigate }: SideNavProps) {
  function navigateAndClose(view: ActiveView) {
    onNavigate(view);
    onCloseMobile();
  }
  return <>
    <button className="navMobileToggle" type="button" aria-label="Open navigation menu" aria-expanded={mobileOpen} onClick={onToggleMobile}><Icon name="menu" size={20} /></button>
    <div className={mobileOpen ? 'navBackdrop open' : 'navBackdrop'} onClick={onCloseMobile} aria-hidden="true" />
    <aside className={mobileOpen ? 'sideNav mobileOpen' : 'sideNav'} aria-label="Primary navigation">
      <div className="sideBrand">
        <div><strong>Ledger</strong><span>HomeOps</span></div>
        <button className="navToggle" type="button" aria-label={navCollapsed ? 'Expand navigation' : 'Collapse navigation'} onClick={onToggleCollapsed}><Icon name={navCollapsed ? 'chevronRight' : 'chevronLeft'} size={16} /></button>
        <button className="navMobileClose" type="button" aria-label="Close navigation menu" onClick={onCloseMobile}><Icon name="close" size={18} /></button>
      </div>
      {navGroups.map(group => <div className="navGroup" key={group.label}>
        <span className="navGroupLabel">{group.label}</span>
        {group.items.filter(item => adminControls || !item.admin).map(item => <button key={item.view} className={activeView === item.view ? 'navItem activeNavItem' : 'navItem'} title={item.label} aria-current={activeView === item.view ? 'page' : undefined} onClick={() => navigateAndClose(item.view)}><span className="navIcon">{<Icon name={item.icon} />}</span><span className="navText">{item.label}</span></button>)}
      </div>)}
    </aside>
  </>;
}

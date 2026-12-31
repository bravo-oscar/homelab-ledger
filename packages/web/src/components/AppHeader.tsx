import { apiUrl } from '../lib/api.js';
import { Icon } from './Icon.js';

const THEME_ICON = { dark: 'moon', light: 'sun', system: 'auto' } as const;
const THEME_NEXT = { dark: 'light', light: 'system', system: 'dark' } as const;

type AppHeaderProps = {
  adminControls: boolean;
  running: boolean;
  syncBusy: boolean;
  dataUpdatedAt: number | null;
  version: string | null;
  compact: boolean;
  themeLabel: string;
  onCycleTheme: () => void;
  onToggleAdminControls: () => void;
  onRunChecks: () => void;
  onSyncChecks: () => void;
};

// Full hero on the dashboard; a compact bar everywhere else so content
// starts above the fold.
export function AppHeader({ adminControls, running, syncBusy, dataUpdatedAt, version, compact, themeLabel, onCycleTheme, onToggleAdminControls, onRunChecks, onSyncChecks }: AppHeaderProps) {
  return <header className={compact ? 'hero compactHero' : 'hero'}>
    <div>
      <p className="eyebrow">Local-first HomeOps</p>
      <h1>Homelab Ledger</h1>
      <p className="subtitle">Inventory, health, backups, incidents, and runbooks for the kingdom.</p>
    </div>
    <div className="actions">
      {(dataUpdatedAt || version) && <span className="dataStamp">{version ? `v${version}` : ''}{version && dataUpdatedAt ? ' · ' : ''}{dataUpdatedAt ? `Data as of ${new Date(dataUpdatedAt).toLocaleTimeString()}` : ''}</span>}
      <button className="ghost paletteTrigger" onClick={() => window.dispatchEvent(new Event('palette:open'))} title="Search and jump (⌘K / Ctrl-K)" aria-label="Open command palette"><Icon name="search" size={15} /><span className="paletteTriggerText">Search</span><kbd>⌘K</kbd></button>
      <button className="ghost iconButton" onClick={onCycleTheme} title={`Theme: ${themeLabel} — switch to ${THEME_NEXT[themeLabel as keyof typeof THEME_NEXT] ?? 'light'}`} aria-label={`Color theme: ${themeLabel}. Click to switch.`}><Icon name={THEME_ICON[themeLabel as keyof typeof THEME_ICON] ?? 'moon'} size={17} /></button>
      <button className={adminControls ? 'activeTab' : 'secondary'} onClick={onToggleAdminControls}>{adminControls ? 'Admin controls on' : 'Operator mode'}</button>
      <button onClick={onRunChecks} disabled={running}><Icon name="refresh" size={15} />{running ? 'Checking…' : 'Run checks'}</button>
      {adminControls && <button className="secondary" onClick={onSyncChecks} disabled={syncBusy}>{syncBusy ? 'Syncing…' : 'Sync checks'}</button>}
      <a className="buttonLink secondary" href={apiUrl('/api/export')}><Icon name="export" size={15} />Export</a>
    </div>
  </header>;
}

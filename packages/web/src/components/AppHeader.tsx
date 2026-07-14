import { apiUrl } from '../lib/api.js';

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
      <button className="secondary" onClick={onCycleTheme} title="Cycle color theme (dark → light → system)">Theme: {themeLabel}</button>
      <button className={adminControls ? 'activeTab' : 'secondary'} onClick={onToggleAdminControls}>{adminControls ? 'Admin controls on' : 'Operator mode'}</button>
      <button onClick={onRunChecks} disabled={running}>{running ? 'Checking...' : 'Run checks'}</button>
      {adminControls && <button className="secondary" onClick={onSyncChecks} disabled={syncBusy}>{syncBusy ? 'Syncing...' : 'Sync checks'}</button>}
      <a className="buttonLink" href={apiUrl('/api/export')}>Export JSON</a>
    </div>
  </header>;
}

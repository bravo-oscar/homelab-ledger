import { apiUrl } from '../lib/api.js';

type AppHeaderProps = {
  adminControls: boolean;
  running: boolean;
  syncBusy: boolean;
  dataUpdatedAt: number | null;
  onToggleAdminControls: () => void;
  onRunChecks: () => void;
  onSyncChecks: () => void;
};

export function AppHeader({ adminControls, running, syncBusy, dataUpdatedAt, onToggleAdminControls, onRunChecks, onSyncChecks }: AppHeaderProps) {
  return <header className="hero">
    <div>
      <p className="eyebrow">Local-first HomeOps</p>
      <h1>Homelab Ledger</h1>
      <p className="subtitle">Inventory, health, backups, incidents, and runbooks for the kingdom.</p>
    </div>
    <div className="actions">
      {dataUpdatedAt && <span className="dataStamp">Data as of {new Date(dataUpdatedAt).toLocaleTimeString()}</span>}
      <button className={adminControls ? 'activeTab' : 'secondary'} onClick={onToggleAdminControls}>{adminControls ? 'Admin controls on' : 'Operator mode'}</button>
      <button onClick={onRunChecks} disabled={running}>{running ? 'Checking...' : 'Run checks'}</button>
      {adminControls && <button className="secondary" onClick={onSyncChecks} disabled={syncBusy}>{syncBusy ? 'Syncing...' : 'Sync checks'}</button>}
      <a className="buttonLink" href={apiUrl('/api/export')}>Export JSON</a>
    </div>
  </header>;
}

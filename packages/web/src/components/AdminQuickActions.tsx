type AdminQuickActionsProps = {
  onAddDevice: () => void;
  onAddService: () => void;
  onBulkImport: () => void;
  onRunDiscovery: () => void;
  onMapDependencies: () => void;
  onAddRecoveryPoint: () => void;
};

export function AdminQuickActions({ onAddDevice, onAddService, onBulkImport, onRunDiscovery, onMapDependencies, onAddRecoveryPoint }: AdminQuickActionsProps) {
  return <section className="panel">
    <div className="panelHeader"><h2>Admin Quick Actions</h2><span>common moves</span></div>
    <div className="quickActions">
      <button onClick={onAddDevice}>Add device</button>
      <button className="secondary" onClick={onAddService}>Add service</button>
      <button className="secondary" onClick={onBulkImport}>Bulk import</button>
      <button className="secondary" onClick={onRunDiscovery}>Run discovery</button>
      <button className="secondary" onClick={onMapDependencies}>Map dependencies</button>
      <button className="secondary" onClick={onAddRecoveryPoint}>Add recovery point</button>
    </div>
  </section>;
}

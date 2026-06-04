type InventoryToolbarProps = {
  search: string;
  statusFilter: string;
  criticalityFilter: string;
  adminControls: boolean;
  filtersActive: boolean;
  onSearchChange: (value: string) => void;
  onStatusFilterChange: (value: string) => void;
  onCriticalityFilterChange: (value: string) => void;
  onAddDevice: () => void;
  onAddService: () => void;
  onClearFilters: () => void;
};

export function InventoryToolbar({ search, statusFilter, criticalityFilter, adminControls, filtersActive, onSearchChange, onStatusFilterChange, onCriticalityFilterChange, onAddDevice, onAddService, onClearFilters }: InventoryToolbarProps) {
  return <section className="panel toolbar">
    <input placeholder="Search devices, services, notes..." value={search} onChange={event => onSearchChange(event.target.value)} />
    <select value={statusFilter} onChange={event => onStatusFilterChange(event.target.value)}><option value="all">All statuses</option><option value="healthy">Healthy</option><option value="degraded">Degraded</option><option value="down">Down</option><option value="unknown">Unknown</option></select>
    <select value={criticalityFilter} onChange={event => onCriticalityFilterChange(event.target.value)}><option value="all">All criticalities</option><option value="critical">Critical</option><option value="high">High</option><option value="high-critical">High + critical</option><option value="normal">Normal</option><option value="low">Low</option></select>
    <div className="toolbarActions">
      {adminControls && <button type="button" className="secondary" onClick={onAddDevice}>Add device</button>}
      {adminControls && <button type="button" className="secondary" onClick={onAddService}>Add service</button>}
      {filtersActive && <button type="button" className="secondary" onClick={onClearFilters}>Clear filters</button>}
    </div>
  </section>;
}

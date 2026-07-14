import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IncidentsView } from './IncidentsView.js';
import type { Incident } from '../types.js';

afterEach(cleanup);

const incident: Incident = {
  id: 7,
  service_id: 1,
  service_name: 'Plex',
  title: 'Plex is down',
  severity: 'critical',
  status: 'open',
  opened_at: '2026-07-13 00:00:00',
  notes: 'Opened automatically from health check.'
};

function renderView(overrides: Partial<Parameters<typeof IncidentsView>[0]> = {}) {
  const handlers = {
    onIncidentFilterChange: vi.fn(),
    onResolveIncident: vi.fn(),
    onAcknowledgeIncident: vi.fn(),
    onCreateMaintenanceWindow: vi.fn(),
    onDeleteMaintenanceWindow: vi.fn()
  };
  render(<IncidentsView
    incidents={[incident]}
    visibleIncidents={[incident]}
    incidentFilter="open"
    adminControls={true}
    blastRadius={[]}
    services={[]}
    maintenanceWindows={[]}
    busy={null}
    {...handlers}
    {...overrides}
  />);
  return handlers;
}

describe('IncidentsView', () => {
  it('renders open incidents with their ticket id and severity', () => {
    renderView();
    expect(screen.getByText('Plex is down')).toBeTruthy();
    expect(screen.getByText('HL-0007')).toBeTruthy();
    expect(screen.getByText('critical')).toBeTruthy();
  });

  it('wires resolve and acknowledge actions to the incident id', () => {
    const handlers = renderView();
    fireEvent.click(screen.getByText('Resolve ticket'));
    expect(handlers.onResolveIncident).toHaveBeenCalledWith(7);
    fireEvent.click(screen.getByText('Acknowledge'));
    expect(handlers.onAcknowledgeIncident).toHaveBeenCalledWith(7);
  });

  it('hides admin actions in operator mode', () => {
    renderView({ adminControls: false });
    expect(screen.queryByText('Resolve ticket')).toBeNull();
    expect(screen.queryByText('Acknowledge')).toBeNull();
  });
});

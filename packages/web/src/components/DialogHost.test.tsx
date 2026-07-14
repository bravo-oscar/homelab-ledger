import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DialogHost } from './DialogHost.js';
import { confirmDialog, promptDialog, resetDialogsForTests } from '../lib/dialogs.js';

afterEach(() => {
  cleanup();
  resetDialogsForTests();
});

describe('DialogHost', () => {
  it('resolves confirm dialogs true on confirm and false on cancel', async () => {
    render(<DialogHost />);

    let first: Promise<boolean> | null = null;
    act(() => { first = confirmDialog({ title: 'Delete device?', message: 'Blast radius: 3 services.', confirmLabel: 'Delete', danger: true }); });
    expect(screen.getByText('Delete device?')).toBeTruthy();
    expect(screen.getByText('Blast radius: 3 services.')).toBeTruthy();
    fireEvent.click(screen.getByText('Delete'));
    await expect(first!).resolves.toBe(true);

    let second: Promise<boolean> | null = null;
    act(() => { second = confirmDialog({ title: 'Resolve incident?' }); });
    fireEvent.click(screen.getByText('Cancel'));
    await expect(second!).resolves.toBe(false);
  });

  it('resolves prompt dialogs with the entered text', async () => {
    render(<DialogHost />);

    let promise: Promise<string | null> | null = null;
    act(() => { promise = promptDialog({ title: 'Device name?', defaultValue: 'nas', confirmLabel: 'Import' }); });
    const input = screen.getByRole('textbox', { name: 'Device name?' }) as HTMLInputElement;
    expect(input.value).toBe('nas');
    fireEvent.change(input, { target: { value: 'nas-01' } });
    fireEvent.click(screen.getByText('Import'));
    await expect(promise!).resolves.toBe('nas-01');
  });
});

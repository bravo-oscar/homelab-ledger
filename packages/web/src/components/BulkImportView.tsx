import { useState, type ChangeEvent, type FormEvent } from 'react';
import { apiUrl } from '../lib/api.js';
import { confirmDialog } from '../lib/dialogs.js';
import { toast, toastError } from '../lib/toast.js';
import { importInventory, importJsonExport, previewImport } from '../state/actions.js';
import { importHint } from '../state/initialForms.js';
import type { ImportPreview } from '../types.js';

type ParsedSnapshot = { fileName: string; data: Record<string, unknown>; counts: Array<[string, number]> };

const SNAPSHOT_KEYS = ['hosts', 'services', 'checks', 'dependencies', 'incidents', 'recoveryPoints', 'backupSources', 'backupArtifacts', 'discoveryCandidates'];

// Owns the CSV import flow end to end; preview stays mandatory before import.
export function BulkImportView() {
  const [importCsv, setImportCsv] = useState('');
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);
  const [importResult, setImportResult] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<ParsedSnapshot | null>(null);
  const [replaceExisting, setReplaceExisting] = useState(false);

  async function loadSnapshotFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setSnapshot(null);
    try {
      const parsed = JSON.parse(await file.text()) as Record<string, unknown>;
      if (parsed?.schemaVersion !== 1) {
        toast.error('Not a Homelab Ledger export (missing schemaVersion 1).');
        return;
      }
      const counts = SNAPSHOT_KEYS
        .map(key => [key, Array.isArray(parsed[key]) ? (parsed[key] as unknown[]).length : 0] as [string, number])
        .filter(([, count]) => count > 0);
      setSnapshot({ fileName: file.name, data: parsed, counts });
    } catch (error) {
      toastError(error, 'Could not read the JSON export');
    }
  }

  async function handleRestore(event: FormEvent) {
    event.preventDefault();
    if (!snapshot) return;
    const confirmed = await confirmDialog({
      title: replaceExisting ? 'Replace this ledger with the snapshot?' : 'Restore snapshot?',
      message: `${snapshot.fileName}\n${snapshot.counts.map(([key, count]) => `${count} ${key}`).join(', ')}${replaceExisting ? '\n\nAll current inventory, checks, incidents, and recovery data will be wiped first.' : '\n\nOnly works while the ledger is empty; tick "replace" to wipe first.'}\nHeartbeat ping tokens are regenerated — cron lines must be updated afterwards.`,
      confirmLabel: replaceExisting ? 'Wipe and restore' : 'Restore',
      danger: replaceExisting
    });
    if (!confirmed) return;
    setBusy('restore-json');
    const result = await importJsonExport(snapshot.data, replaceExisting);
    setBusy(null);
    if (result) {
      setSnapshot(null);
      setReplaceExisting(false);
    }
  }

  async function loadFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy('read-import-file');
    setImportResult(null);
    setImportPreview(null);
    try {
      setImportCsv(await file.text());
    } catch (error) {
      toastError(error, 'Failed to read CSV file');
    } finally {
      setBusy(null);
    }
  }

  async function handlePreview() {
    setBusy('preview-import');
    setImportResult(null);
    const preview = await previewImport(importCsv);
    setBusy(null);
    if (preview) setImportPreview(preview);
  }

  async function handleImport(event: FormEvent) {
    event.preventDefault();
    if (!importPreview) return;
    setBusy('import');
    const result = await importInventory(importCsv);
    setBusy(null);
    if (result) {
      setImportResult(`Imported/updated ${result.devices} devices and ${result.services} services. Created ${result.checksCreated} checks.${result.warnings.length ? ` Warnings: ${result.warnings.join('; ')}` : ''}`);
      setImportPreview(null);
    }
  }

  function changeCsv(value: string) {
    setImportCsv(value);
    setImportPreview(null);
    setImportResult(null);
  }

  return <><section className="gridTwo"><form className="panel form" onSubmit={handleImport}><h2>Bulk Import</h2><p className="muted">{importHint}</p><label className="fileDrop"><span>Upload completed CSV</span><input type="file" accept=".csv,text/csv" onChange={event => void loadFile(event)} /></label>{importCsv.trim() && <p className="checkMessage">CSV loaded: {importCsv.split(/\r?\n/).filter(Boolean).length - 1} data row(s). Preview before importing.</p>}<div className="formActions"><a className="buttonLink secondaryLink" href={apiUrl('/api/import/template.csv')}>Download CSV template</a><button type="button" className="secondary" disabled={busy === 'preview-import' || !importCsv.trim()} onClick={() => void handlePreview()}>{busy === 'preview-import' ? 'Previewing...' : 'Preview CSV'}</button><button disabled={busy === 'import' || !importCsv.trim() || !importPreview}>{busy === 'import' ? 'Importing...' : importPreview ? 'Import previewed CSV' : 'Preview required'}</button></div><textarea className="importBox" placeholder="Optional fallback: paste completed CSV text here" value={importCsv} onChange={event => changeCsv(event.target.value)} />{importResult && <p className="checkMessage">{importResult}</p>}</form><section className="panel"><div className="panelHeader"><h2>Import Preview</h2><span>{importPreview ? `${importPreview.rows} rows` : 'dry run'}</span></div>{importPreview ? <><div className="previewStats"><span>{importPreview.devices} devices</span><span>{importPreview.services} services</span><span>{importPreview.creates} create</span><span>{importPreview.updates} update</span><span>{importPreview.skips} skip</span></div>{importPreview.warnings.length > 0 && <div className="warningBox"><strong>Warnings</strong>{importPreview.warnings.map(warning => <p key={warning}>{warning}</p>)}</div>}<div className="previewList">{importPreview.items.slice(0, 30).map(item => <article key={`${item.rowNumber}-${item.type}-${item.name}`} className="previewItem"><span>Row {item.rowNumber}</span><strong>{item.name}</strong><em>{item.type} · {item.action}</em>{item.warnings.map(warning => <p key={warning}>{warning}</p>)}</article>)}</div>{importPreview.items.length > 30 && <p className="muted">Showing first 30 rows. Import will process all rows.</p>}</> : <><p className="muted">Step 1: download the template. Step 2: upload the completed CSV. Step 3: preview. Step 4: import.</p><p className="muted">CSV import does not delete anything. That is deliberate. Teeth, but not chainsaw mode.</p></>}</section></section>
  <section className="panel">
    <div className="panelHeader"><h2>Restore From JSON Export</h2><span>disaster recovery</span></div>
    <p className="muted">Upload a <code>homelab-ledger-export-*.json</code> file from Export JSON. IDs and cross-references are preserved; heartbeat ping tokens are regenerated (exports redact them), so cron lines need updating after a restore.</p>
    <form className="form" onSubmit={event => void handleRestore(event)}>
      <label className="fileDrop"><span>Upload JSON export</span><input type="file" accept=".json,application/json" onChange={event => void loadSnapshotFile(event)} /></label>
      {snapshot && <p className="checkMessage">{snapshot.fileName}: {snapshot.counts.length ? snapshot.counts.map(([key, count]) => `${count} ${key}`).join(', ') : 'no records'}</p>}
      <label className="checkToggle"><input type="checkbox" checked={replaceExisting} onChange={event => setReplaceExisting(event.target.checked)} /> Replace existing data (wipe this ledger first)</label>
      <div className="formActions"><button className={replaceExisting ? 'danger' : ''} disabled={!snapshot || busy === 'restore-json'}>{busy === 'restore-json' ? 'Restoring...' : replaceExisting ? 'Wipe and restore' : 'Restore into empty ledger'}</button></div>
    </form>
  </section></>;
}

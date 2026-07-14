import type { ChangeEvent, FormEvent } from 'react';
import { apiUrl } from '../lib/api.js';
import type { ImportPreview } from '../types.js';

type BulkImportViewProps = {
  importHint: string;
  importCsv: string;
  importResult: string | null;
  importPreview: ImportPreview | null;
  busy: string | null;
  onImportInventory: (event: FormEvent) => void;
  onLoadImportFile: (event: ChangeEvent<HTMLInputElement>) => void;
  onPreviewImport: () => void;
  onImportCsvChange: (value: string) => void;
};

export function BulkImportView({ importHint, importCsv, importResult, importPreview, busy, onImportInventory, onLoadImportFile, onPreviewImport, onImportCsvChange }: BulkImportViewProps) {
  return <section className="gridTwo"><form className="panel form" onSubmit={onImportInventory}><h2>Bulk Import</h2><p className="muted">{importHint}</p><label className="fileDrop"><span>Upload completed CSV</span><input type="file" accept=".csv,text/csv" onChange={onLoadImportFile} /></label>{importCsv.trim() && <p className="checkMessage">CSV loaded: {importCsv.split(/\r?\n/).filter(Boolean).length - 1} data row(s). Preview before importing.</p>}<div className="formActions"><a className="buttonLink secondaryLink" href={apiUrl('/api/import/template.csv')}>Download CSV template</a><button type="button" className="secondary" disabled={busy === 'preview-import' || !importCsv.trim()} onClick={onPreviewImport}>{busy === 'preview-import' ? 'Previewing...' : 'Preview CSV'}</button><button disabled={busy === 'import' || !importCsv.trim() || !importPreview}>{busy === 'import' ? 'Importing...' : importPreview ? 'Import previewed CSV' : 'Preview required'}</button></div><textarea className="importBox" placeholder="Optional fallback: paste completed CSV text here" value={importCsv} onChange={event => onImportCsvChange(event.target.value)} />{importResult && <p className="checkMessage">{importResult}</p>}</form><section className="panel"><div className="panelHeader"><h2>Import Preview</h2><span>{importPreview ? `${importPreview.rows} rows` : 'dry run'}</span></div>{importPreview ? <><div className="previewStats"><span>{importPreview.devices} devices</span><span>{importPreview.services} services</span><span>{importPreview.creates} create</span><span>{importPreview.updates} update</span><span>{importPreview.skips} skip</span></div>{importPreview.warnings.length > 0 && <div className="warningBox"><strong>Warnings</strong>{importPreview.warnings.map(warning => <p key={warning}>{warning}</p>)}</div>}<div className="previewList">{importPreview.items.slice(0, 30).map(item => <article key={`${item.rowNumber}-${item.type}-${item.name}`} className="previewItem"><span>Row {item.rowNumber}</span><strong>{item.name}</strong><em>{item.type} · {item.action}</em>{item.warnings.map(warning => <p key={warning}>{warning}</p>)}</article>)}</div>{importPreview.items.length > 30 && <p className="muted">Showing first 30 rows. Import will process all rows.</p>}</> : <><p className="muted">Step 1: download the template. Step 2: upload the completed CSV. Step 3: preview. Step 4: import.</p><p className="muted">CSV import does not delete anything. That is deliberate. Teeth, but not chainsaw mode.</p></>}</section></section>;
}

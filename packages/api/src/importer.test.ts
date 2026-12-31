import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type ImporterModule = typeof import('./importer.js');
type DbModule = typeof import('./db.js');

const tempDirs: string[] = [];
let openDb: DbModule['db'] | null = null;
let importer: ImporterModule;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hl-importer-test-'));
  tempDirs.push(dir);
  await mkdir(join(dir, 'data'), { recursive: true });
  vi.resetModules();
  process.env.HOMELAB_LEDGER_DB = join(dir, 'data', 'test.sqlite');
  process.env.SEED_DEMO_DATA = 'false';
  const dbModule = await import('./db.js');
  dbModule.migrate();
  openDb = dbModule.db;
  importer = await import('./importer.js');
});

afterEach(async () => {
  openDb?.close();
  openDb = null;
  while (tempDirs.length) await rm(tempDirs.pop()!, { recursive: true, force: true });
});

describe('parseCsvLine', () => {
  it('splits plain comma-separated values and trims them', () => {
    expect(importer.parseCsvLine('a, b ,c')).toEqual(['a', 'b', 'c']);
  });
  it('keeps commas inside quoted fields', () => {
    expect(importer.parseCsvLine('web01,"Primary, edge node",lxc')).toEqual(['web01', 'Primary, edge node', 'lxc']);
  });
  it('unescapes doubled quotes within a quoted field', () => {
    expect(importer.parseCsvLine('svc,"he said ""hi""",ok')).toEqual(['svc', 'he said "hi"', 'ok']);
  });
  it('yields an empty trailing field for a dangling comma', () => {
    expect(importer.parseCsvLine('a,b,')).toEqual(['a', 'b', '']);
  });
});

describe('rowKind', () => {
  it('honors an explicit record_type', () => {
    expect(importer.rowKind({ record_type: 'device' } as never)).toBe('device');
    expect(importer.rowKind({ record_type: 'service' } as never)).toBe('service');
  });
  it('infers from which name field is present', () => {
    expect(importer.rowKind({ service_name: 'api' } as never)).toBe('service');
    expect(importer.rowKind({ device_name: 'nas' } as never)).toBe('device');
    expect(importer.rowKind({} as never)).toBeNull();
  });
});

describe('previewInventoryCsv', () => {
  it('counts creates and flags unknown parents/devices and bad ports without mutating', () => {
    const csv = [
      'record_type,device_name,service_name,service_device_name,service_port,parent_device_name',
      'device,web01,,,,',
      'service,,api,web01,8080,',
      'service,,broken,ghost,notaport,'
    ].join('\n');

    const preview = importer.previewInventoryCsv(csv);

    expect(preview.devices).toBe(1);
    expect(preview.services).toBe(2);
    expect(preview.creates).toBe(3);
    expect(preview.warnings.some(warning => warning.includes('device not found: ghost'))).toBe(true);
    expect(preview.warnings.some(warning => warning.includes('invalid service_port'))).toBe(true);
    // Preview is read-only.
    expect((openDb!.prepare('SELECT COUNT(*) AS count FROM hosts').get() as { count: number }).count).toBe(0);
  });
});

import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { describe, expect, it } from 'vitest';

type StartedServer = { baseUrl: string; stop: () => Promise<void> };

async function waitForHealth(baseUrl: string, child: ChildProcessWithoutNullStreams, logFile: string) {
  const deadline = Date.now() + 10_000;
  let lastError: unknown;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`API exited early with code ${child.exitCode}: ${await readFile(logFile, 'utf8').catch(() => '')}`);
    }
    try {
      const response = await fetch(`${baseUrl}/health`);
      if (response.ok) return;
    } catch (error) {
      lastError = error;
    }
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error(`Timed out waiting for API health: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}

async function startApi(): Promise<StartedServer> {
  const dir = await mkdtemp(join(tmpdir(), 'homelab-ledger-api-test-'));
  await mkdir(join(dir, 'data'), { recursive: true });
  const logFile = join(dir, 'api.log');
  const port = 4300 + Math.floor(Math.random() * 1000);
  const child = spawn(process.execPath, ['../../node_modules/tsx/dist/cli.mjs', 'src/server.ts'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      HOMELAB_LEDGER_DB: join(dir, 'data', 'test.sqlite'),
      DISABLE_SCHEDULER: 'true',
      SEED_DEMO_DATA: 'false'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const logStream = await import('node:fs').then(fs => fs.createWriteStream(logFile));
  child.stdout.pipe(logStream);
  child.stderr.pipe(logStream);

  const baseUrl = `http://127.0.0.1:${port}`;
  await waitForHealth(baseUrl, child, logFile);

  return {
    baseUrl,
    stop: async () => {
      if (child.exitCode === null) child.kill('SIGTERM');
      await new Promise<void>(resolve => child.once('exit', () => resolve()));
      logStream.end();
      await rm(dir, { recursive: true, force: true });
    }
  };
}

async function jsonFetch<T>(baseUrl: string, path: string, init?: RequestInit): Promise<{ response: Response; body: T }> {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: init?.body ? { 'content-type': 'application/json', ...(init.headers ?? {}) } : init?.headers
  });
  const body = await response.json() as T;
  return { response, body };
}

describe('API integration smoke', () => {
  it('validates CRUD input and writes audit rows for mutations', async () => {
    const api = await startApi();
    try {
      const invalid = await jsonFetch<{ error: string }>(api.baseUrl, '/api/hosts', { method: 'POST', body: JSON.stringify({ kind: 'lxc' }) });
      expect(invalid.response.status).toBe(400);
      expect(invalid.body.error).toContain('name');

      const created = await jsonFetch<{ id: number; name: string }>(api.baseUrl, '/api/hosts', { method: 'POST', body: JSON.stringify({ name: 'api-test-host', kind: 'lxc' }) });
      expect(created.response.status).toBe(201);
      expect(created.body.name).toBe('api-test-host');

      const audit = await jsonFetch<Array<{ action: string; entity_type: string }>>(api.baseUrl, '/api/audit-log');
      expect(audit.response.status).toBe(200);
      expect(audit.body.some(row => row.action === 'POST /api/hosts')).toBe(true);
    } finally {
      await api.stop();
    }
  });
});

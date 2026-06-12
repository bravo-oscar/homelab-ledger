import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

type NotificationsModule = typeof import('./notifications.js');

const tempDirs: string[] = [];
let openDb: { close: () => void } | null = null;
const savedEnv = { ...process.env };

async function setup(env: Record<string, string> = {}): Promise<NotificationsModule> {
  const dir = await mkdtemp(join(tmpdir(), 'homelab-ledger-notify-test-'));
  tempDirs.push(dir);
  await mkdir(join(dir, 'data'), { recursive: true });

  vi.resetModules();
  process.env.HOMELAB_LEDGER_DB = join(dir, 'data', 'test.sqlite');
  process.env.DISABLE_SCHEDULER = 'true';
  process.env.SEED_DEMO_DATA = 'false';
  delete process.env.NOTIFICATIONS_ENABLED;
  delete process.env.NOTIFICATION_WEBHOOK_URL;
  delete process.env.NOTIFICATIONS_DRY_RUN;
  Object.assign(process.env, env);

  const dbModule = await import('../db.js');
  dbModule.migrate();
  openDb = dbModule.db;
  return import('./notifications.js');
}

afterEach(async () => {
  openDb?.close();
  openDb = null;
  process.env = { ...savedEnv };
  vi.restoreAllMocks();
  while (tempDirs.length) await rm(tempDirs.pop()!, { recursive: true, force: true });
});

const sample = { severity: 'critical' as const, title: 'NAS is down', detail: 'TCP 192.168.1.20:443 timed out', source: 'incidents' };

describe('buildProviderRequest', () => {
  it('formats ntfy requests with title and priority headers', async () => {
    const { buildProviderRequest } = await setup();
    const request = buildProviderRequest('ntfy', 'https://ntfy.example/lab', sample);
    expect(request.url).toBe('https://ntfy.example/lab');
    expect((request.init.headers as Record<string, string>).Title).toBe('NAS is down');
    expect((request.init.headers as Record<string, string>).Priority).toBe('urgent');
    expect(request.init.body).toBe(sample.detail);
  });

  it('formats gotify requests with numeric priority', async () => {
    const { buildProviderRequest } = await setup();
    const request = buildProviderRequest('gotify', 'https://gotify.example/message?token=t', { ...sample, severity: 'warning' });
    expect(JSON.parse(request.init.body as string)).toEqual({ title: 'NAS is down', message: sample.detail, priority: 5 });
  });

  it('formats discord requests as markdown content', async () => {
    const { buildProviderRequest } = await setup();
    const request = buildProviderRequest('discord', 'https://discord.example/webhook', sample);
    const body = JSON.parse(request.init.body as string);
    expect(body.content).toContain('**NAS is down**');
    expect(body.content).toContain(sample.detail);
  });

  it('falls back to a generic JSON webhook payload', async () => {
    const { buildProviderRequest } = await setup();
    const request = buildProviderRequest('webhook', 'https://hook.example', sample);
    const body = JSON.parse(request.init.body as string);
    expect(body).toMatchObject({ ...sample, app: 'homelab-ledger' });
  });
});

describe('deliverNotification safety rails', () => {
  it('does nothing when notifications are disabled', async () => {
    const { deliverNotification } = await setup();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const result = await deliverNotification(sample);
    expect(result.delivered).toBe(false);
    expect(result.reason).toContain('disabled');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('stays dry when NOTIFICATIONS_DRY_RUN is not explicitly false', async () => {
    const { deliverNotification } = await setup({ NOTIFICATIONS_ENABLED: 'true', NOTIFICATION_WEBHOOK_URL: 'https://hook.example' });
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const result = await deliverNotification(sample);
    expect(result.delivered).toBe(false);
    expect(result.reason).toContain('dry run');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('sends when fully enabled and reports provider failures without throwing', async () => {
    const { deliverNotification } = await setup({ NOTIFICATIONS_ENABLED: 'true', NOTIFICATION_WEBHOOK_URL: 'https://hook.example', NOTIFICATIONS_DRY_RUN: 'false' });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('ok', { status: 200 }));
    const sent = await deliverNotification(sample);
    expect(sent.delivered).toBe(true);
    expect(fetchSpy).toHaveBeenCalledOnce();

    fetchSpy.mockResolvedValue(new Response('nope', { status: 500, statusText: 'Internal Server Error' }));
    const failed = await deliverNotification(sample);
    expect(failed.delivered).toBe(false);
    expect(failed.reason).toContain('500');
  });
});

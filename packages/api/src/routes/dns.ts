import { resolve4 } from 'node:dns/promises';
import type { FastifyInstance } from 'fastify';
import { badRequest } from '../lib/httpErrors.js';

type DnsVerifyInput = { records?: Array<{ hostname?: string; expectedIp?: string }> };

export async function registerDnsRoutes(app: FastifyInstance) {
  app.post<{ Body: DnsVerifyInput }>('/api/dns/verify', async (request) => {
    const records = request.body.records ?? [];
    if (!Array.isArray(records)) throw badRequest('records must be an array');
    const uniqueRecords = new Map<string, string>();
    for (const record of records) {
      const hostname = record.hostname?.trim().toLowerCase();
      if (!hostname) continue;
      uniqueRecords.set(hostname, record.expectedIp?.trim() || '');
    }

    const results = [];
    for (const [hostname, expectedIp] of uniqueRecords) {
      try {
        const addresses = await resolve4(hostname);
        const matches = Boolean(expectedIp && addresses.includes(expectedIp));
        results.push({ hostname, expectedIp, addresses, status: expectedIp ? matches ? 'ok' : 'drift' : 'observed' });
      } catch (error) {
        results.push({ hostname, expectedIp, addresses: [], status: 'missing', error: error instanceof Error ? error.message : 'DNS lookup failed' });
      }
    }
    return { checked: results.length, results };
  });
}

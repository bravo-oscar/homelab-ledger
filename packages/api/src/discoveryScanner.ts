import { reverse } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import pLimit from 'p-limit';

type Candidate = { ip_address: string; hostname: string | null; open_ports: string; guessed_kind: string; notes: string };
type ScanProgress = { scannedHosts: number; totalHosts: number; found: number };
type ScanOptions = { timeoutMs?: number; concurrency?: number; signal?: AbortSignal; onProgress?: (progress: ScanProgress) => void };

function ipv4ToNumber(ip: string) {
  const parts = ip.split('.').map(part => Number(part));
  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) throw new Error('CIDR must use IPv4');
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}

function numberToIpv4(value: number) {
  return `${(value >>> 24) & 255}.${(value >>> 16) & 255}.${(value >>> 8) & 255}.${value & 255}`;
}

function isPrivate(ipNumber: number) {
  const a = (ipNumber >>> 24) & 255;
  const b = (ipNumber >>> 16) & 255;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function expandCidr(cidr: string) {
  const [baseIp, prefixRaw] = cidr.trim().split('/');
  const prefix = Number(prefixRaw);
  if (!baseIp || !Number.isInteger(prefix) || prefix < 24 || prefix > 32) throw new Error('CIDR must be private IPv4 /24 through /32');
  const base = ipv4ToNumber(baseIp);
  if (!isPrivate(base)) throw new Error('Discovery scans are limited to private RFC1918 IPv4 ranges');
  const mask = prefix === 32 ? 0xffffffff : (0xffffffff << (32 - prefix)) >>> 0;
  const network = base & mask;
  const size = 2 ** (32 - prefix);
  if (size > 256) throw new Error('Scan range too large. Use /24 or smaller.');
  const ips = [];
  const start = size > 2 ? 1 : 0;
  const end = size > 2 ? size - 1 : size;
  for (let offset = start; offset < end; offset += 1) ips.push(numberToIpv4(network + offset));
  return ips;
}

function guessKind(ports: number[]) {
  if (ports.includes(4010)) return 'homelab-ledger';
  if (ports.includes(8123)) return 'home-automation';
  if (ports.includes(11434)) return 'llm-service';
  if (ports.includes(8006)) return 'proxmox';
  if (ports.includes(22) && (ports.includes(80) || ports.includes(443))) return 'network-device';
  if (ports.includes(53)) return 'dns';
  if (ports.some(port => [25, 465, 587].includes(port))) return 'mail';
  if (ports.includes(445) || ports.includes(139)) return 'nas';
  return ports.length ? 'unknown-device' : 'unknown';
}

function webProbeUrl(ip: string, port: number) {
  if (port === 443 || port === 8006 || port === 8443 || port === 9443) return `https://${ip}:${port}/`;
  if (port === 80) return `http://${ip}/`;
  if ([3000, 3001, 4010, 5000, 8080, 8096, 8123].includes(port)) return `http://${ip}:${port}/`;
  return null;
}

function textFromTitle(body: string) {
  const match = body.match(/<title[^>]*>([^<]*)<\/title>/i);
  return match?.[1]?.replace(/\s+/g, ' ').trim() || '';
}

function probeHttpMetadata(ip: string, port: number, timeoutMs: number) {
  const url = webProbeUrl(ip, port);
  if (!url) return Promise.resolve(null);
  const client = url.startsWith('https:') ? https : http;
  return new Promise<{ port: number; title?: string; server?: string } | null>((resolve) => {
    const request = client.get(url, { timeout: timeoutMs, rejectUnauthorized: false }, response => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', chunk => {
        if (body.length < 8192) body += chunk;
      });
      response.on('end', () => {
        resolve({
          port,
          title: textFromTitle(body) || undefined,
          server: typeof response.headers.server === 'string' ? response.headers.server : undefined
        });
      });
    });
    request.once('timeout', () => {
      request.destroy();
      resolve(null);
    });
    request.once('error', () => resolve(null));
  });
}

function abortError() {
  return new Error('scan cancelled');
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw abortError();
}

function probe(ip: string, port: number, timeoutMs: number, signal?: AbortSignal) {
  return new Promise<number | null>((resolve) => {
    if (signal?.aborted) {
      resolve(null);
      return;
    }
    const socket = net.createConnection({ host: ip, port });
    let done = false;
    const finish = (value: number | null) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(value);
    };
    signal?.addEventListener('abort', () => finish(null), { once: true });
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(port));
    socket.once('timeout', () => finish(null));
    socket.once('error', () => finish(null));
  });
}

// Runs every input guardrail (CIDR shape, RFC1918, size, ports) without
// touching the network — used to reject bad requests synchronously before a
// background scan job starts.
export function validateScanInput(cidr: string, ports: number[]): { ips: string[]; ports: number[] } {
  const uniquePorts = [...new Set(ports)].filter(port => Number.isInteger(port) && port > 0 && port <= 65535).slice(0, 32);
  if (uniquePorts.length === 0) throw new Error('At least one port is required');
  return { ips: expandCidr(cidr), ports: uniquePorts };
}

export async function scanCidr(cidr: string, ports: number[], options: ScanOptions = {}): Promise<Candidate[]> {
  const timeoutMs = options.timeoutMs ?? 650;
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 48, 128));
  const { ips, ports: uniquePorts } = validateScanInput(cidr, ports);
  const candidates: Candidate[] = [];
  const limit = pLimit(concurrency);
  let scannedHosts = 0;

  await Promise.all(ips.map(ip => limit(async () => {
    throwIfAborted(options.signal);
    const open = (await Promise.all(uniquePorts.map(port => probe(ip, port, timeoutMs, options.signal)))).filter((port): port is number => port !== null);
    throwIfAborted(options.signal);
    if (open.length > 0) {
      const sorted = open.sort((a, b) => a - b);
      // Reverse DNS is best-effort: local resolvers often know LAN names,
      // and a name beats a bare IP in the review queue.
      const hostname = await reverse(ip).then(names => names[0] ?? null).catch(() => null);
      const httpMetadata = (await Promise.all(sorted.map(port => probeHttpMetadata(ip, port, timeoutMs)))).filter((item): item is { port: number; title?: string; server?: string } => item !== null);
      const metadataNotes = httpMetadata.flatMap(item => [
        item.title ? `title:${item.port}=${item.title}` : '',
        item.server ? `server:${item.port}=${item.server}` : ''
      ]).filter(Boolean);
      candidates.push({
        ip_address: ip,
        hostname,
        open_ports: JSON.stringify(sorted),
        guessed_kind: guessKind(sorted),
        notes: [`Discovered by guarded LAN scan of ${cidr}`, ...metadataNotes].join('; ')
      });
    }
    scannedHosts += 1;
    options.onProgress?.({ scannedHosts, totalHosts: ips.length, found: candidates.length });
  })));

  return candidates.sort((a, b) => ipv4ToNumber(a.ip_address) - ipv4ToNumber(b.ip_address));
}

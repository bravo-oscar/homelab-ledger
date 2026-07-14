import { reverse } from 'node:dns/promises';
import net from 'node:net';

type Candidate = { ip_address: string; hostname: string | null; open_ports: string; guessed_kind: string; notes: string };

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
  if (ports.includes(8006)) return 'proxmox';
  if (ports.includes(22) && (ports.includes(80) || ports.includes(443))) return 'network-device';
  if (ports.includes(53)) return 'dns';
  if (ports.some(port => [25, 465, 587].includes(port))) return 'mail';
  if (ports.includes(445) || ports.includes(139)) return 'nas';
  return ports.length ? 'unknown-device' : 'unknown';
}

function probe(ip: string, port: number, timeoutMs: number) {
  return new Promise<number | null>((resolve) => {
    const socket = net.createConnection({ host: ip, port });
    let done = false;
    const finish = (value: number | null) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(value);
    };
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

export async function scanCidr(cidr: string, ports: number[], timeoutMs = 650): Promise<Candidate[]> {
  const { ips, ports: uniquePorts } = validateScanInput(cidr, ports);
  const candidates: Candidate[] = [];

  for (const ip of ips) {
    const open = (await Promise.all(uniquePorts.map(port => probe(ip, port, timeoutMs)))).filter((port): port is number => port !== null);
    if (open.length > 0) {
      // Reverse DNS is best-effort: local resolvers often know LAN names,
      // and a name beats a bare IP in the review queue.
      const hostname = await reverse(ip).then(names => names[0] ?? null).catch(() => null);
      candidates.push({
        ip_address: ip,
        hostname,
        open_ports: JSON.stringify(open.sort((a, b) => a - b)),
        guessed_kind: guessKind(open),
        notes: `Discovered by guarded LAN scan of ${cidr}`
      });
    }
  }

  return candidates;
}

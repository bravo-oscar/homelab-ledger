import net from 'node:net';
import tls from 'node:tls';

// Minimal SMTP client — enough to hand one plain-text alert to a homelab
// relay or a submission host, with zero dependencies. Supports implicit TLS
// (port 465 style), opportunistic STARTTLS when the server advertises it,
// and AUTH LOGIN. Not a general-purpose mailer and doesn't try to be.
export type SmtpConfig = {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  pass?: string;
  from: string;
  to: string[];
  allowSelfSigned?: boolean;
};

export type SmtpMessage = { subject: string; text: string };

type Reply = { code: number; lines: string[] };

const TIMEOUT_MS = 10_000;

export function smtpConfigFromEnv(): SmtpConfig | null {
  const host = process.env.NOTIFY_SMTP_HOST?.trim();
  const from = process.env.NOTIFY_SMTP_FROM?.trim();
  const to = (process.env.NOTIFY_SMTP_TO ?? '').split(',').map(item => item.trim()).filter(Boolean);
  if (!host || !from || to.length === 0) return null;
  return {
    host,
    port: Number(process.env.NOTIFY_SMTP_PORT ?? 587),
    secure: process.env.NOTIFY_SMTP_SECURE === 'true',
    user: process.env.NOTIFY_SMTP_USER || undefined,
    pass: process.env.NOTIFY_SMTP_PASS || undefined,
    from,
    to,
    allowSelfSigned: process.env.NOTIFY_SMTP_ALLOW_SELF_SIGNED === 'true'
  };
}

function buildMessage(config: SmtpConfig, message: SmtpMessage): string {
  const headers = [
    `From: ${config.from}`,
    `To: ${config.to.join(', ')}`,
    `Subject: ${message.subject.replace(/[\r\n]+/g, ' ')}`,
    `Date: ${new Date().toUTCString()}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: 8bit'
  ];
  // Dot-stuffing per RFC 5321 §4.5.2.
  const body = message.text.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..');
  return `${headers.join('\r\n')}\r\n\r\n${body}\r\n.\r\n`;
}

export async function sendMail(config: SmtpConfig, message: SmtpMessage): Promise<void> {
  let socket: net.Socket = config.secure
    ? tls.connect({ host: config.host, port: config.port, rejectUnauthorized: !config.allowSelfSigned })
    : net.connect({ host: config.host, port: config.port });

  let buffer = '';
  let pendingReply: ((reply: Reply) => void) | null = null;
  let failed: ((error: Error) => void) | null = null;

  const attach = (target: net.Socket) => {
    target.setTimeout(TIMEOUT_MS, () => fail(new Error('SMTP connection timed out')));
    target.on('error', error => fail(error instanceof Error ? error : new Error('SMTP socket error')));
    target.on('data', chunk => {
      buffer += String(chunk);
      // A reply is complete when a line reads "NNN text" (space, not dash).
      const lines = buffer.split('\r\n').filter(Boolean);
      const last = lines[lines.length - 1];
      if (last && /^\d{3} /.test(last)) {
        buffer = '';
        pendingReply?.({ code: Number(last.slice(0, 3)), lines });
        pendingReply = null;
      }
    });
  };

  const fail = (error: Error) => {
    socket.destroy();
    failed?.(error);
    failed = null;
    pendingReply = null;
  };

  const readReply = () => new Promise<Reply>((resolve, reject) => {
    pendingReply = resolve;
    failed = reject;
  });

  const command = async (line: string, expected: number[]): Promise<Reply> => {
    const pending = readReply();
    socket.write(`${line}\r\n`);
    const reply = await pending;
    if (!expected.includes(reply.code)) throw new Error(`SMTP ${line.split(' ')[0]} failed: ${reply.lines.join(' / ')}`);
    return reply;
  };

  attach(socket);
  try {
    const greeting = await readReply();
    if (greeting.code !== 220) throw new Error(`SMTP greeting failed: ${greeting.lines.join(' / ')}`);

    let ehlo = await command('EHLO homelab-ledger', [250]);

    if (!config.secure && ehlo.lines.some(line => /STARTTLS/i.test(line))) {
      await command('STARTTLS', [220]);
      const upgraded = tls.connect({ socket, host: config.host, servername: config.host, rejectUnauthorized: !config.allowSelfSigned });
      socket.setTimeout(0);
      socket.removeAllListeners('data');
      socket.removeAllListeners('error');
      socket = upgraded;
      attach(socket);
      ehlo = await command('EHLO homelab-ledger', [250]);
    }

    if (config.user && config.pass) {
      await command('AUTH LOGIN', [334]);
      await command(Buffer.from(config.user).toString('base64'), [334]);
      await command(Buffer.from(config.pass).toString('base64'), [235]);
    }

    await command(`MAIL FROM:<${config.from}>`, [250]);
    for (const recipient of config.to) await command(`RCPT TO:<${recipient}>`, [250, 251]);
    await command('DATA', [354]);

    const pending = readReply();
    socket.write(buildMessage(config, message));
    const dataReply = await pending;
    if (dataReply.code !== 250) throw new Error(`SMTP DATA failed: ${dataReply.lines.join(' / ')}`);

    socket.write('QUIT\r\n');
  } finally {
    socket.end();
    socket.destroy();
  }
}

import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { sendMail, type SmtpConfig } from './smtpMailer.js';

type FakeSmtp = { port: number; received: string[]; commands: string[]; close: () => Promise<void> };

// Scripted plain-SMTP server: enough protocol to accept one message and
// capture what the client sent.
function startFakeSmtp(options: { auth?: boolean } = {}): Promise<FakeSmtp> {
  const received: string[] = [];
  const commands: string[] = [];
  const server = net.createServer(socket => {
    let inData = false;
    let body = '';
    // A client QUIT/close can surface as ECONNRESET on this socket; without a
    // listener Node turns it into an unhandled error that fails the whole run.
    socket.on('error', () => {});
    socket.write('220 fake-smtp ready\r\n');
    socket.on('data', chunk => {
      const text = String(chunk);
      if (inData) {
        body += text;
        if (body.includes('\r\n.\r\n')) {
          received.push(body);
          inData = false;
          socket.write('250 accepted\r\n');
        }
        return;
      }
      for (const line of text.split('\r\n').filter(Boolean)) {
        commands.push(line);
        if (line.startsWith('EHLO')) socket.write(`250-fake-smtp\r\n250${options.auth ? '-AUTH LOGIN\r\n250' : ''} SIZE 1000000\r\n`);
        else if (line === 'AUTH LOGIN') socket.write('334 VXNlcm5hbWU6\r\n');
        else if (commands[commands.length - 2] === 'AUTH LOGIN') socket.write('334 UGFzc3dvcmQ6\r\n');
        else if (commands[commands.length - 3] === 'AUTH LOGIN') socket.write('235 authenticated\r\n');
        else if (line.startsWith('MAIL FROM') || line.startsWith('RCPT TO')) socket.write('250 ok\r\n');
        else if (line === 'DATA') { inData = true; socket.write('354 go ahead\r\n'); }
        else if (line === 'QUIT') socket.write('221 bye\r\n');
        else socket.write('250 ok\r\n');
      }
    });
  });
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as net.AddressInfo).port;
      resolve({
        port,
        received,
        commands,
        close: () => new Promise(done => server.close(() => done()))
      });
    });
  });
}

let fake: FakeSmtp | null = null;

afterEach(async () => {
  await fake?.close();
  fake = null;
});

function config(port: number, overrides: Partial<SmtpConfig> = {}): SmtpConfig {
  return { host: '127.0.0.1', port, secure: false, from: 'ledger@lab.test', to: ['ops@lab.test'], ...overrides };
}

describe('smtpMailer', () => {
  it('delivers a message over plain SMTP with headers and dot-stuffing', async () => {
    fake = await startFakeSmtp();
    await sendMail(config(fake.port), { subject: 'Test alert', text: 'line one\n.leading dot line' });

    expect(fake.commands.some(line => line.startsWith('MAIL FROM:<ledger@lab.test>'))).toBe(true);
    expect(fake.commands.some(line => line.startsWith('RCPT TO:<ops@lab.test>'))).toBe(true);
    const message = fake.received[0];
    expect(message).toContain('Subject: Test alert');
    expect(message).toContain('line one');
    expect(message).toContain('\r\n..leading dot line');
  });

  it('authenticates with AUTH LOGIN when credentials are set', async () => {
    fake = await startFakeSmtp({ auth: true });
    await sendMail(config(fake.port, { user: 'bo', pass: 'hunter2' }), { subject: 'auth test', text: 'x' });

    expect(fake.commands).toContain('AUTH LOGIN');
    expect(fake.commands).toContain(Buffer.from('bo').toString('base64'));
    expect(fake.commands).toContain(Buffer.from('hunter2').toString('base64'));
  });

  it('throws on a rejected recipient', async () => {
    const server = net.createServer(socket => {
      socket.on('error', () => {});
      socket.write('220 fake\r\n');
      socket.on('data', chunk => {
        const line = String(chunk).trim();
        if (line.startsWith('EHLO')) socket.write('250 fake\r\n');
        else if (line.startsWith('MAIL FROM')) socket.write('250 ok\r\n');
        else if (line.startsWith('RCPT TO')) socket.write('550 no such user\r\n');
        else socket.write('250 ok\r\n');
      });
    });
    const port = await new Promise<number>(resolve => server.listen(0, '127.0.0.1', () => resolve((server.address() as net.AddressInfo).port)));

    await expect(sendMail(config(port), { subject: 'x', text: 'x' })).rejects.toThrow(/RCPT failed/);
    await new Promise<void>(done => server.close(() => done()));
  });
});

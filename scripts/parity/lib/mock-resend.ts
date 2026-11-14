import { createServer, type Server } from 'node:http';
import type { RecordedEmail } from './types.ts';

export interface MockResend {
  emails: RecordedEmail[];
  clear(): void;
  close(): Promise<void>;
}

/** Stands in for api.resend.com (the Next routes honour RESEND_BASE_URL) and keeps every email sent. */
export function startMockResend(port: number): Promise<MockResend> {
  const emails: RecordedEmail[] = [];
  let counter = 0;

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.method !== 'POST' || req.url !== '/emails') {
        res.statusCode = 404;
        res.end(JSON.stringify({ name: 'not_found', message: `mock resend has no ${req.method} ${req.url}` }));
        return;
      }
      const payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
      emails.push({
        from: payload.from,
        to: payload.to,
        subject: payload.subject,
        replyTo: payload.reply_to ?? payload.replyTo,
        html: typeof payload.html === 'string' ? payload.html : undefined,
      });
      counter += 1;
      res.end(JSON.stringify({ id: `mock-email-${counter}` }));
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () =>
      resolve({
        emails,
        clear: () => {
          emails.length = 0;
        },
        close: () => new Promise<void>((done) => server.close(() => done())),
      }),
    );
  });
}

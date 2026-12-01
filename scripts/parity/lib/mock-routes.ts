import { createServer, type Server } from 'node:http';

export interface MockRoutes {
  /** The WhatsApp Cloud API messages the app sent (order confirmations and replies), oldest first. */
  whatsapp: { to: string; type: string; body: unknown }[];
  /**
   * The next sends the Graph mock refuses, oldest first: Meta's error code and the HTTP status it
   * answers with (400 for a template problem, 500 for an outage). Refused sends aren't recorded.
   */
  whatsappFailures: { code: number; status: number }[];
  close(): Promise<void>;
}

/** The test stack's WhatsApp settings (scripts/parity/lib/stack.ts): the tests sign webhook calls with the secret. */
export const MOCK_WHATSAPP = {
  token: 'whatsapp-parity-mock',
  phoneNumberId: '1000001',
  businessAccountId: '2000001',
  appSecret: 'whatsapp-parity-secret',
  verifyToken: 'whatsapp-parity-verify',
} as const;

/**
 * Stands in for the WhatsApp Graph API (the app honours WHATSAPP_API_BASE): the set-up check's reads and
 * the messages sent. (Google's Routes and Places mocks went with delivery by distance.)
 */
export function startMockRoutes(port: number): Promise<MockRoutes> {
  const whatsapp: MockRoutes['whatsapp'] = [];
  const whatsappFailures: MockRoutes['whatsappFailures'] = [];
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      const reply = (status: number, body: unknown) => {
        res.statusCode = status;
        res.end(JSON.stringify(body));
      };
      // WhatsApp Graph reads for the admin's set-up check: the shop's number, and the templates of the
      // business account (MOCK_WHATSAPP.businessAccountId), as Meta's reference shapes them.
      const node = /^\/v\d+\.\d+\/([^/?]+)(?:\/message_templates)?(?:\?.*)?$/.exec(req.url ?? '');
      if (req.method === 'GET' && node && (node[1] === MOCK_WHATSAPP.phoneNumberId || node[1] === MOCK_WHATSAPP.businessAccountId)) {
        if (req.headers.authorization !== `Bearer ${MOCK_WHATSAPP.token}`) {
          return reply(401, { error: { message: 'Invalid OAuth access token.', type: 'OAuthException', code: 190 } });
        }
        if (node[1] === MOCK_WHATSAPP.phoneNumberId) {
          return reply(200, {
            id: MOCK_WHATSAPP.phoneNumberId,
            display_phone_number: '+92 324 7888628',
            verified_name: 'Bharawan Di Hatti',
            status: 'CONNECTED',
            quality_rating: 'GREEN',
            code_verification_status: 'VERIFIED',
          });
        }
        return reply(200, {
          data: [
            {
              name: 'order_confirmation',
              language: 'en',
              status: 'APPROVED',
              category: 'UTILITY',
              id: '900001',
              components: [
                { type: 'BODY', text: 'Hi {{1}}, thanks for order {{2}}. Delivery: {{3}}. Total: {{4}}. Please confirm or cancel it.' },
                {
                  type: 'BUTTONS',
                  buttons: [
                    { type: 'QUICK_REPLY', text: 'Confirm' },
                    { type: 'QUICK_REPLY', text: 'Cancel' },
                  ],
                },
              ],
            },
            // The tracking number's template (added with order tracking): name, order, tracking number,
            // and a website button ending with the tracking number.
            {
              name: 'order_tracking',
              language: 'en',
              status: 'APPROVED',
              category: 'UTILITY',
              id: '900002',
              components: [
                { type: 'BODY', text: 'Hi {{1}}, your order #{{2}} is on its way with Leopards Courier. Tracking number: {{3}}.' },
                { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'Track your parcel', url: 'https://shop.test/track?cn={{1}}' }] },
              ],
            },
          ],
        });
      }
      // WhatsApp Cloud API (Graph): messages from the shop's number, with its token.
      const graph = /^\/v\d+\.\d+\/([^/]+)\/messages$/.exec(req.url ?? '');
      if (graph) {
        if (req.method !== 'POST' || graph[1] !== MOCK_WHATSAPP.phoneNumberId || req.headers.authorization !== `Bearer ${MOCK_WHATSAPP.token}`) {
          return reply(401, { error: { message: 'Invalid OAuth access token.', type: 'OAuthException', code: 190 } });
        }
        const failure = whatsappFailures.shift();
        if (failure) {
          return reply(failure.status, {
            error: {
              message: failure.code === 132001 ? '(#132001) Template name does not exist in the translation' : 'Service temporarily unavailable',
              type: 'OAuthException',
              code: failure.code,
              error_data: {
                messaging_product: 'whatsapp',
                details: failure.code === 132001 ? 'template name (order_confirmation) does not exist in en' : 'Try again later',
              },
              fbtrace_id: 'mock-trace',
            },
          });
        }
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as { to?: unknown; type?: unknown };
        whatsapp.push({ to: String(body.to), type: String(body.type), body });
        return reply(200, {
          messaging_product: 'whatsapp',
          contacts: [{ input: body.to, wa_id: body.to }],
          messages: [{ id: `wamid.mock-${whatsapp.length}` }],
        });
      }
      reply(404, { error: { code: 404, message: `mock has no ${req.method} ${req.url}` } });
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve({ whatsapp, whatsappFailures, close: () => new Promise<void>((done) => server.close(() => done())) }));
  });
}

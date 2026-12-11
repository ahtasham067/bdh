import { createServer, type Server } from 'node:http';
import { gunzipSync } from 'node:zlib';

export interface MockRoutes {
  /** The WhatsApp Cloud API messages the app sent (order confirmations and replies), oldest first. */
  whatsapp: { to: string; type: string; body: unknown }[];
  /**
   * The next sends the Graph mock refuses, oldest first: Meta's error code and the HTTP status it
   * answers with (400 for a template problem, 500 for an outage). Refused sends aren't recorded.
   */
  whatsappFailures: { code: number; status: number }[];
  /**
   * The pushes the Expo mock received (POST /--/api/v2/push/send), oldest first, each with the ticket it
   * answered. A token holding "Unregistered" gets an ok ticket whose receipt says DeviceNotRegistered.
   */
  push: { to: string; body: string; data: unknown; channelId: unknown; priority: unknown; sound: unknown; tag: unknown; threadId: unknown; ticketId: string }[];
  /** The receipt ids the Expo mock was asked for (POST /--/api/v2/push/getReceipts). */
  pushReceiptRequests: string[][];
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

/** The test stack's Expo settings (scripts/parity/lib/stack.ts): a made-up access token. */
export const MOCK_PUSH = { accessToken: 'expo-parity-mock' } as const;

/**
 * Stands in for the WhatsApp Graph API (the app honours WHATSAPP_API_BASE): the set-up check's reads and
 * the messages sent; and for the Expo Push Service (PUSH_API_BASE): pushes and their receipts. (Google's
 * Routes and Places mocks went with delivery by distance.)
 */
export function startMockRoutes(port: number): Promise<MockRoutes> {
  const whatsapp: MockRoutes['whatsapp'] = [];
  const whatsappFailures: MockRoutes['whatsappFailures'] = [];
  const pushes: MockRoutes['push'] = [];
  const pushReceiptRequests: MockRoutes['pushReceiptRequests'] = [];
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
            // The confirmation the site sends (milestone M0e): one quick reply, Confirm.
            {
              name: 'order_confirmation_v2',
              language: 'en',
              status: 'APPROVED',
              category: 'UTILITY',
              id: '900003',
              components: [
                { type: 'BODY', text: 'Hi {{1}}, thanks for order {{2}}. Delivery: {{3}}. Total: {{4}}. Please tap Confirm.' },
                { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Confirm' }] },
              ],
            },
            // The older two-button template, kept approved in Meta for a rollback.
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
                details: failure.code === 132001 ? 'template name (order_confirmation_v2) does not exist in en' : 'Try again later',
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
      // The Expo Push Service (the sender's EXPO_BASE_URL, from PUSH_API_BASE): pushes and their receipts,
      // shaped as Expo's API answers them. The SDK gzips bodies past 1 KB.
      if (req.method === 'POST' && (req.url === '/--/api/v2/push/send' || req.url === '/--/api/v2/push/getReceipts')) {
        if (req.headers.authorization !== `Bearer ${MOCK_PUSH.accessToken}`) {
          return reply(401, { errors: [{ code: 'UNAUTHORIZED', message: 'The bearer token is invalid.' }] });
        }
        const raw = Buffer.concat(chunks);
        const text = (req.headers['content-encoding'] === 'gzip' ? gunzipSync(raw) : raw).toString('utf8');
        if (req.url === '/--/api/v2/push/send') {
          type Sent = {
            to?: unknown;
            body?: unknown;
            data?: unknown;
            channelId?: unknown;
            priority?: unknown;
            sound?: unknown;
            tag?: unknown;
            threadId?: unknown;
          };
          const messages = JSON.parse(text || '[]') as Sent[];
          const tickets = (Array.isArray(messages) ? messages : [messages]).map((message) => {
            const ticketId = `ticket-mock-${pushes.length + 1}`;
            const { channelId = null, priority = null, sound = null, tag = null, threadId = null } = message;
            pushes.push({
              to: String(message.to),
              body: String(message.body),
              data: message.data ?? null,
              channelId,
              priority,
              sound,
              tag,
              threadId,
              ticketId,
            });
            return { status: 'ok', id: ticketId };
          });
          return reply(200, { data: tickets });
        }
        const { ids } = JSON.parse(text || '{}') as { ids?: unknown };
        const asked = Array.isArray(ids) ? ids.map(String) : [];
        pushReceiptRequests.push(asked);
        const receipts: Record<string, unknown> = {};
        for (const id of asked) {
          const sent = pushes.find((entry) => entry.ticketId === id);
          if (!sent) continue;
          receipts[id] = sent.to.includes('Unregistered')
            ? {
                status: 'error',
                message: `"${sent.to}" is not a registered push notification recipient`,
                details: { error: 'DeviceNotRegistered', expoPushToken: sent.to },
              }
            : { status: 'ok' };
        }
        return reply(200, { data: receipts });
      }
      reply(404, { error: { code: 404, message: `mock has no ${req.method} ${req.url}` } });
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () =>
      resolve({ whatsapp, whatsappFailures, push: pushes, pushReceiptRequests, close: () => new Promise<void>((done) => server.close(() => done())) }),
    );
  });
}

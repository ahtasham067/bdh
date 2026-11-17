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

/** A delivery pin whose road distance fails (openrouteservice answers 500), for the error-case tests. */
export const FAILING_ROUTE_LATITUDE = 30.7;
/** A delivery pin with no road nearby (openrouteservice's error 2010). */
export const NO_ROAD_LATITUDE = 30.69;

/**
 * The places the Google Places mock knows (GOOGLE_PLACES_API_BASE points here): a search containing
 * "sahiwal" or "farid" finds Farid Town, Sahiwal; "lahore" finds Gulberg, Lahore.
 */
export const MOCK_PLACES = {
  ChIJmockFaridTownSahiwal: {
    name: 'Farid Town',
    secondary: 'Sahiwal, Punjab, Pakistan',
    city: 'Sahiwal',
    lat: 30.67661,
    lng: 73.052442,
    words: ['sahiwal', 'farid'],
  },
  ChIJmockGulbergLahore: { name: 'Gulberg', secondary: 'Lahore, Punjab, Pakistan', city: 'Lahore', lat: 31.5204, lng: 74.3587, words: ['lahore', 'gulberg'] },
} as const;

/** Google Places API (New): autocomplete and details, for the checkout's place search. */
function places(method: string | undefined, url: string, body: string): { status: number; body: unknown } | null {
  if (method === 'POST' && url === '/v1/places:autocomplete') {
    const input = String((JSON.parse(body || '{}') as { input?: unknown }).input ?? '').toLowerCase();
    const suggestions = Object.entries(MOCK_PLACES)
      .filter(([, place]) => place.words.some((word) => input.includes(word) || word.includes(input)))
      .map(([placeId, place]) => ({
        placePrediction: {
          placeId,
          text: { text: `${place.name}, ${place.secondary}` },
          structuredFormat: { mainText: { text: place.name }, secondaryText: { text: place.secondary } },
        },
      }));
    return { status: 200, body: { suggestions } };
  }
  const details = /^\/v1\/places\/([^/?]+)/.exec(url);
  if (method === 'GET' && details) {
    const place = MOCK_PLACES[details[1] as keyof typeof MOCK_PLACES];
    if (!place) return { status: 404, body: { error: { code: 404, message: 'not found' } } };
    return {
      status: 200,
      body: {
        id: details[1],
        formattedAddress: `${place.name}, ${place.secondary}`,
        location: { latitude: place.lat, longitude: place.lng },
        addressComponents: [{ longText: place.city, types: ['locality', 'political'] }],
      },
    };
  }
  return null;
}

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Great-circle metres between two [lng, lat] points. */
function metres([fromLng, fromLat]: [number, number], [toLng, toLat]: [number, number]): number {
  const dLat = radians(toLat - fromLat);
  const dLng = radians(toLng - fromLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(fromLat)) * Math.cos(radians(toLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Stands in for openrouteservice's Directions API (the app honours ORS_BASE_URL). The road is the
 * straight line × 1.3, to the decimetre, so tests can predict distances and charges. A pin at
 * FAILING_ROUTE_LATITUDE gets a 500; one at NO_ROAD_LATITUDE gets "no routable point" (2010).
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
      // Google Places, with its key in a header of its own.
      if ((req.url ?? '').startsWith('/v1/places')) {
        if (!req.headers['x-goog-api-key']) return reply(403, { error: { code: 403, message: 'API key missing' } });
        const answer = places(req.method, req.url ?? '', Buffer.concat(chunks).toString('utf8'));
        return answer ? reply(answer.status, answer.body) : reply(404, { error: { code: 404, message: `mock places has no ${req.method} ${req.url}` } });
      }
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
            display_phone_number: '+92 326 7888628',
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
      if (!req.headers.authorization) return reply(403, { error: 'Access to this API has been disallowed' });
      if (req.method !== 'POST' || req.url !== '/v2/directions/driving-car') {
        return reply(404, { error: { code: 2099, message: `mock routes has no ${req.method} ${req.url}` } });
      }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { coordinates: [number, number][] };
      const [from, to] = body.coordinates;
      if (Math.abs(to[1] - FAILING_ROUTE_LATITUDE) < 1e-9) return reply(500, { error: { code: 2099, message: 'mock routes failure' } });
      if (Math.abs(to[1] - NO_ROAD_LATITUDE) < 1e-9) {
        return reply(404, { error: { code: 2010, message: 'Could not find routable point within a radius of 1000.0 meters' } });
      }
      const distance = Math.round(metres(from, to) * 1.3 * 10) / 10;
      reply(200, { routes: [{ summary: distance > 0 ? { distance, duration: distance / 8 } : {} }] });
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve({ whatsapp, whatsappFailures, close: () => new Promise<void>((done) => server.close(() => done())) }));
  });
}

import { createServer, type Server } from 'node:http';

export interface MockRoutes {
  close(): Promise<void>;
}

/** A delivery pin whose road distance fails (openrouteservice answers 500), for the error-case tests. */
export const FAILING_ROUTE_LATITUDE = 30.7;
/** A delivery pin with no road nearby (openrouteservice's error 2010). */
export const NO_ROAD_LATITUDE = 30.69;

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
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      const reply = (status: number, body: unknown) => {
        res.statusCode = status;
        res.end(JSON.stringify(body));
      };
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
    server.listen(port, '127.0.0.1', () => resolve({ close: () => new Promise<void>((done) => server.close(() => done())) }));
  });
}

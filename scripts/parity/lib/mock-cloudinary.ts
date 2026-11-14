import { createServer, type Server } from 'node:http';
import { tinyJpeg } from './assets.ts';

/** The cloud test runs upload to; the seeded stand-in image URLs (supabase/seed.sql) use it too. */
export const MOCK_CLOUD = 'parity';

export interface CloudinaryCall {
  action: 'upload' | 'destroy';
  publicId: string;
  format?: string;
  bytes?: number;
  /** For an upload from a link (the product workbook's Image URL): the link. */
  source?: string;
}

export interface MockCloudinary {
  calls: CloudinaryCall[];
  /** While true, every destroy answers 500, as when Cloudinary is down (the end-to-end tests set it). */
  failDestroy: boolean;
  close(): Promise<void>;
}

const FORMATS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' };

/**
 * Stands in for api.cloudinary.com: the candidate Next server gets CLOUDINARY_URL with
 * `upload_prefix` pointing here. Uploads answer like Cloudinary (version 1, so URLs are stable), and
 * every call is kept so a run can show which images were stored and deleted. An upload from a link
 * fails, as Cloudinary does, when the link has "missing" in it (nothing there) or "page" (not a
 * picture). It also stands in for res.cloudinary.com (CLOUDINARY_DELIVERY_ORIGIN): any picture is a
 * 1x1 JPEG, except one with "missing" in its path.
 */
export function startMockCloudinary(port: number): Promise<MockCloudinary> {
  const calls: CloudinaryCall[] = [];
  const state = { failDestroy: false };

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      void (async () => {
        if (req.method === 'GET' && /^\/[^/]+\/image\/upload\//.test(req.url ?? '')) {
          const missing = (req.url ?? '').includes('missing');
          res.statusCode = missing ? 404 : 200;
          res.setHeader('content-type', missing ? 'text/plain' : 'image/jpeg');
          res.end(missing ? 'not found' : tinyJpeg());
          return;
        }
        res.setHeader('content-type', 'application/json');
        const match = /^\/v1_1\/([^/]+)\/image\/(upload|destroy)$/.exec(req.url ?? '');
        if (req.method !== 'POST' || !match) {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: { message: `mock cloudinary has no ${req.method} ${req.url}` } }));
          return;
        }
        const form = await new Response(Buffer.concat(chunks), {
          headers: { 'content-type': req.headers['content-type'] ?? '' },
        }).formData();
        const publicId = String(form.get('public_id') ?? '');
        if (match[2] === 'destroy') {
          if (state.failDestroy) {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: { message: 'mock cloudinary destroy failure' } }));
            return;
          }
          calls.push({ action: 'destroy', publicId });
          res.end(JSON.stringify({ result: 'ok' }));
          return;
        }
        const file = String(form.get('file') ?? '');
        if (/^https?:\/\//.test(file) && publicId) {
          // Cloudinary downloads the link itself.
          if (file.includes('missing') || file.includes('page')) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: { message: file.includes('missing') ? `Resource not found - ${file}` : 'Invalid image file' } }));
            return;
          }
          const format = /\.(png|gif|webp)(?:$|\?)/.exec(file)?.[1] ?? 'jpg';
          const bytes = tinyJpeg().length;
          calls.push({ action: 'upload', publicId, format, bytes, source: file });
          const path = `${match[1]}/image/upload/v1/${publicId}.${format}`;
          res.end(
            JSON.stringify({ public_id: publicId, version: 1, format, resource_type: 'image', type: 'upload', bytes, url: `http://res.cloudinary.com/${path}`, secure_url: `https://res.cloudinary.com/${path}` }),
          );
          return;
        }
        const dataUri = /^data:([^;,]+);base64,(.*)$/s.exec(file);
        if (!dataUri || !publicId) {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: { message: 'mock cloudinary expects a base64 data URI and a public_id' } }));
          return;
        }
        const format = FORMATS[dataUri[1]] ?? dataUri[1].split('/')[1];
        const bytes = Buffer.from(dataUri[2], 'base64').length;
        calls.push({ action: 'upload', publicId, format, bytes });
        const path = `${match[1]}/image/upload/v1/${publicId}.${format}`;
        res.end(
          JSON.stringify({
            public_id: publicId,
            version: 1,
            format,
            resource_type: 'image',
            type: 'upload',
            bytes,
            url: `http://res.cloudinary.com/${path}`,
            secure_url: `https://res.cloudinary.com/${path}`,
          }),
        );
      })().catch((error: unknown) => {
        res.statusCode = 500;
        res.end(JSON.stringify({ error: { message: String(error) } }));
      });
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () =>
      resolve({
        calls,
        get failDestroy() {
          return state.failDestroy;
        },
        set failDestroy(value: boolean) {
          state.failDestroy = value;
        },
        close: () => new Promise<void>((done) => server.close(() => done())),
      }),
    );
  });
}

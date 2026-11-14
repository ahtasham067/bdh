import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ASSETS_DIR } from '../config.ts';

// 1x1 images: real files so Active Storage's content-type sniffing (and later Cloudinary) accepts them.
const IMAGES: Record<string, string> = {
  'tiny.jpg':
    '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==',
  'tiny.png': 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'tiny.gif': 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'tiny.webp': 'UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA',
};

const FIVE_MB = 5 * 1024 * 1024;

/** A real 1x1 JPEG, e.g. for the Cloudinary mock's picture deliveries. */
export const tinyJpeg = (): Buffer => Buffer.from(IMAGES['tiny.jpg'], 'base64');

export function writeAssets(): void {
  mkdirSync(ASSETS_DIR, { recursive: true });
  for (const [name, base64] of Object.entries(IMAGES)) {
    writeFileSync(path.join(ASSETS_DIR, name), Buffer.from(base64, 'base64'));
  }
  writeFileSync(path.join(ASSETS_DIR, 'notes.txt'), 'not an image\n');
  // A JPEG header followed by padding: sniffed as image/jpeg, just over the 5MB limit.
  const jpeg = Buffer.from(IMAGES['tiny.jpg'], 'base64');
  writeFileSync(path.join(ASSETS_DIR, 'too-large.jpg'), Buffer.concat([jpeg, Buffer.alloc(FIVE_MB + 1024 - jpeg.length)]));
}

export function assetPath(name: string): string {
  return path.join(ASSETS_DIR, name);
}

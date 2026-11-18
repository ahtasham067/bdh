import 'server-only';
import { timingSafeEqual } from 'node:crypto';

// Vercel Cron's calls (vercel.json "crons") carry "Authorization: Bearer <CRON_SECRET>"; the cron route
// handlers then call the backend with the secret in "x-cron-secret". Both are checked here, in
// constant time; without a CRON_SECRET of 16 characters or more nothing is let through.

const secret = () => {
  const value = process.env.CRON_SECRET?.trim() ?? '';
  return value.length >= 16 ? value : null;
};

const same = (expected: string, given: string) => {
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
};

/** A cron route handler's call from Vercel Cron. */
export function cronRequestAuthorized(request: Request): boolean {
  const value = secret();
  return value !== null && same(`Bearer ${value}`, request.headers.get('authorization') ?? '');
}

/** The backend's call from a cron route handler. */
export function cronBackendAuthorized(request: Request): boolean {
  const value = secret();
  return value !== null && same(value, request.headers.get('x-cron-secret') ?? '');
}

/** The header a cron route handler sends to the backend. */
export const cronBackendHeaders = (): Record<string, string> => ({ 'x-cron-secret': secret() ?? '' });

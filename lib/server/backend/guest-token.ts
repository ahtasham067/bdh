import 'server-only';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

// The secret in a guest's order link (/order-confirmation/<id>#t=<token>): 32 random bytes, base64url.
// Only its SHA-256 is stored (orders.guest_token_hash), so the database never holds a usable link.

export const GUEST_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function hashGuestToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function createGuestToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashGuestToken(token) };
}

/** Whether `token` is the one whose hash was stored (constant-time; false for anything malformed). */
export function guestTokenMatches(token: unknown, storedHash: string | null | undefined): boolean {
  if (typeof token !== 'string' || !GUEST_TOKEN_PATTERN.test(token) || typeof storedHash !== 'string') return false;
  const given = Buffer.from(hashGuestToken(token), 'hex');
  const stored = Buffer.from(storedHash, 'hex');
  return stored.length === given.length && timingSafeEqual(given, stored);
}

import path from 'node:path';
import { localSupabase, REPO_ROOT, type LocalSupabase } from '../lib/local-supabase.ts';

export { REPO_ROOT };

const PARITY_DIR = path.join(REPO_ROOT, 'scripts', 'parity');
/** The Rails app's recordings (the golden master) that every run is compared with. */
export const GOLDEN_DIR = path.join(PARITY_DIR, 'golden');
/** Facts about the seed data the golden master was recorded on (image URLs → Rails blob ids). */
export const FIXTURES_DIR = path.join(PARITY_DIR, 'fixtures');
/** The seed data every suite starts from (also what `supabase db reset` loads). */
export const SEED_FILE = path.join(REPO_ROOT, 'supabase', 'seed.sql');

export const WORK_DIR = process.env.PARITY_WORK_DIR ?? path.join(REPO_ROOT, 'tmp', 'parity');
export const ASSETS_DIR = path.join(WORK_DIR, 'assets');
export const RECORDINGS_DIR = path.join(WORK_DIR, 'recordings');
export const REPORTS_DIR = path.join(WORK_DIR, 'reports');
export const LOG_DIR = path.join(WORK_DIR, 'logs');

const port = (name: string, fallback: number) => Number(process.env[name] ?? fallback);
export const NEXT_PORT = port('PARITY_NEXT_PORT', 3000);
export const RESEND_PORT = port('PARITY_RESEND_PORT', 4010);
export const CLOUDINARY_PORT = port('PARITY_CLOUDINARY_PORT', 4011);
/** serve.ts: resets the data and exposes captured emails to the end-to-end tests. */
export const CONTROL_PORT = port('PARITY_CONTROL_PORT', 4012);
/** Stands in for Google Routes and Places (road distances, place search) and the WhatsApp Graph API. */
export const ROUTES_PORT = port('PARITY_ROUTES_PORT', 4013);
/** Stands in for PayFast (online payment): its payment API, hosted page and status API. */
export const PAYFAST_PORT = port('PARITY_PAYFAST_PORT', 4014);
/**
 * The address Next listens on (PARITY_NEXT_HOST, default 127.0.0.1). `0.0.0.0` lets a phone on the same
 * network reach the stack, for the mobile app's development builds on a physical iPhone; the stack then
 * serves its test data to that whole network, so use it on a trusted network only.
 */
export const NEXT_HOST = process.env.PARITY_NEXT_HOST?.trim() || '127.0.0.1';
/** Where the harness itself calls Next: loopback, unless Next listens on one other address only. */
export const NEXT_URL = `http://${NEXT_HOST === '0.0.0.0' ? '127.0.0.1' : NEXT_HOST}:${NEXT_PORT}`;
export const PAYFAST_URL = `http://127.0.0.1:${PAYFAST_PORT}`;
export const RESEND_URL = `http://127.0.0.1:${RESEND_PORT}`;
export const CLOUDINARY_URL = `http://127.0.0.1:${CLOUDINARY_PORT}`;
export const ROUTES_URL = `http://127.0.0.1:${ROUTES_PORT}`;

let stack: LocalSupabase | undefined;

/** The local Supabase stack (`supabase start` in this repository), looked up on first use. */
export function supabaseStack(): LocalSupabase {
  stack ??= localSupabase();
  return stack;
}

// Seed data is dated January–March 2026; any later timestamp was written during a run.
export const SEED_CUTOFF = Date.parse('2026-04-01T00:00:00Z');

import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const clientOptions = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

let dataClient: SupabaseClient | undefined;

/** Service-role client for data access and the Auth admin API. Never expose it to the browser. */
export function supabaseAdmin(): SupabaseClient {
  dataClient ??= createClient(env('SUPABASE_URL'), env('SUPABASE_SECRET_KEY'), clientOptions);
  return dataClient;
}

/** A fresh, stateless client for user-level Auth calls (password sign-in, refresh, OTP verification). */
export function supabaseAuthClient(): SupabaseClient {
  return createClient(env('SUPABASE_URL'), env('SUPABASE_PUBLISHABLE_KEY'), clientOptions);
}

export function supabaseUrl(): string {
  return env('SUPABASE_URL');
}

export function supabasePublishableKey(): string {
  return env('SUPABASE_PUBLISHABLE_KEY');
}

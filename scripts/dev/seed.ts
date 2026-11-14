// Gives the accounts in supabase/seed.sql their Supabase Auth identities (the rows hold the
// profiles, Supabase Auth the credentials) and prints the logins, as Rails' db/seeds.rb did.
//   node scripts/dev/seed.ts            links every seeded account that has no identity yet
//   node scripts/dev/seed.ts --reset    deletes every Auth user first (the test harness does this)
// Runs against the local stack of `supabase start`; `npm run db:reset` calls it after `supabase db reset`.
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { adminAuthEmail, customerFallbackEmail, PLAUSIBLE_EMAIL } from '../../lib/server/auth-emails.ts';
import { localSupabase } from '../lib/local-supabase.ts';
import { SEED_PASSWORDS } from './accounts.ts';

export interface SeededLogin {
  kind: 'customer' | 'admin';
  login: string;
  password: string;
}

/** `supabase db reset` restarts Auth; its admin API is usable once /health answers. */
async function waitForAuth(url: string, timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      if ((await fetch(`${url}/auth/v1/health`)).ok) return;
    } catch {
      // not listening yet
    }
    if (Date.now() > deadline) throw new Error(`Supabase Auth at ${url} did not become healthy`);
    await sleep(500);
  }
}

async function deleteAllAuthUsers(client: SupabaseClient): Promise<void> {
  for (;;) {
    const { data, error } = await client.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (error) throw error;
    if (data.users.length === 0) return;
    for (const user of data.users) {
      const deleted = await client.auth.admin.deleteUser(user.id);
      if (deleted.error) throw deleted.error;
    }
  }
}

function createIdentity(client: SupabaseClient, email: string, password: string, appMetadata: Record<string, unknown>) {
  return client.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: appMetadata });
}

/**
 * Creates an identity for each seeded row that has none, with the address rules the backend uses
 * (lib/server/backend/accounts.ts): customers keep their own address unless Supabase Auth refuses
 * it; admins, who log in by username, always get a synthetic one. Rows without a known seed
 * password (accounts registered in the app) are left alone.
 */
export async function seedAccounts(options: { url: string; secretKey: string; reset?: boolean }): Promise<SeededLogin[]> {
  const client = createClient(options.url, options.secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  await waitForAuth(options.url);
  if (options.reset) await deleteAllAuthUsers(client);
  const logins: SeededLogin[] = [];

  const customers = await client.from('users').select('id, email, phone_number, auth_user_id').order('id');
  if (customers.error) throw customers.error;
  for (const user of customers.data) {
    const password = SEED_PASSWORDS.users[user.id];
    if (user.auth_user_id || !password) continue;
    const metadata = { actor: 'customer', user_id: user.id };
    let authEmail = String(user.email).toLowerCase();
    let result = PLAUSIBLE_EMAIL.test(authEmail) ? await createIdentity(client, authEmail, password, metadata) : undefined;
    if (!result || result.error) {
      authEmail = customerFallbackEmail(user.id);
      result = await createIdentity(client, authEmail, password, metadata);
    }
    if (result.error || !result.data.user) throw new Error(`user ${user.id}: ${result.error?.message}`);
    const linked = await client.from('users').update({ auth_user_id: result.data.user.id, auth_email: authEmail }).eq('id', user.id);
    if (linked.error) throw linked.error;
    logins.push({ kind: 'customer', login: user.phone_number ? `${user.email} or ${user.phone_number}` : user.email, password });
  }

  const admins = await client.from('admin_users').select('id, username, role, auth_user_id').order('id');
  if (admins.error) throw admins.error;
  for (const admin of admins.data) {
    const password = SEED_PASSWORDS.admin_users[admin.id];
    if (admin.auth_user_id || !password) continue;
    const authEmail = adminAuthEmail(admin.id);
    const result = await createIdentity(client, authEmail, password, { actor: 'admin', admin_id: admin.id });
    if (result.error || !result.data.user) throw new Error(`admin ${admin.id}: ${result.error?.message}`);
    const linked = await client.from('admin_users').update({ auth_user_id: result.data.user.id, auth_email: authEmail }).eq('id', admin.id);
    if (linked.error) throw linked.error;
    logins.push({ kind: 'admin', login: `${admin.username} (${admin.role})`, password });
  }
  return logins;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const supabase = localSupabase();
  const logins = await seedAccounts({ url: supabase.API_URL, secretKey: supabase.SECRET_KEY, reset: process.argv.includes('--reset') });
  if (logins.length === 0) {
    console.log('Every seeded account already has a login.');
  } else {
    console.log('Seeded logins (customers at /login, admins at /admin/login):');
    for (const { kind, login, password } of logins) console.log(`  ${kind.padEnd(8)} ${login.padEnd(52)} ${password}`);
  }
}

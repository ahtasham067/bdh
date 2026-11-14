import 'server-only';
import type { Session } from '@supabase/supabase-js';
import { customerFallbackEmail, PLAUSIBLE_EMAIL } from '@/lib/server/auth-emails';
import { supabaseAdmin, supabaseAuthClient, supabasePublishableKey, supabaseUrl } from '@/lib/server/supabase';

// Accounts live in public.users / public.admin_users; Supabase Auth holds the credentials.
// auth_email is the address registered with Supabase Auth: the customer's own email when Supabase
// accepts it, otherwise (and always for admins, who log in by username) a synthetic address.

export interface SessionTokens {
  token: string;
  refreshToken: string;
  expiresAt: number | undefined;
}

export function tokensOf(session: Session): SessionTokens {
  return { token: session.access_token, refreshToken: session.refresh_token, expiresAt: session.expires_at };
}

export async function signIn(email: string, password: string): Promise<SessionTokens | null> {
  const { data, error } = await supabaseAuthClient().auth.signInWithPassword({ email, password });
  if (error || !data.session) return null;
  return tokensOf(data.session);
}

/**
 * Logout: ends the access token's own session in Supabase Auth, so its refresh token can't be used
 * again (a copied one is useless after logout). Other sessions of the account stay. False when the
 * token is no longer valid.
 */
export async function endSession(accessToken: string): Promise<boolean> {
  const { error } = await supabaseAdmin().auth.admin.signOut(accessToken, 'local');
  return !error;
}

/** Password change that keeps the caller's session (the admin API would end every session). */
export async function updateOwnPassword(accessToken: string, password: string): Promise<void> {
  const res = await fetch(`${supabaseUrl()}/auth/v1/user`, {
    method: 'PUT',
    headers: { apikey: supabasePublishableKey(), authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  if (!res.ok) throw new Error(`password update failed: ${res.status} ${await res.text()}`);
}

function createIdentity(email: string, password: string, appMetadata: Record<string, unknown>) {
  return supabaseAdmin().auth.admin.createUser({ email, password, email_confirm: true, app_metadata: appMetadata });
}

export async function createCustomerIdentity(
  user: { id: number; email: string },
  password: string,
): Promise<{ authUserId: string; authEmail: string }> {
  const metadata = { actor: 'customer', user_id: user.id };
  const own = user.email.toLowerCase();
  if (PLAUSIBLE_EMAIL.test(own)) {
    const { data, error } = await createIdentity(own, password, metadata);
    if (!error && data.user) return { authUserId: data.user.id, authEmail: own };
  }
  const fallback = customerFallbackEmail(user.id);
  const { data, error } = await createIdentity(fallback, password, metadata);
  if (error || !data.user) throw new Error(`could not create the auth identity of user ${user.id}: ${error?.message}`);
  return { authUserId: data.user.id, authEmail: fallback };
}

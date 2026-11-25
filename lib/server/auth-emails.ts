// Which address each Rails account gets in Supabase Auth. Shared by the backend (accounts.ts) and
// scripts/migration/import-auth-users.ts, so it must stay free of imports.

export const PLAUSIBLE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function internalEmailDomain(): string {
  return process.env.AUTH_INTERNAL_EMAIL_DOMAIN ?? 'accounts.example.com';
}

/** Admins log in by username, so their Supabase identity never uses a real (possibly shared) address. */
export function adminAuthEmail(adminId: number): string {
  return `admin-${adminId}@${internalEmailDomain()}`;
}

/** For customers whose email Supabase rejects (Rails accepted any string) or already holds. */
export function customerFallbackEmail(userId: number): string {
  return `customer-${userId}@${internalEmailDomain()}`;
}

/**
 * A closed account's email, in public.users and in Supabase Auth (milestone M0c), so its own email is
 * free for a new account. `nonce` is random (lib/server/backend/accounts.ts): nobody can register the
 * placeholder first and so stop an account from closing. close_customer_account checks its shape.
 */
export function closedCustomerEmail(userId: number, nonce: string): string {
  return `disabled-${userId}-${nonce}@${internalEmailDomain()}`;
}

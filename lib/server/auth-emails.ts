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

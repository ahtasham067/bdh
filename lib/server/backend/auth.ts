import 'server-only';
import { canDo, type Action } from '@/lib/admin-permissions';
import { supabaseAdmin } from '@/lib/server/supabase';
import { NotAuthorized, renderJson } from './http';

export interface CurrentUser {
  id: number;
  email: string;
  name: string;
  phone_number: string | null;
  address: string | null;
  auth_user_id: string | null;
  auth_email: string | null;
  /** Added for the mobile app (milestone M0c): when the customer closed the account; null while open. */
  disabled_at?: string | null;
}

export interface CurrentAdmin {
  id: number;
  original_id: number | null;
  username: string;
  email: string;
  role: string;
  auth_user_id: string | null;
  auth_email: string | null;
  /** Added with sub-users: the person's name, whether the account is on, a staff account's sections. */
  name: string | null;
  active: boolean;
  permissions: string[] | null;
}

const USER_COLUMNS = 'id, email, name, phone_number, address, auth_user_id, auth_email, disabled_at';
export const ADMIN_COLUMNS = 'id, original_id, username, email, role, auth_user_id, auth_email, name, active, permissions';

/** Rails: `request.headers['Authorization']&.split(' ')&.last` (so a bare token works too). */
export function bearerToken(request: Request): string | undefined {
  return (request.headers.get('authorization') ?? '').trim().split(/\s+/).filter(Boolean).pop();
}

interface AppMetadata {
  actor?: string;
  user_id?: number;
  admin_id?: number;
}

/**
 * Authenticable: the caller is a customer or an admin, never both. Supabase access tokens carry the
 * Rails ids in app_metadata; the row is loaded on every request, so deleted accounts and role changes
 * apply immediately, as they did in Rails.
 */
export class Authentication {
  private request: Request;
  private metadata?: Promise<AppMetadata | null>;
  private user?: Promise<CurrentUser | null>;
  private admin?: Promise<CurrentAdmin | null>;

  constructor(request: Request) {
    this.request = request;
  }

  private appMetadata(): Promise<AppMetadata | null> {
    this.metadata ??= (async () => {
      const token = bearerToken(this.request);
      if (!token) return null;
      const { data, error } = await supabaseAdmin().auth.getClaims(token);
      if (error || !data) return null;
      return ((data.claims as Record<string, unknown>).app_metadata as AppMetadata | undefined) ?? null;
    })();
    return this.metadata;
  }

  currentUser(): Promise<CurrentUser | null> {
    this.user ??= (async () => {
      const metadata = await this.appMetadata();
      if (metadata?.actor !== 'customer' || typeof metadata.user_id !== 'number') return null;
      const { data } = await supabaseAdmin().from('users').select(USER_COLUMNS).eq('id', metadata.user_id).maybeSingle();
      const user = (data as CurrentUser | null) ?? null;
      // A closed account's tokens stop working at once (milestone M0c), like a switched-off admin's.
      return user?.disabled_at ? null : user;
    })();
    return this.user;
  }

  currentAdmin(): Promise<CurrentAdmin | null> {
    this.admin ??= (async () => {
      const metadata = await this.appMetadata();
      if (metadata?.actor !== 'admin' || typeof metadata.admin_id !== 'number') return null;
      const { data } = await supabaseAdmin().from('admin_users').select(ADMIN_COLUMNS).eq('id', metadata.admin_id).maybeSingle();
      const admin = (data as CurrentAdmin | null) ?? null;
      // A switched-off account's tokens stop working at once, like a deleted one's.
      return admin?.active === false ? null : admin;
    })();
    return this.admin;
  }
}

export const unauthorized = () => renderJson({ error: 'Unauthorized' }, 401);

/** authenticate_user! / authenticate_user_or_admin!: either identity will do. */
export async function requireUserOrAdmin(auth: Authentication): Promise<Response | null> {
  return (await auth.currentUser()) || (await auth.currentAdmin()) ? null : unauthorized();
}

export async function requireAdmin(auth: Authentication): Promise<Response | null> {
  return (await auth.currentAdmin()) ? null : unauthorized();
}

// --- Pundit policies --------------------------------------------------------------------------
// The rules live in lib/admin-permissions.ts (the admin pages read them too): the original roles keep
// the Rails table, and a staff account gets the sections the super admin gave it.

export type { Action };

/** Whether an admin may do an action (for pages that show or hide what the API enforces). */
export function can(admin: CurrentAdmin | null, action: Action): boolean {
  return canDo(admin, action);
}

/** `authorize record`; the Pundit user is `current_admin || current_user`, and customers have no role. */
export function authorize(admin: CurrentAdmin | null, action: Action): void {
  if (!can(admin, action)) throw new NotAuthorized();
}

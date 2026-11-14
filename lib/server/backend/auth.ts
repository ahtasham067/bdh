import 'server-only';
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
}

export interface CurrentAdmin {
  id: number;
  original_id: number | null;
  username: string;
  email: string;
  role: string;
  auth_user_id: string | null;
  auth_email: string | null;
}

const USER_COLUMNS = 'id, email, name, phone_number, address, auth_user_id, auth_email';
const ADMIN_COLUMNS = 'id, original_id, username, email, role, auth_user_id, auth_email';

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
      return (data as CurrentUser | null) ?? null;
    })();
    return this.user;
  }

  currentAdmin(): Promise<CurrentAdmin | null> {
    this.admin ??= (async () => {
      const metadata = await this.appMetadata();
      if (metadata?.actor !== 'admin' || typeof metadata.admin_id !== 'number') return null;
      const { data } = await supabaseAdmin().from('admin_users').select(ADMIN_COLUMNS).eq('id', metadata.admin_id).maybeSingle();
      return (data as CurrentAdmin | null) ?? null;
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

type Action =
  | 'product.create'
  | 'product.update'
  | 'product.destroy'
  | 'category.create'
  | 'category.update'
  | 'category.destroy'
  | 'brand.create'
  | 'brand.update'
  | 'brand.destroy'
  | 'order.index'
  | 'order.show'
  | 'order.create'
  | 'order.update'
  | 'revenue.index'
  | 'product.import'
  | 'product.export'
  | 'category.import'
  | 'category.export'
  | 'settings.update'
  | 'archive.index'
  | 'product.restore'
  | 'product.purge'
  | 'category.restore';

// super_admin (added after the port) can do everything admin can, and alone sees and restores the
// archived (deleted) products and categories, and permanently deletes archived products.
const ADMIN = ['super_admin', 'admin'] as const;
const STAFF = ['super_admin', 'admin', 'stock_manager'] as const;
const SUPER_ADMIN = ['super_admin'] as const;

const RULES: Record<Action, readonly string[]> = {
  'product.create': STAFF,
  'product.update': STAFF,
  'product.destroy': ADMIN,
  'category.create': ADMIN,
  'category.update': ADMIN,
  'category.destroy': ADMIN,
  'brand.create': ADMIN,
  'brand.update': ADMIN,
  'brand.destroy': ADMIN,
  'order.index': ADMIN,
  'order.show': ADMIN,
  'order.create': ADMIN,
  'order.update': ADMIN,
  'revenue.index': ADMIN,
  // Added after the port.
  'product.import': STAFF,
  'product.export': STAFF,
  // The category workbook changes categories: for those who may edit them.
  'category.import': ADMIN,
  'category.export': ADMIN,
  'settings.update': ADMIN,
  'archive.index': SUPER_ADMIN,
  'product.restore': SUPER_ADMIN,
  'product.purge': SUPER_ADMIN,
  'category.restore': SUPER_ADMIN,
};

/** Whether an admin's role allows an action (for pages that show or hide what the API enforces). */
export function can(admin: CurrentAdmin | null, action: Action): boolean {
  return Boolean(admin && RULES[action].includes(admin.role));
}

/** `authorize record`; the Pundit user is `current_admin || current_user`, and customers have no role. */
export function authorize(admin: CurrentAdmin | null, action: Action): void {
  if (!can(admin, action)) throw new NotAuthorized();
}

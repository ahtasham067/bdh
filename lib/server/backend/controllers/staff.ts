import 'server-only';
import { isAdminRole } from '@/lib/admin-permissions';
import { adminAuthEmail } from '@/lib/server/auth-emails';
import { sectionsFor, STAFF_MESSAGES, staffProblems, passwordProblems, type StaffAccount, type StaffFields } from '@/lib/staff-accounts';
import { ADMIN_COLUMNS, authorize, requireAdmin, type CurrentAdmin } from '../auth';
import { check, db } from '../data';
import { RecordNotFound, renderJson, stringParam, type ParamValue } from '../http';
import type { ActionContext } from '../router';

// Added with sub-users: the super admin's Team page (app/admin/staff). Every action needs
// `staff.manage`, which only the super admin has and which can never be given. An account is never
// left half made: the Auth login is created after the row and both go if either fails. A switched-off
// account's tokens stop working at once (auth.ts) and its Auth login is banned.

/** Ten years: Supabase Auth's way of banning a login until it is lifted. */
const BAN = '87600h';

interface AdminRow extends CurrentAdmin {
  created_by: number | null;
}

const accountJson = (row: AdminRow, selfId: number): StaffAccount => ({
  id: row.id,
  username: row.username,
  name: row.name,
  email: row.email,
  role: isAdminRole(row.role) ? row.role : 'staff',
  permissions: sectionsFor(row.role, row.permissions ?? []) ?? [],
  active: row.active,
  self: row.id === selfId,
});

const invalid = (problems: string[]) => renderJson({ message: problems.join(' '), errors: problems }, 422);

/** The signed-in super admin, or the answer refusing the request. */
async function manager(ctx: ActionContext): Promise<CurrentAdmin | Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  const admin = (await ctx.auth.currentAdmin())!;
  authorize(admin, 'staff.manage');
  return admin;
}

async function findAccount(rawId: unknown): Promise<AdminRow> {
  const id = typeof rawId === 'string' && /^\d{1,15}$/.test(rawId) ? Number(rawId) : Number.NaN;
  if (!Number.isSafeInteger(id)) throw new RecordNotFound();
  const row = check(await db().from('admin_users').select(`${ADMIN_COLUMNS}, created_by`).eq('id', id).maybeSingle()) as AdminRow | null;
  if (!row) throw new RecordNotFound();
  return row;
}

/** A LIKE pattern matching the text exactly, ignoring case (its own %, _ and \ taken literally). */
const exactly = (text: string) => text.replace(/[\\%_]/g, (character) => `\\${character}`);

/** The problems with a username or email another account already uses (case aside). */
async function takenProblems(fields: StaffFields, exceptId: number | null): Promise<string[]> {
  const problems: string[] = [];
  for (const [column, value, message] of [
    ['username', fields.username, STAFF_MESSAGES.usernameTaken],
    ['email', fields.email, STAFF_MESSAGES.emailTaken],
  ] as const) {
    if (value === undefined) continue;
    let query = db().from('admin_users').select('id').ilike(column, exactly(value.trim()));
    if (exceptId !== null) query = query.neq('id', exceptId);
    if ((check(await query.limit(1)) as { id: number }[]).length > 0) problems.push(message);
  }
  return problems;
}

const text = (value: ParamValue | undefined) => (typeof value === 'string' ? value : undefined);

/** The fields a request gives (absent ones stay undefined). */
function fieldsOf(params: Record<string, ParamValue | undefined>): StaffFields {
  const permissions = params.permissions;
  return {
    username: text(params.username)?.trim(),
    name: params.name === null ? null : text(params.name),
    email: text(params.email)?.trim(),
    password: text(params.password),
    role: text(params.role),
    permissions: Array.isArray(permissions) ? permissions.filter((value): value is string => typeof value === 'string') : undefined,
  };
}

/** Postgres refused the change because it would leave the shop without an active super admin. */
const isLastSuperAdmin = (error: { message?: string } | null) => Boolean(error?.message?.includes('last_super_admin'));

// GET /admin/staff: every admin account, the super admins first, then by username.
export async function index(ctx: ActionContext): Promise<Response> {
  const admin = await manager(ctx);
  if (admin instanceof Response) return admin;
  const rows = check(await db().from('admin_users').select(`${ADMIN_COLUMNS}, created_by`).order('username')) as AdminRow[];
  const rank = (row: AdminRow) => ['super_admin', 'admin', 'stock_manager', 'staff'].indexOf(row.role);
  rows.sort((a, b) => rank(a) - rank(b));
  return renderJson({ staff: rows.map((row) => accountJson(row, admin.id)) });
}

// POST /admin/staff { username, name, email, password, role, permissions }
export async function create(ctx: ActionContext): Promise<Response> {
  const admin = await manager(ctx);
  if (admin instanceof Response) return admin;
  const fields = fieldsOf(ctx.params);
  const problems = staffProblems(fields, { creating: true });
  if (problems.length === 0) problems.push(...(await takenProblems(fields, null)));
  if (problems.length > 0) return invalid(problems);

  const inserted = await db()
    .from('admin_users')
    .insert({
      username: fields.username,
      name: fields.name?.trim() || null,
      email: fields.email,
      role: fields.role,
      permissions: sectionsFor(fields.role!, fields.permissions),
      created_by: admin.id,
    })
    .select('id')
    .single();
  if (inserted.error) {
    // Two saves at once with the same username or email: the unique index has the last word.
    if (inserted.error.code === '23505') return invalid([STAFF_MESSAGES.usernameTaken]);
    throw new Error(`${inserted.error.code} ${inserted.error.message}`);
  }
  const id = (inserted.data as { id: number }).id;
  // Admins log in by username, so their Auth identity uses a synthetic address (lib/server/auth-emails.ts).
  const authEmail = adminAuthEmail(id);
  const identity = await db().auth.admin.createUser({
    email: authEmail,
    password: fields.password!,
    email_confirm: true,
    app_metadata: { actor: 'admin', admin_id: id },
  });
  if (identity.error || !identity.data.user) {
    await db().from('admin_users').delete().eq('id', id);
    throw new Error(`the login could not be created: ${identity.error?.message}`);
  }
  const linked = await db().from('admin_users').update({ auth_user_id: identity.data.user.id, auth_email: authEmail }).eq('id', id);
  if (linked.error) {
    await db().auth.admin.deleteUser(identity.data.user.id);
    await db().from('admin_users').delete().eq('id', id);
    throw new Error(`the login could not be linked: ${linked.error.message}`);
  }
  return renderJson({ account: accountJson(await findAccount(String(id)), admin.id) }, 201);
}

// PATCH /admin/staff/:id { name, email, role, permissions, active }: any of them. The username stays.
export async function update(ctx: ActionContext): Promise<Response> {
  const admin = await manager(ctx);
  if (admin instanceof Response) return admin;
  const account = await findAccount(ctx.params.id);
  // The username stays as created; a password is changed by its own action.
  const fields = fieldsOf(ctx.params);
  delete fields.username;
  delete fields.password;
  const active = typeof ctx.params.active === 'boolean' ? ctx.params.active : undefined;
  // Sections alone (role unchanged) are checked against the stored role.
  if (fields.role === undefined && fields.permissions !== undefined) fields.role = account.role;
  const problems = staffProblems(fields, { creating: false });
  const self = account.id === admin.id;
  if (self && ((fields.role !== undefined && fields.role !== account.role) || active === false)) problems.push(STAFF_MESSAGES.self);
  if (problems.length === 0) problems.push(...(await takenProblems(fields, account.id)));
  if (problems.length > 0) return invalid(problems);

  const changes: Record<string, unknown> = {};
  if (fields.name !== undefined) changes.name = fields.name?.trim() || null;
  if (fields.email !== undefined) changes.email = fields.email;
  if (fields.role !== undefined) {
    changes.role = fields.role;
    changes.permissions = sectionsFor(fields.role, fields.role === 'staff' ? (fields.permissions ?? account.permissions ?? []) : []);
  }
  const switching = active !== undefined && active !== account.active;
  if (switching) {
    changes.active = active;
    changes.disabled_at = active ? null : new Date().toISOString().replace('Z', '');
  }
  // Switching back on lifts the ban first, so a failure leaves the account as it was.
  if (switching && active && account.auth_user_id) {
    const lifted = await db().auth.admin.updateUserById(account.auth_user_id, { ban_duration: 'none' });
    if (lifted.error) throw new Error(`the login could not be switched back on: ${lifted.error.message}`);
  }
  if (Object.keys(changes).length > 0) {
    const saved = await db().from('admin_users').update(changes).eq('id', account.id);
    if (saved.error) {
      if (isLastSuperAdmin(saved.error)) return invalid([STAFF_MESSAGES.lastSuperAdmin]);
      if (saved.error.code === '23505') return invalid([STAFF_MESSAGES.emailTaken]);
      throw new Error(`${saved.error.code} ${saved.error.message}`);
    }
  }
  // Switched off: its tokens already fail (auth.ts); the ban also stops it logging in or refreshing.
  if (switching && !active && account.auth_user_id) {
    const banned = await db().auth.admin.updateUserById(account.auth_user_id, { ban_duration: BAN });
    if (banned.error) console.error('[staff] the login of a switched-off account could not be banned', account.id, banned.error.message);
  }
  return renderJson({ account: accountJson(await findAccount(String(account.id)), admin.id) });
}

// POST /admin/staff/:id/password { password }: the super admin sets a new password for an account.
export async function resetPassword(ctx: ActionContext): Promise<Response> {
  const admin = await manager(ctx);
  if (admin instanceof Response) return admin;
  const account = await findAccount(ctx.params.id);
  const password = stringParam(ctx.params.password) ?? '';
  const problems = passwordProblems(password);
  if (problems.length > 0) return invalid(problems);
  if (!account.auth_user_id) return invalid(['This account has no login yet. Please delete it and add it again.']);
  const changed = await db().auth.admin.updateUserById(account.auth_user_id, { password });
  if (changed.error) throw new Error(`the password could not be changed: ${changed.error.message}`);
  return renderJson({ message: 'Password changed.' });
}

// DELETE /admin/staff/:id: the account, then its login. What it archived keeps no name (deleted_by).
export async function destroy(ctx: ActionContext): Promise<Response> {
  const admin = await manager(ctx);
  if (admin instanceof Response) return admin;
  const account = await findAccount(ctx.params.id);
  if (account.id === admin.id) return invalid([STAFF_MESSAGES.self]);
  const deleted = await db().from('admin_users').delete().eq('id', account.id);
  if (deleted.error) {
    if (isLastSuperAdmin(deleted.error)) return invalid([STAFF_MESSAGES.lastSuperAdmin]);
    throw new Error(`${deleted.error.code} ${deleted.error.message}`);
  }
  if (account.auth_user_id) {
    const removed = await db().auth.admin.deleteUser(account.auth_user_id);
    // The row is gone, so the login can't reach the admin any more (auth.ts finds no account).
    if (removed.error) console.error('[staff] the login of a deleted account could not be removed', account.id, removed.error.message);
  }
  return renderJson({ message: 'Account deleted.' });
}

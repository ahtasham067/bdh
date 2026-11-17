// What the signed-in admin may do, for the admin pages' menu and buttons (the API checks every call
// anyway). The login stores the role; GET /api/admin/session, which AdminShell asks on every admin
// page, also answers the account's sections and allowed actions, kept here under `adminAccess` so
// the next page shows the right menu at once. A sub-user's rights are known only from that answer.

import { allowedActions, ACTIONS, type Action } from '@/lib/admin-permissions';

const STORAGE_KEY = 'adminAccess';
export const ADMIN_ACCESS_CHANGED_EVENT = 'adminAccessChanged';

export interface StoredAdminAccess {
  username: string;
  name: string | null;
  role: string;
  permissions: string[];
  actions: Action[];
}

/** The access stored for this username, if the session answer has been seen. */
export function readAdminAccess(username: string): StoredAdminAccess | null {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (parsed === null || typeof parsed !== 'object') return null;
    const access = parsed as Partial<StoredAdminAccess>;
    if (access.username !== username || typeof access.role !== 'string' || !Array.isArray(access.actions)) return null;
    return {
      username,
      name: typeof access.name === 'string' ? access.name : null,
      role: access.role,
      permissions: Array.isArray(access.permissions) ? access.permissions.filter((value) => typeof value === 'string') : [],
      actions: access.actions.filter((action): action is Action => (ACTIONS as readonly string[]).includes(action)),
    };
  } catch {
    return null;
  }
}

/** Keeps the session answer's access (GET /api/admin/session `admin`). */
export function saveAdminAccess(admin: unknown): void {
  if (admin === null || typeof admin !== 'object') return;
  const { username, name, role, permissions, actions } = admin as Record<string, unknown>;
  if (typeof username !== 'string' || typeof role !== 'string') return;
  const access: StoredAdminAccess = {
    username,
    name: typeof name === 'string' ? name : null,
    role,
    permissions: Array.isArray(permissions) ? permissions.filter((value): value is string => typeof value === 'string') : [],
    actions: Array.isArray(actions) ? actions.filter((action): action is Action => (ACTIONS as readonly string[]).includes(action)) : allowedActions(role),
  };
  try {
    const before = window.localStorage.getItem(STORAGE_KEY);
    const after = JSON.stringify(access);
    if (before === after) return;
    window.localStorage.setItem(STORAGE_KEY, after);
  } catch {
    // Private mode: the menu then follows the stored role until the next page.
  }
  window.dispatchEvent(new Event(ADMIN_ACCESS_CHANGED_EVENT));
}

export function clearAdminAccess(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing stored.
  }
}

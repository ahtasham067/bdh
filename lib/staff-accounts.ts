// The admin accounts the super admin manages on the Team page (app/admin/staff, backend
// controllers/staff.ts): what a new or changed account must look like. Shared by the browser and the
// server, so the form says what the API would.

import { isAdminRole, isPermission, PERMISSIONS, type AdminRole, type Permission } from '@/lib/admin-permissions';
import { MIN_PASSWORD_LENGTH, passwordTooShort } from '@/lib/password-policy';

/** An address that could be real (lib/server/auth-emails.ts `PLAUSIBLE_EMAIL`, kept out of the browser bundle). */
const PLAUSIBLE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Lower-case letters, digits, dots, dashes and underscores; 3 to 50 of them. */
export const USERNAME_PATTERN = /^[a-z0-9._-]{3,50}$/;
export const STAFF_NAME_MAX = 100;
/** bcrypt reads at most 72 bytes. */
export const PASSWORD_MAX_BYTES = 72;

export const STAFF_MESSAGES = {
  username: 'Username must be 3 to 50 characters: lower-case letters, digits, dots, dashes or underscores.',
  usernameTaken: 'That username is already used by another account.',
  email: 'Please enter a valid email address.',
  emailTaken: 'That email address is already used by another account.',
  name: `Name must be at most ${STAFF_NAME_MAX} characters.`,
  passwordShort: passwordTooShort(),
  passwordLong: 'Password is too long.',
  role: 'Please choose a role.',
  sections: 'Please tick at least one section for a custom account.',
  self: "You can't switch off, delete or change the role of your own account.",
  lastSuperAdmin: 'The shop needs at least one active super admin. Make another account super admin first.',
} as const;

export interface StaffFields {
  username?: string;
  name?: string | null;
  email?: string;
  password?: string;
  role?: string;
  permissions?: readonly string[];
}

/** The sections kept for an account: a custom account's ticked ones (known, once each, in menu order); none for the other roles. */
export function sectionsFor(role: string, permissions: readonly string[] | undefined): Permission[] | null {
  if (role !== 'staff') return null;
  const ticked = new Set((permissions ?? []).filter(isPermission));
  return PERMISSIONS.filter((permission) => ticked.has(permission));
}

/** What is wrong with a new account (`creating`) or a change (only the fields given are checked). */
export function staffProblems(fields: StaffFields, { creating }: { creating: boolean }): string[] {
  const problems: string[] = [];
  if (creating || fields.username !== undefined) {
    if (!USERNAME_PATTERN.test(fields.username ?? '')) problems.push(STAFF_MESSAGES.username);
  }
  if (fields.name !== undefined && fields.name !== null && fields.name.trim().length > STAFF_NAME_MAX) problems.push(STAFF_MESSAGES.name);
  if (creating || fields.email !== undefined) {
    const email = (fields.email ?? '').trim();
    if (email.length > 255 || !PLAUSIBLE_EMAIL.test(email)) problems.push(STAFF_MESSAGES.email);
  }
  if (creating || fields.password !== undefined) problems.push(...passwordProblems(fields.password ?? ''));
  if (creating || fields.role !== undefined) {
    if (!isAdminRole(fields.role)) problems.push(STAFF_MESSAGES.role);
    else if (fields.role === 'staff' && (sectionsFor(fields.role, fields.permissions) ?? []).length === 0) problems.push(STAFF_MESSAGES.sections);
  }
  return problems;
}

export function passwordProblems(password: string): string[] {
  if (password.length < MIN_PASSWORD_LENGTH) return [STAFF_MESSAGES.passwordShort];
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) return [STAFF_MESSAGES.passwordLong];
  return [];
}

/** An account as the Team page shows it. */
export interface StaffAccount {
  id: number;
  username: string;
  name: string | null;
  email: string;
  role: AdminRole;
  permissions: Permission[];
  active: boolean;
  /** The signed-in super admin's own account. */
  self: boolean;
}

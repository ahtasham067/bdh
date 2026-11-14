import { MIN_PASSWORD_LENGTH } from '@/lib/password-policy';
import 'server-only';
import { createCustomerIdentity } from './accounts';
import type { CurrentUser } from './auth';
import { check, db } from './data';
import { Errors, MESSAGES } from './model';

// The User model: has_secure_password's rules plus its validations, and account creation (the profile
// row plus its Supabase Auth identity, which holds the password).

export const USER_COLUMNS = 'id, email, name, phone_number, address, auth_user_id, auth_email';

export interface CustomerAttributes {
  email: string | null;
  name: string | null;
  phone_number: string | null;
  address: string | null;
}

export async function findUserBy(column: 'email' | 'phone_number', value: string): Promise<CurrentUser | null> {
  const rows = check(await db().from('users').select(USER_COLUMNS).eq(column, value).limit(1)) as CurrentUser[];
  return rows[0] ?? null;
}

/** has_secure_password + User validations, in the order Rails reports them. */
export async function customerErrors(attributes: CustomerAttributes, password: string | null): Promise<string[]> {
  const errors = new Errors();
  if (!password) errors.add('password', MESSAGES.blank);
  if (password && Buffer.byteLength(password) > 72) errors.add('password', MESSAGES.passwordTooLong);
  errors.presence('email', attributes.email);
  if (attributes.email !== null && (await findUserBy('email', attributes.email))) errors.add('email', MESSAGES.taken);
  errors.presence('name', attributes.name);
  if (attributes.phone_number !== null && (await findUserBy('phone_number', attributes.phone_number))) {
    errors.add('phone_number', MESSAGES.taken);
  }
  if ((password ?? '').length < MIN_PASSWORD_LENGTH) errors.add('password', MESSAGES.tooShort(MIN_PASSWORD_LENGTH));
  return errors.fullMessages();
}

/** Inserts the profile, then its Supabase Auth identity; the profile is removed again if that fails. */
export async function createCustomer(attributes: CustomerAttributes, password: string): Promise<CurrentUser> {
  const user = check(await db().from('users').insert(attributes).select(USER_COLUMNS).single()) as CurrentUser;
  let identity: { authUserId: string; authEmail: string };
  try {
    identity = await createCustomerIdentity(user, password);
  } catch (error) {
    await db().from('users').delete().eq('id', user.id);
    throw error;
  }
  check(await db().from('users').update({ auth_user_id: identity.authUserId, auth_email: identity.authEmail }).eq('id', user.id));
  return { ...user, auth_user_id: identity.authUserId, auth_email: identity.authEmail };
}

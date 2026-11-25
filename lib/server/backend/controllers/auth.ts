import { ACCOUNT_CLOSED_MESSAGE, WRONG_PASSWORD_MESSAGE } from '@/lib/account-closing';
import { allowedActions } from '@/lib/admin-permissions';
import { MIN_PASSWORD_LENGTH, passwordTooShort } from '@/lib/password-policy';
import 'server-only';
import { supabaseAdmin, supabaseAuthClient } from '@/lib/server/supabase';
import { closeCustomerAccount, endSession, signIn, tokensOf, updateOwnPassword } from '../accounts';
import { bearerToken, requireUserOrAdmin, unauthorized, type CurrentAdmin, type CurrentUser } from '../auth';
import { createCustomer, customerErrors, findUserBy } from '../customers';
import { check, db } from '../data';
import { present, renderJson, stringParam, type ParamValue } from '../http';
import { castString, MESSAGES } from '../model';
import type { ActionContext } from '../router';
const GENERIC_RESET_MESSAGE = 'If an account exists with that email, a reset link has been sent.';

const customerJson = (user: CurrentUser) => ({
  id: user.id,
  email: user.email,
  name: user.name,
  phone_number: user.phone_number,
  address: user.address,
});

// Api::Auth::AuthController#login: email if the input contains "@", else phone number; both exact.
export async function userLogin(ctx: ActionContext): Promise<Response> {
  const raw = ctx.params.emailOrPhone ?? ctx.params.email;
  const emailOrPhone = stringParam(raw);
  if (!present(raw) || emailOrPhone === undefined) {
    return renderJson({ message: 'Email or phone number is required' }, 401);
  }
  const user = await findUserBy(emailOrPhone.includes('@') ? 'email' : 'phone_number', emailOrPhone);
  const password = stringParam(ctx.params.password);
  const session = user?.auth_email && password ? await signIn(user.auth_email, password) : null;
  if (!user || !session) return renderJson({ message: 'Invalid email/phone number or password' }, 401);
  return renderJson({ user: customerJson(user), ...session });
}

function passwordParam(value: ParamValue | undefined): string | null {
  const password = castString(value);
  return password ? password : null;
}

// Api::Auth::AuthController#register
export async function userRegister(ctx: ActionContext): Promise<Response> {
  const { params } = ctx;
  const attributes = {
    email: castString(params.email),
    name: castString(params.name),
    phone_number: castString(params.phone),
    address: castString(params.address),
  };
  const password = passwordParam(params.password);
  const errors = await customerErrors(attributes, password);
  if (errors.length > 0 || !password) return renderJson({ errors }, 422);

  const user = await createCustomer(attributes, password);
  const session = await signIn(user.auth_email ?? '', password);
  return renderJson({ user: customerJson(user), ...session }, 201);
}

// GET /me (added after the port, for the mobile app): the logged-in customer, as the login answers it,
// so the app can restore a session at launch and notice an account that is gone. Customers only: no
// token, an admin's token or a deleted account is a 401.
export async function me(ctx: ActionContext): Promise<Response> {
  const user = await ctx.auth.currentUser();
  return user ? renderJson({ user: customerJson(user) }) : unauthorized();
}

// DELETE /account { password } (added after the port, for the mobile app's "Delete my account" and the
// /account/delete page; milestone M0c): the customer closes their own account. It is disabled, not
// deleted (accounts.ts closeCustomerAccount): every token and the login stop, the email and phone are
// freed for a new account, and the name, saved addresses and orders stay. No token, an admin's token or
// a closed account: 401 Unauthorized. A missing or wrong password: 401 with a message, as change-password.
export async function closeAccount(ctx: ActionContext): Promise<Response> {
  const user = await ctx.auth.currentUser();
  if (!user) return unauthorized();
  const password = stringParam(ctx.params.password);
  const verified = user.auth_email && password ? await signIn(user.auth_email, password) : null;
  if (!verified) return renderJson({ message: WRONG_PASSWORD_MESSAGE }, 401);
  await closeCustomerAccount(user.id, verified.token);
  return renderJson({ message: ACCOUNT_CLOSED_MESSAGE });
}

/** Whether a customer has closed their account (milestone M0c). */
async function customerClosed(userId: number): Promise<boolean> {
  const rows = check(await db().from('users').select('disabled_at').eq('id', userId).limit(1)) as { disabled_at: string | null }[];
  return Boolean(rows[0]?.disabled_at);
}

// Api::Auth::AuthController#logout (the UI logs out client-side; kept for API parity).
export async function userLogout(): Promise<Response> {
  return renderJson({ message: 'Logged out successfully' });
}

// Api::Auth::PasswordsController#change: an admin token passes authentication but has no customer.
export async function changePassword(ctx: ActionContext): Promise<Response> {
  const denied = await requireUserOrAdmin(ctx.auth);
  if (denied) return denied;
  const user = await ctx.auth.currentUser();
  const current = stringParam(ctx.params.current_password);
  const verified = user?.auth_email && current ? await signIn(user.auth_email, current) : null;
  if (!user || !verified) return renderJson({ message: 'Current password is incorrect' }, 401);

  const newPassword = ctx.params.new_password;
  if (!present(newPassword) || String(newPassword).length < MIN_PASSWORD_LENGTH) {
    return renderJson({ message: passwordTooShort('New password') }, 422);
  }
  const password = String(newPassword);
  if (Buffer.byteLength(password) > 72) return renderJson({ errors: [`Password ${MESSAGES.passwordTooLong}`] }, 422);

  await updateOwnPassword(bearerToken(ctx.request) ?? '', password);
  return renderJson({ message: 'Password updated successfully' });
}

// Api::Auth::PasswordsController#forgot: the recovery token (Supabase Auth keeps its state) only ever
// reaches the in-process Next route, which emails the link.
export async function forgotPassword(ctx: ActionContext): Promise<Response> {
  const email = ctx.params.email;
  if (!present(email)) return renderJson({ message: 'Email is required' }, 422);
  const user = await findUserBy('email', stringParam(email) ?? '');
  if (!user?.auth_email) return renderJson({ message: GENERIC_RESET_MESSAGE });

  const { data, error } = await supabaseAdmin().auth.admin.generateLink({ type: 'recovery', email: user.auth_email });
  if (error) throw error;
  return renderJson({ message: GENERIC_RESET_MESSAGE, reset_token: data.properties.hashed_token });
}

// Api::Auth::PasswordsController#reset. The length is checked before the single-use link is spent.
export async function resetPassword(ctx: ActionContext): Promise<Response> {
  const { token, new_password: newPassword } = ctx.params;
  if (!present(token) || !present(newPassword)) {
    return renderJson({ message: 'Token and new password are required' }, 422);
  }
  const password = String(newPassword);
  if (password.length < MIN_PASSWORD_LENGTH) return renderJson({ message: passwordTooShort('New password') }, 422);

  const { data, error } = await supabaseAuthClient().auth.verifyOtp({ type: 'recovery', token_hash: String(token) });
  if (error || !data.session || !data.user) return renderJson({ message: 'Reset token is invalid or has expired' }, 422);
  // A link sent before the customer closed the account resets nothing (milestone M0c).
  const metadata = (data.user.app_metadata ?? {}) as { actor?: string; user_id?: number };
  if (metadata.actor === 'customer' && typeof metadata.user_id === 'number' && (await customerClosed(metadata.user_id))) {
    await endSession(data.session.access_token);
    return renderJson({ message: 'Reset token is invalid or has expired' }, 422);
  }

  await updateOwnPassword(data.session.access_token, password);
  return renderJson({ message: 'Password has been reset successfully' });
}

/** A switched-off admin account's login answer (added with sub-users). */
export const DISABLED_MESSAGE = 'This account is switched off. Please ask the owner.';

// Api::Admin::AuthController#login
export async function adminLogin(ctx: ActionContext): Promise<Response> {
  const username = stringParam(ctx.params.username);
  const rows =
    username === undefined
      ? []
      : (check(
          await db().from('admin_users').select('id, original_id, username, email, role, auth_user_id, auth_email, active').eq('username', username).limit(1),
        ) as CurrentAdmin[]);
  const admin = rows[0];
  // Added with sub-users: a switched-off account (its Auth login is banned too) is told so.
  if (admin?.active === false) return renderJson({ message: DISABLED_MESSAGE }, 401);
  const password = stringParam(ctx.params.password);
  const session = admin?.auth_email && password ? await signIn(admin.auth_email, password) : null;
  if (!admin || !session) return renderJson({ message: 'Invalid username or password' }, 401);
  return renderJson({
    admin: { id: admin.original_id ?? admin.id, username: admin.username, email: admin.email, role: admin.role },
    ...session,
  });
}

// New: the admin a token belongs to, so the admin pages notice at once when the session has ended
// (signed out elsewhere, or the account removed), not only on the next save.
export async function adminSession(ctx: ActionContext): Promise<Response> {
  const admin = await ctx.auth.currentAdmin();
  if (!admin) return unauthorized();
  return renderJson({
    admin: {
      id: admin.original_id ?? admin.id,
      username: admin.username,
      email: admin.email,
      role: admin.role,
      // Added with sub-users, for the admin pages' menu and buttons (the API checks every call anyway).
      name: admin.name,
      permissions: admin.permissions ?? [],
      actions: allowedActions(admin.role, admin.permissions),
    },
  });
}

// New: exchanges a refresh token for a fresh session (lib/client/auth-session.ts).
export async function refreshSession(ctx: ActionContext): Promise<Response> {
  const refreshToken = stringParam(ctx.params.refreshToken);
  if (!refreshToken) return unauthorized();
  const { data, error } = await supabaseAuthClient().auth.refreshSession({ refresh_token: refreshToken });
  if (error || !data.session) return unauthorized();
  return renderJson(tokensOf(data.session));
}

import type { CandidatePolicy, Suite } from '../lib/types.ts';
import { post, rails, scenario } from './builders.ts';
import { F14 } from './catalog-read.ts';

// Supabase Auth adds session fields to login/register responses (plan section 7).
const COOKIE_LOGIN_REMOVED = 'Removed: an unused second admin login route that set a cookie the app never read (S3).';

const SESSION_FIELDS: CandidatePolicy = { allowExtraKeys: ['refreshToken', 'expiresAt'] };

const login = (emailOrPhone: string, password: string) => post('/api/auth/user-login', { emailOrPhone, password });
const register = (fields: Record<string, unknown>) => post('/api/auth/user-register', fields);
const newUser = (overrides: Record<string, unknown>) => ({
  name: 'Zara Customer',
  email: 'zara@example.com',
  phone: '03331112233',
  address: 'Street 9, Sahiwal',
  password: 'secret12',
  ...overrides,
});

export const authCustomer: Suite = {
  id: 'auth-customer',
  title: 'Customer register, login, change/forgot/reset password',
  scenarios: [
    scenario('login.email', 'A2', 'Login with email', login('ali@example.com', 'password123'), { candidate: SESSION_FIELDS }),
    scenario('login.phone', 'A2', 'Login with phone number', login('03001234567', 'password123'), { candidate: SESSION_FIELDS }),
    scenario('login.emailParam', 'A2', 'Login with an `email` param', post('/api/auth/user-login', { email: 'ali@example.com', password: 'password123' }), {
      candidate: SESSION_FIELDS,
    }),
    scenario('login.wrongPassword', 'A2', 'Wrong password', login('ali@example.com', 'nope-nope')),
    scenario('login.unknown', 'A2', 'Unknown email', login('nobody@example.com', 'password123')),
    scenario('login.blank', 'A2', 'Blank email/phone', login('', 'password123')),
    scenario('login.missingPassword', 'A2', 'Missing password', post('/api/auth/user-login', { emailOrPhone: 'ali@example.com' })),
    scenario('login.mixedCaseExact', 'A2', 'Mixed-case email typed exactly', login('Mixed.Case@Example.com', 'password789'), {
      candidate: SESSION_FIELDS,
    }),
    scenario('login.mixedCaseLower', 'A2', 'Email lookup is case-sensitive', login('mixed.case@example.com', 'password789')),
    scenario('login.phoneWithSpace', 'A2', 'Phone lookup is exact', login(' 03001234567', 'password123')),
    scenario('login.adminCredentials', 'A2', 'Admin credentials do not log in customers', login('superadmin', 'superadmin123')),

    scenario('register.ok', 'A1', 'Register', register(newUser({})), { db: ['users'], candidate: SESSION_FIELDS }),
    scenario('register.duplicateEmail', 'A1', 'Email already taken', register(newUser({ email: 'ali@example.com', phone: '03330000001' }))),
    scenario('register.duplicatePhone', 'A1', 'Phone already taken', register(newUser({ email: 'other@example.com', phone: '03001234567' }))),
    scenario('register.shortPassword', 'A1', 'Password too short', register(newUser({ email: 'short@example.com', phone: '03330000002', password: '12345' })), { candidate: { expectedDiff: F14 } }),
    scenario('register.missingFields', 'A1', 'Nothing submitted', register({}), { candidate: { expectedDiff: F14 } }),
    scenario('register.emptyPhoneFirst', 'A1', 'First empty phone is stored as ""', register(newUser({ email: 'empty1@example.com', phone: '' })), {
      db: ['users'],
      candidate: SESSION_FIELDS,
    }),
    scenario('register.emptyPhoneSecond', 'A1', 'Second empty phone collides', register(newUser({ email: 'empty2@example.com', phone: '' }))),
    scenario('register.noPhone', 'A1', 'Omitted phone is NULL', register(newUser({ email: 'nophone@example.com', phone: undefined })), {
      db: ['users'],
      candidate: SESSION_FIELDS,
    }),
    scenario(
      'register.upperCaseDuplicate',
      'A1',
      'Email uniqueness is case-sensitive in Rails',
      register(newUser({ email: 'ALI@EXAMPLE.COM', phone: '03330000003' })),
      { db: ['users'], candidate: SESSION_FIELDS },
    ),

    scenario('change.anon', 'A4', 'Change password without a token', post('/api/auth/change-password', { current_password: 'x', new_password: 'yyyyyy' })),
    scenario('change.wrongCurrent', 'A4', 'Wrong current password', post('/api/auth/change-password', { current_password: 'wrong', new_password: 'newpass456' }, 'sara')),
    scenario('change.tooShort', 'A4', 'New password too short', post('/api/auth/change-password', { current_password: 'password456', new_password: '123' }, 'sara'), { candidate: { expectedDiff: F14 } }),
    scenario('change.adminToken', ['A4', 'AD3'], 'Admin token on the customer endpoint', post('/api/auth/change-password', { current_password: 'superadmin123', new_password: 'newpass999' }, 'admin')),
    scenario('change.ok', 'A4', 'Change password', post('/api/auth/change-password', { current_password: 'password456', new_password: 'newpass456' }, 'sara')),
    scenario('change.loginWithNew', 'A4', 'Login with the new password', login('sara@example.com', 'newpass456'), { candidate: SESSION_FIELDS }),
    scenario('change.loginWithOld', 'A4', 'Old password no longer works', login('sara@example.com', 'password456')),

    scenario('forgot.invalidFormat', 'A5', 'Invalid email format', post('/api/auth/forgot-password', { email: 'not-an-email' })),
    scenario('forgot.blank', 'A5', 'Blank email', post('/api/auth/forgot-password', { email: '' })),
    scenario('forgot.missing', 'A5', 'Missing email', post('/api/auth/forgot-password', {})),
    scenario('forgot.unknown', 'A5', 'Unknown email sends nothing', post('/api/auth/forgot-password', { email: 'nobody@example.com' }), { emails: true }),
    scenario('forgot.known', 'A5', 'Reset email', post('/api/auth/forgot-password', { email: 'ali@example.com' }), {
      emails: true,
      db: ['users'],
      capture: { resetToken: 'email:reset-token' },
    }),
    scenario('reset.blank', 'A6', 'Missing token and password', post('/api/auth/reset-password', {})),
    scenario('reset.invalidToken', 'A6', 'Unknown token', post('/api/auth/reset-password', { token: 'abc', new_password: 'newpass123' })),
    scenario('reset.tooShort', 'A6', 'Valid token, short password', post('/api/auth/reset-password', { token: '{{resetToken}}', new_password: '123' }), { candidate: { expectedDiff: F14 } }),
    scenario('reset.ok', 'A6', 'Reset password', post('/api/auth/reset-password', { token: '{{resetToken}}', new_password: 'newpass123' }), {
      db: ['users'],
    }),
    scenario('reset.reuse', 'A6', 'Token is single-use', post('/api/auth/reset-password', { token: '{{resetToken}}', new_password: 'another123' })),
    scenario('reset.loginWithNew', 'A6', 'Login after reset', login('ali@example.com', 'newpass123'), { candidate: SESSION_FIELDS }),
    scenario('forgot.first', 'A5', 'First of two reset requests', post('/api/auth/forgot-password', { email: 'mixed.case@example.com' }), {
      emails: true,
    }),
    scenario('forgot.exactCase', 'A5', 'Reset request for the exact email', post('/api/auth/forgot-password', { email: 'Mixed.Case@Example.com' }), {
      emails: true,
      capture: { firstToken: 'email:reset-token' },
    }),
    scenario('forgot.again', 'A5', 'A newer request replaces the token', post('/api/auth/forgot-password', { email: 'Mixed.Case@Example.com' }), {
      emails: true,
      capture: { secondToken: 'email:reset-token' },
    }),
    scenario('reset.supersededToken', 'A6', 'Older token no longer works', post('/api/auth/reset-password', { token: '{{firstToken}}', new_password: 'mixedpass1' })),
    scenario('reset.latestToken', 'A6', 'Newest token works', post('/api/auth/reset-password', { token: '{{secondToken}}', new_password: 'mixedpass1' })),

    scenario('rails.forgotReturnsToken', 'A5', 'Rails returns the reset token to any caller (S-1)', rails(post('/api/auth/forgot-password', { email: 'sara@example.com' })), {
      candidate: { skip: 'Rails-only endpoint; the token never leaves the server in the new backend (S-1).' },
    }),
    scenario('rails.logout', 'A3', 'Rails logout is a no-op', rails(post('/api/auth/logout', {})), {
      candidate: { skip: 'Rails-only no-op; the UI logs out client-side.' },
    }),
  ],
};

const adminLogin = (username: string, password: string) => post('/api/admin/login', { username, password });

export const authAdmin: Suite = {
  id: 'auth-admin',
  title: 'Admin login routes',
  scenarios: [
    scenario('adminLogin.admin', 'AD1', 'Admin login', adminLogin('superadmin', 'superadmin123'), { candidate: SESSION_FIELDS }),
    scenario('adminLogin.stockManager', ['AD1', 'AD3'], 'Stock manager login', adminLogin('stockmanager', 'stockmanager123'), { candidate: SESSION_FIELDS }),
    scenario('adminLogin.legacyId', 'AD1', 'Admin id comes from original_id', adminLogin('legacyadmin', 'legacyadmin123'), { candidate: SESSION_FIELDS }),
    scenario('adminLogin.wrongPassword', 'AD1', 'Wrong password', adminLogin('superadmin', 'wrong-password')),
    scenario('adminLogin.unknown', 'AD1', 'Unknown username', adminLogin('nobody', 'superadmin123')),
    scenario('adminLogin.blank', 'AD1', 'Nothing submitted', post('/api/admin/login', {})),
    scenario('adminLogin.usernameCase', 'AD1', 'Username is case-sensitive', adminLogin('SuperAdmin', 'superadmin123')),
    scenario('adminLogin.customerCredentials', 'AD1', 'Customer credentials do not log in admins', adminLogin('ali@example.com', 'password123')),
    // Removed: an unused second admin login (a cookie the app never read) that the rate limiter didn't cover.
    scenario('cookieLogin.ok', 'AD2', 'Cookie login route', post('/api/auth/login', { username: 'superadmin', password: 'superadmin123' }), {
      candidate: { skip: COOKIE_LOGIN_REMOVED },
    }),
    scenario('cookieLogin.wrong', 'AD2', 'Cookie login route with a wrong password', post('/api/auth/login', { username: 'superadmin', password: 'x' }), {
      candidate: { skip: COOKIE_LOGIN_REMOVED },
    }),
    scenario('cookieLogout', 'AD2', 'Cookie logout route', post('/api/auth/logout', {})),
  ],
};

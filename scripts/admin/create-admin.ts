// Creates an admin account: the admin_users row and its Supabase Auth identity. Admins have no
// sign-up page; Rails created them with db/seeds.rb or the console, this script replaces that.
//   ADMIN_PASSWORD=… npm run admin:create -- --username ayesha --email ayesha@bdh.local [--role super_admin|admin|stock_manager]
// The password comes from ADMIN_PASSWORD, so it stays out of the shell history and the process list
// (`--password` still works locally). Reads SUPABASE_URL and SUPABASE_SECRET_KEY: `npm run
// admin:create` loads them from .env.local, `npm run admin:create:production` from .env.production.local.
import { parseArgs } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import { MIN_PASSWORD_LENGTH } from '../../lib/password-policy.ts';
import { adminAuthEmail } from '../../lib/server/auth-emails.ts';

const ROLES = ['super_admin', 'admin', 'stock_manager'];

const { values } = parseArgs({
  options: {
    username: { type: 'string', default: '' },
    email: { type: 'string', default: '' },
    password: { type: 'string', default: '' },
    role: { type: 'string', default: 'admin' },
  },
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const url = process.env.SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;
if (!url || !secretKey) fail('Set SUPABASE_URL and SUPABASE_SECRET_KEY (npm run admin:create reads them from .env.local).');
// Rails' enum raised on an unknown value before validating anything.
if (!ROLES.includes(values.role)) fail(`'${values.role}' is not a valid role (use ${ROLES.join(', ')})`);

const client = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });

async function taken(column: 'username' | 'email', value: string): Promise<boolean> {
  const { data, error } = await client.from('admin_users').select('id').eq(column, value).limit(1);
  if (error) throw error;
  return data.length > 0;
}

// AdminUser's validations in Rails' order and wording: has_secure_password, then username, email
// and the minimum password length.
const { username, email } = values;
const password = values.password || process.env.ADMIN_PASSWORD || '';
const blank = (value: string) => value.trim() === '';
const errors: string[] = [];
if (password === '') errors.push("Password can't be blank");
if (Buffer.byteLength(password) > 72) errors.push('Password is too long');
if (blank(username)) errors.push("Username can't be blank");
else if (await taken('username', username)) errors.push('Username has already been taken');
if (blank(email)) errors.push("Email can't be blank");
else if (await taken('email', email)) errors.push('Email has already been taken');
if (password.length < MIN_PASSWORD_LENGTH) errors.push(`Password is too short (minimum is ${MIN_PASSWORD_LENGTH} characters)`);
if (errors.length > 0) fail(`Validation failed: ${errors.join(', ')}`);

const inserted = await client.from('admin_users').insert({ username, email, role: values.role }).select('id').single();
if (inserted.error) fail(`Could not create the admin: ${inserted.error.message}`);
const id: number = inserted.data.id;

// Admins log in by username, so their Supabase identity uses a synthetic address.
const authEmail = adminAuthEmail(id);
const identity = await client.auth.admin.createUser({
  email: authEmail,
  password,
  email_confirm: true,
  app_metadata: { actor: 'admin', admin_id: id },
});
if (identity.error || !identity.data.user) {
  await client.from('admin_users').delete().eq('id', id);
  fail(`Could not create the login: ${identity.error?.message}`);
}
const linked = await client.from('admin_users').update({ auth_user_id: identity.data.user.id, auth_email: authEmail }).eq('id', id);
if (linked.error) {
  await client.auth.admin.deleteUser(identity.data.user.id);
  await client.from('admin_users').delete().eq('id', id);
  fail(`Could not link the login: ${linked.error.message}`);
}

console.log(`Created admin ${username} (id ${id}, role ${values.role}). Log in at /admin/login.`);

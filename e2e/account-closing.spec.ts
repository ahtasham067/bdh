import { expect, test, type APIRequestContext } from '@playwright/test';
import { ACCOUNT_CLOSED_MESSAGE, ACCOUNT_CLOSING_TEXT, WRONG_PASSWORD_MESSAGE } from '../lib/account-closing';
import { adminToken, capturedEmails, loginAdmin, loginCustomer, resetData, ACCOUNTS } from './support';

// Account closing for the mobile app (milestone M0c): DELETE /api/account and the /account/delete page
// disable a customer's account and free its email and phone (lib/server/backend/accounts.ts, migration
// 20261123000003). The tokens, the login and reset links stop, the same email and phone register a new
// account, and the name, saved addresses and orders stay. Always new accounts: other specs log in with
// the seeded ones. The control server's GET /accounts/<id> shows the database and Supabase Auth. Closing
// also removes the account's push devices (milestone M0d; the control server's GET /push/devices).
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);
test.afterAll(resetData);

const CONTROL_URL = process.env.E2E_CONTROL_URL ?? 'http://127.0.0.1:4012';
const INVALID_LOGIN = 'Invalid email/phone number or password';
const RESET_INVALID = 'Reset token is invalid or has expired';
const GEOMETRY_BOX = 3;
const ADDRESS = '9 Closing Road, Sahiwal';

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

interface Session {
  user: { id: number; email: string; name: string; phone_number: string | null };
  token: string;
  refreshToken: string;
}

interface AccountState {
  id: number;
  name: string;
  email: string;
  phoneNumber: string | null;
  address: string | null;
  authEmail: string | null;
  disabledAt: string | null;
  savedAddresses: number;
  authUserEmail: string | null;
  banned: boolean;
}

/** A new customer, logged in. */
async function register(request: APIRequestContext, email: string, phone: string, password: string): Promise<Session> {
  const response = await request.post('/api/auth/user-register', { data: { name: 'Closing Customer', email, phone, address: ADDRESS, password } });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()) as Session;
}

/** The account as the database and Supabase Auth hold it (the test stack's control server). */
async function accountState(id: number): Promise<AccountState> {
  const response = await fetch(`${CONTROL_URL}/accounts/${id}`);
  const body = await response.text();
  expect(response.ok, body).toBe(true);
  return JSON.parse(body) as AccountState;
}

/** The token of the last reset email sent to `email`, if any. */
async function resetToken(email: string): Promise<string | undefined> {
  const sent = (await capturedEmails()).filter((message) => JSON.stringify(message.to).includes(email));
  return sent.at(-1)?.html?.match(/reset-password\?token=([^"&<\s]+)/)?.[1];
}

const close = (request: APIRequestContext, token: string | null, data: Record<string, unknown>) =>
  request.delete('/api/account', { headers: token ? bearer(token) : {}, data });

let orderId: string;

test('DELETE /api/account: tokens, login and reset links stop, the email and phone are free again, the orders stay', async ({ request }) => {
  const email = 'closing.api@example.com';
  const phone = '03215550101';
  const password = 'closing123';
  const session = await register(request, email, phone, password);
  const id = session.user.id;

  // A saved address and an order, placed with the account.
  const saved = await request.post('/api/addresses', { headers: bearer(session.token), data: { label: 'Home', address: ADDRESS, city: 'Sahiwal' } });
  expect(saved.status(), await saved.text()).toBe(201);
  const placed = await request.post('/api/orders', {
    headers: bearer(session.token),
    data: {
      items: [{ id: GEOMETRY_BOX, quantity: 1 }],
      shippingAddress: { name: 'Closing Customer', email, phone, address: ADDRESS, city: 'Sahiwal' },
      paymentMethod: 'cod',
      deliveryOption: 'normal',
    },
  });
  expect(placed.status(), await placed.text()).toBe(201);
  orderId = String(((await placed.json()) as { orderId: string | number }).orderId);
  // The app's phone, registered with the account.
  const pushToken = 'ExponentPushToken[e2e-closing-phone-01]';
  const device = await request.post('/api/push/devices', { headers: bearer(session.token), data: { token: pushToken, platform: 'android' } });
  expect(device.status(), await device.text()).toBe(200);
  const devices = async () => ((await (await fetch(`${CONTROL_URL}/push/devices`)).json()) as { token: string }[]).map((row) => row.token);
  expect(await devices()).toContain(pushToken);

  // Not without the customer's own token, nor without the right password.
  for (const token of [null, 'not-a-token', await adminToken(request)]) {
    const response = await close(request, token, { password });
    expect(response.status()).toBe(401);
    expect(await response.json()).toEqual({ error: 'Unauthorized' });
  }
  for (const data of [{ password: 'wrong-password' }, {}]) {
    const response = await close(request, session.token, data);
    expect(response.status()).toBe(401);
    expect(await response.json()).toEqual({ message: WRONG_PASSWORD_MESSAGE });
  }
  expect((await request.get('/api/me', { headers: bearer(session.token) })).status(), 'a refused close changes nothing').toBe(200);

  // A reset link asked for before closing.
  expect((await request.post('/api/auth/forgot-password', { data: { email } })).status()).toBe(200);
  const token = await resetToken(email);
  expect(token, 'reset link in the email').toBeTruthy();

  const closed = await close(request, session.token, { password });
  expect(closed.status()).toBe(200);
  expect(await closed.json()).toEqual({ message: ACCOUNT_CLOSED_MESSAGE });
  expect(await devices(), 'its push devices are gone').not.toContain(pushToken);

  // Every token stops at once, the refresh token too, and closing again finds no account.
  for (const path of ['/api/me', '/api/orders', '/api/addresses']) {
    expect((await request.get(path, { headers: bearer(session.token) })).status(), path).toBe(401);
  }
  expect(await (await request.get('/api/me', { headers: bearer(session.token) })).json()).toEqual({ error: 'Unauthorized' });
  expect((await request.post('/api/auth/refresh', { data: { refreshToken: session.refreshToken } })).status()).toBe(401);
  expect((await close(request, session.token, { password })).status()).toBe(401);

  // The old email and phone log in to nothing and get no reset email; the earlier link resets nothing.
  for (const emailOrPhone of [email, phone]) {
    const response = await request.post('/api/auth/user-login', { data: { emailOrPhone, password } });
    expect(response.status(), emailOrPhone).toBe(401);
    expect(await response.json()).toEqual({ message: INVALID_LOGIN });
  }
  const emailsBefore = (await capturedEmails()).length;
  const forgot = await request.post('/api/auth/forgot-password', { data: { email } });
  expect(forgot.status()).toBe(200);
  expect((await forgot.json()).message).toBe('If an account exists with that email, a reset link has been sent.');
  expect((await capturedEmails()).length).toBe(emailsBefore);
  const reset = await request.post('/api/auth/reset-password', { data: { token, new_password: 'another123' } });
  expect(reset.status()).toBe(422);
  expect(await reset.json()).toEqual({ message: RESET_INVALID });

  // Disabled, not deleted: the email is a placeholder in the profile and the Auth login, which is banned;
  // the phone and login address are gone; the name, address and saved address stay.
  const state = await accountState(id);
  expect(state).toMatchObject({ name: 'Closing Customer', address: ADDRESS, phoneNumber: null, authEmail: null, savedAddresses: 1, banned: true });
  expect(state.disabledAt).toBeTruthy();
  expect(state.email).toMatch(new RegExp(`^disabled-${id}-[0-9a-f]{12}@accounts\\.example\\.com$`));
  expect(state.authUserEmail).toBe(state.email);

  // Staff still see the order, with the details it was placed with, and that the account was closed.
  const details = await request.get(`/api/admin/orders/${orderId}`, { headers: bearer(await adminToken(request)) });
  expect(details.status()).toBe(200);
  const order = (await details.json()) as { customer: Record<string, unknown>; shippingAddress: Record<string, unknown> };
  expect(order.customer).toMatchObject({ id, name: 'Closing Customer', email: state.email, phone: null, closedAt: expect.any(String) });
  expect(order.shippingAddress).toMatchObject({ name: 'Closing Customer', email, phone, address: ADDRESS });

  // The same email and phone register a new account, which sees none of the old orders, and whose login
  // has the email itself again (it was freed in Supabase Auth too).
  const again = await register(request, email, phone, 'newstart123');
  expect(again.user.id).not.toBe(id);
  const orders = await request.get('/api/orders', { headers: bearer(again.token) });
  expect(((await orders.json()) as { pagination: { totalCount: number } }).pagination.totalCount).toBe(0);
  expect((await accountState(again.user.id)).authEmail).toBe(email);
});

test("the admin's order page says the account was closed, without its placeholder email", async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto(`/admin/orders/${orderId}`);
  const customer = page.locator('section[aria-labelledby="customer-heading"]');
  await expect(customer.getByText('Account closed')).toBeVisible();
  await expect(customer).toContainText('Closed by the customer on');
  await expect(customer).toContainText('Closing Customer');
  await expect(customer).not.toContainText('disabled-');
  await expect(customer.locator('a[href^="mailto:"]')).toHaveCount(0);
});

test('/account/delete closes an account with its phone and password, and says what happens', async ({ page, request }) => {
  const email = 'closing.page@example.com';
  const phone = '03215550102';
  const password = 'closing123';
  await register(request, email, phone, password);
  // Logged in on this browser as that customer.
  await loginCustomer(page, email, password);

  await page.goto('/account/delete');
  await expect(page.getByRole('heading', { name: 'Delete your account' })).toBeVisible();
  await expect(page.getByText(ACCOUNT_CLOSING_TEXT)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Keep my account' })).toHaveAttribute('href', '/');
  await expect(page.getByRole('link', { name: 'our privacy policy' })).toHaveAttribute('href', '/privacy-policy');

  await page.getByLabel('Email address or phone number').fill(phone);
  await page.getByLabel('Password', { exact: true }).fill('wrong-password');
  await page.getByRole('button', { name: 'Delete account' }).click();
  await expect(page.getByText(`${INVALID_LOGIN}.`)).toBeVisible();
  expect((await request.post('/api/auth/user-login', { data: { emailOrPhone: email, password } })).status(), 'still open').toBe(200);

  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Delete account' }).click();
  await expect(page.getByRole('heading', { name: 'Account closed' })).toBeVisible();
  await expect(page.getByText(ACCOUNT_CLOSED_MESSAGE)).toBeVisible();

  // This browser forgot the session, and the account can't log in again.
  expect(await page.evaluate(() => localStorage.getItem('userAuth'))).toBeNull();
  await expect(page.getByRole('link', { name: 'Log in' })).toBeVisible();
  const login = await request.post('/api/auth/user-login', { data: { emailOrPhone: email, password } });
  expect(login.status()).toBe(401);

  await page.getByRole('link', { name: 'Go to the home page' }).click();
  await expect(page).toHaveURL('/');
});

test('the privacy policy explains closing and links to the page; the app config names it', async ({ page, request }) => {
  await page.goto('/privacy-policy');
  await expect(page.getByText('Close your account yourself')).toBeVisible();
  await expect(page.getByRole('link', { name: 'account deletion page' })).toHaveAttribute('href', '/account/delete');

  const config = await (await request.get('/api/app/config?platform=android&version=1.0.0')).json();
  expect(config.pages.accountDeletion).toMatch(/^https?:\/\/[^/]+\/account\/delete$/);
});

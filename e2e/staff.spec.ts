import { expect, test, type APIRequestContext } from '@playwright/test';
import { ACCOUNTS, loginAdmin, resetData } from './support';

// Sub-users (Store → Team, the super admin only): accounts with only the sections ticked for them.
// The menu shows what they may open, and the API refuses everything else whatever the page does.
// A switched-off account is logged out at once and can't log in; the shop keeps a super admin.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);
test.afterAll(resetData);

const PASSWORD = 'counterpass1';

async function tokenOf(request: APIRequestContext, username: string, password: string): Promise<string> {
  const response = await request.post('/api/admin/login', { data: { username, password } });
  expect(response.status(), await response.text()).toBe(200);
  return ((await response.json()) as { token: string }).token;
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function ownerToken(request: APIRequestContext) {
  return tokenOf(request, ACCOUNTS.superAdmin.username, ACCOUNTS.superAdmin.password);
}

/** Creates an account as the owner; its id. */
async function createAccount(request: APIRequestContext, username: string, role: string, permissions: string[] = []): Promise<number> {
  const response = await request.post('/api/admin/staff', {
    headers: bearer(await ownerToken(request)),
    data: { username, email: `${username}@example.com`, password: PASSWORD, role, permissions },
  });
  expect(response.status(), await response.text()).toBe(201);
  return ((await response.json()) as { account: { id: number } }).account.id;
}

test('the owner adds a custom account in the Team page; it sees and opens only its sections', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.superAdmin.username, ACCOUNTS.superAdmin.password);
  await page.goto('/admin/staff');
  await expect(page.getByRole('heading', { level: 1, name: 'Team' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Team' }).getByRole('listitem').filter({ hasText: 'You' })).toContainText('owner');

  const form = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Add a team member' }) });
  await form.getByLabel('Name', { exact: true }).fill('Counter Staff');
  await form.getByLabel('Username').fill('counter');
  await form.getByLabel('Email').fill('counter@example.com');
  await form.getByLabel('Password').fill(PASSWORD);
  // A custom account needs a section.
  await form.getByRole('button', { name: 'Add team member' }).click();
  await expect(form.getByText('Please tick at least one section')).toBeVisible();
  await form.getByRole('checkbox', { name: /^Orders/ }).check();
  await form.getByRole('button', { name: 'Add team member' }).click();
  await expect(page.getByText('Added counter.')).toBeVisible();
  const row = page.getByRole('list', { name: 'Team' }).getByRole('listitem').filter({ hasText: 'counter@example.com' });
  await expect(row).toContainText('Custom: Orders');

  // The new account's menu: the dashboard and orders, nothing else.
  await page.getByRole('button', { name: 'Log out' }).click();
  await loginAdmin(page, 'counter', PASSWORD);
  const menu = page.getByRole('navigation', { name: 'Admin menu' });
  await expect(menu.getByRole('link', { name: 'Orders' })).toBeVisible();
  await expect(menu.getByRole('link')).toHaveText(['Dashboard', 'Orders']);
  await page.goto('/admin/products');
  await expect(page.locator('main')).toContainText("You don't have access to this page.");
  await page.goto('/admin/staff');
  await expect(page.locator('main')).toContainText('This page is for the super admin only.');
  await page.goto('/admin/orders');
  await expect(page.getByRole('heading', { level: 1, name: 'Orders' })).toBeVisible();
});

test('the API refuses a custom account everything outside its sections', async ({ request }) => {
  const token = await tokenOf(request, 'counter', PASSWORD);
  const headers = bearer(token);
  expect((await request.get('/api/orders', { headers })).status()).toBe(200);
  const refused = [
    request.post('/api/products', { headers, data: { product: { name: 'Nope', category_id: 1, selling_price: 10, purchasing_price: 5 } } }),
    request.put('/api/products/1', { headers, data: { name: 'Renamed' } }),
    request.put('/api/settings', { headers, data: { freeDeliveryThreshold: 1 } }),
    request.post('/api/categories', { headers, multipart: { 'category[name]': 'Nope' } }),
    request.get('/api/admin/staff', { headers }),
    request.post('/api/admin/staff', { headers, data: { username: 'sneaky', email: 'sneaky@example.com', password: PASSWORD, role: 'super_admin' } }),
    request.patch('/api/admin/staff/1', { headers, data: { role: 'super_admin' } }),
    request.get('/api/admin/archive/products', { headers }),
  ];
  for (const response of await Promise.all(refused)) expect(response.status(), response.url()).toBe(403);
  // Its session says what it may do.
  const session = (await (await request.get('/api/admin/session', { headers })).json()) as {
    admin: { role: string; permissions: string[]; actions: string[] };
  };
  expect(session.admin).toMatchObject({ role: 'staff', permissions: ['orders'] });
  expect(session.admin.actions).toEqual(['order.index', 'order.show', 'order.update', 'revenue.index']);
});

test('products without discounts: a product edits, a discount change is refused', async ({ request }) => {
  await createAccount(request, 'stocker', 'staff', ['products']);
  const headers = bearer(await tokenOf(request, 'stocker', PASSWORD));
  // (The products handler wraps a JSON body in `product` itself.)
  const discount = await request.put('/api/products/2', { headers, data: { discounted_price: '80' } });
  expect(discount.status()).toBe(403);
  expect(((await discount.json()) as { message: string }).message).toContain('Discounts section');
  const plain = await request.put('/api/products/2', { headers, data: { stock: 33, discounted_price: '90.00' } });
  expect(plain.status(), await plain.text()).toBe(200);
  expect(((await plain.json()) as { stock: number; discountedPrice: string }).stock).toBe(33);
  // An admin still changes discounts.
  const admin = bearer(await tokenOf(request, ACCOUNTS.admin.username, ACCOUNTS.admin.password));
  expect((await request.put('/api/products/2', { headers: admin, data: { discounted_price: '85' } })).status()).toBe(200);
});

test('delivery and store settings are separate sections', async ({ request }) => {
  await createAccount(request, 'dispatcher', 'staff', ['delivery']);
  const headers = bearer(await tokenOf(request, 'dispatcher', PASSWORD));
  expect((await request.put('/api/settings', { headers, data: { freeDeliveryThreshold: 3000 } })).status()).toBe(200);
  expect((await request.put('/api/settings', { headers, data: { minimumOrderAmount: 500 } })).status()).toBe(403);
  expect((await request.get('/api/admin/schedule', { headers })).status()).toBe(200);
  expect((await request.put('/api/store-hours', { headers, data: { storeHours: [] } })).status()).toBe(403);
});

test('admins and stock managers keep their rights, but the team is the super admin’s', async ({ request }) => {
  const admin = bearer(await tokenOf(request, ACCOUNTS.admin.username, ACCOUNTS.admin.password));
  expect((await request.get('/api/admin/staff', { headers: admin })).status()).toBe(403);
  expect((await request.get('/api/orders', { headers: admin })).status()).toBe(200);
  const stock = bearer(await tokenOf(request, ACCOUNTS.stockManager.username, ACCOUNTS.stockManager.password));
  expect((await request.put('/api/products/1', { headers: stock, data: { stock: 40 } })).status()).toBe(200);
  expect((await request.get('/api/orders', { headers: stock })).status()).toBe(403);
});

test('switching an account off logs it out at once and stops its logins; on again, it works', async ({ request }) => {
  const owner = bearer(await ownerToken(request));
  const list = (await (await request.get('/api/admin/staff', { headers: owner })).json()) as { staff: { id: number; username: string }[] };
  const counter = list.staff.find((account) => account.username === 'counter')!;
  const token = await tokenOf(request, 'counter', PASSWORD);

  const off = await request.patch(`/api/admin/staff/${counter.id}`, { headers: owner, data: { active: false } });
  expect(off.status(), await off.text()).toBe(200);
  expect((await request.get('/api/admin/session', { headers: bearer(token) })).status()).toBe(401);
  expect((await request.get('/api/orders', { headers: bearer(token) })).status()).toBe(401);
  const login = await request.post('/api/admin/login', { data: { username: 'counter', password: PASSWORD } });
  expect(login.status()).toBe(401);
  expect(((await login.json()) as { message: string }).message).toContain('switched off');

  expect((await request.patch(`/api/admin/staff/${counter.id}`, { headers: owner, data: { active: true } })).status()).toBe(200);
  await tokenOf(request, 'counter', PASSWORD);

  // A new password works; the old one doesn't.
  expect((await request.post(`/api/admin/staff/${counter.id}/password`, { headers: owner, data: { password: 'brandnewpass' } })).status()).toBe(200);
  expect((await request.post('/api/admin/login', { data: { username: 'counter', password: PASSWORD } })).status()).toBe(401);
  await tokenOf(request, 'counter', 'brandnewpass');
});

test('the owner keeps their own account and the last super admin; deleted accounts can’t log in', async ({ request }) => {
  const owner = bearer(await ownerToken(request));
  const list = (await (await request.get('/api/admin/staff', { headers: owner })).json()) as { staff: { id: number; username: string; self: boolean }[] };
  const self = list.staff.find((account) => account.self)!;
  for (const response of [
    await request.patch(`/api/admin/staff/${self.id}`, { headers: owner, data: { active: false } }),
    await request.patch(`/api/admin/staff/${self.id}`, { headers: owner, data: { role: 'admin' } }),
    await request.delete(`/api/admin/staff/${self.id}`, { headers: owner }),
  ]) {
    expect(response.status()).toBe(422);
  }
  // Another super admin can be made; the owner can then demote them, never leave none.
  const second = await createAccount(request, 'deputy', 'super_admin');
  expect((await request.patch(`/api/admin/staff/${second}`, { headers: owner, data: { role: 'admin' } })).status()).toBe(200);

  const stocker = list.staff.find((account) => account.username === 'stocker')!;
  expect((await request.delete(`/api/admin/staff/${stocker.id}`, { headers: owner })).status()).toBe(200);
  expect((await request.post('/api/admin/login', { data: { username: 'stocker', password: PASSWORD } })).status()).toBe(401);
});

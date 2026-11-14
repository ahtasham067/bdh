import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ACCOUNTS, loginAdmin, resetData } from './support';

// Deleting a product or category archives it (docs/SECURITY_AUDIT.md, F-16): it leaves the shop,
// the admin's lists, the sitemap and the cart, but stays in the database; only the super admin sees
// it under Deleted items, and restores it. Everyone else is refused by the API itself.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);

async function tokenOf(request: APIRequestContext, account: { username: string; password: string }): Promise<string> {
  const response = await request.post('/api/admin/login', { data: { username: account.username, password: account.password } });
  expect(response.status()).toBe(200);
  return ((await response.json()) as { token: string }).token;
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const productRow = (page: Page, name: string) => page.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });

test('an admin deletes a product: it leaves the shop, the cart and the sitemap', async ({ page, request }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products');
  await page.locator('#product-search').fill('Stapler');
  await productRow(page, 'Stapler').getByRole('button', { name: 'Delete Stapler' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('The super admin can restore it from Deleted items.');
  const deleted = page.waitForResponse((response) => response.url().endsWith('/api/products/8') && response.request().method() === 'DELETE');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  expect((await deleted).status()).toBe(200);
  await expect(productRow(page, 'Stapler')).toHaveCount(0);

  // Not in the shop, its page, search, the sitemap or a cart; the admin can't open it either.
  const listed = await (await request.get('/api/products?search=Stapler')).json();
  expect(listed.products).toEqual([]);
  expect((await request.get('/products/stapler')).status()).toBe(404);
  expect(await (await request.get('/sitemap.xml')).text()).not.toContain('/products/stapler');
  const quote = await (await request.post('/api/cart/quote', { data: { items: [{ id: 8, quantity: 1 }] } })).json();
  expect(quote.ok).toBe(false);
  expect(quote.lines[0].problems[0]).toContain('is no longer available');
  const token = await tokenOf(request, ACCOUNTS.admin);
  expect((await request.get('/api/products/8', { headers: bearer(token) })).status()).toBe(404);
});

test('deleted items are the super admin’s alone: admins, stock managers and customers are refused', async ({ page, request }) => {
  for (const account of [ACCOUNTS.admin, ACCOUNTS.stockManager]) {
    const headers = bearer(await tokenOf(request, account));
    expect((await request.get('/api/admin/archive/products', { headers })).status(), account.username).toBe(403);
    expect((await request.get('/api/admin/archive/categories', { headers })).status(), account.username).toBe(403);
    expect((await request.post('/api/admin/archive/products/8/restore', { headers })).status(), account.username).toBe(403);
  }
  const customer = await request.post('/api/auth/user-login', { data: { emailOrPhone: ACCOUNTS.ali.email, password: ACCOUNTS.ali.password } });
  const customerHeaders = bearer((await customer.json()).token);
  expect((await request.get('/api/admin/archive/products', { headers: customerHeaders })).status()).toBe(401);
  expect((await request.get('/api/admin/archive/products')).status()).toBe(401);

  // The admin's menu has no Deleted items, and the page says it isn't theirs.
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await expect(page.getByRole('navigation', { name: 'Admin menu' }).getByRole('link', { name: 'Deleted items' })).toHaveCount(0);
  await page.goto('/admin/deleted');
  await expect(page.locator('main')).toContainText('This page is for the super admin only.');
});

test('the super admin finds the deleted product and restores it', async ({ page, request }) => {
  await loginAdmin(page, ACCOUNTS.superAdmin.username, ACCOUNTS.superAdmin.password);
  await page.getByRole('navigation', { name: 'Admin menu' }).getByRole('link', { name: 'Deleted items' }).click();
  await expect(page).toHaveURL('/admin/deleted');
  const item = page.locator('li').filter({ has: page.getByRole('heading', { name: 'Stapler' }) });
  await expect(item).toContainText('by superadmin');
  await item.getByRole('button', { name: 'Restore Stapler' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Restore' }).click();
  await expect(page.locator('main').getByRole('status')).toHaveText('“Stapler” is back in the shop.');
  await expect(item).toHaveCount(0);

  await page.goto('/products/stapler');
  await expect(page.getByRole('heading', { level: 1, name: 'Stapler' })).toBeVisible();
  // Its sizes, prices and history came back with it.
  const token = await tokenOf(request, ACCOUNTS.admin);
  expect((await request.get('/api/products/8', { headers: bearer(token) })).status()).toBe(200);
});

test('categories: an empty one is archived and restored; a product waits for its category', async ({ page, request }) => {
  const admin = bearer(await tokenOf(request, ACCOUNTS.admin));
  const owner = bearer(await tokenOf(request, ACCOUNTS.superAdmin));
  const categoryId = async (name: string) => {
    const categories = (await (await request.get('/api/categories')).json()) as { id: number; name: string }[];
    return categories.find((category) => category.name === name)?.id;
  };

  // Art Supplies has no products: it is archived and leaves the shop.
  const artId = (await categoryId('Art Supplies'))!;
  expect((await request.delete(`/api/categories/${artId}`, { headers: admin })).status()).toBe(200);
  expect(await categoryId('Art Supplies')).toBeUndefined();
  expect((await request.get('/categories/art-supplies')).status()).toBe(404);

  // Legacy Category keeps its product: refused until the product is deleted.
  const legacyId = (await categoryId('Legacy Category'))!;
  expect((await request.delete(`/api/categories/${legacyId}`, { headers: admin })).status()).toBe(422);
  expect((await request.delete('/api/products/11', { headers: admin })).status()).toBe(200);
  expect((await request.delete(`/api/categories/${legacyId}`, { headers: admin })).status()).toBe(200);

  // The product can't come back before its category.
  const archived = await (await request.get('/api/admin/archive/products', { headers: owner })).json();
  const legacy = archived.products.find((product: { name: string }) => product.name === 'Legacy Product');
  expect(legacy).toMatchObject({ category: 'Legacy Category', categoryDeleted: true });
  const early = await request.post(`/api/admin/archive/products/${legacy.id}/restore`, { headers: owner });
  expect(early.status()).toBe(422);
  expect((await early.json()).message).toBe('Restore the category “Legacy Category” first: “Legacy Product” belongs to it.');

  // A live category may take an archived one's name; the archived one then can't come back as is.
  const created = await request.post('/api/categories', { headers: admin, multipart: { 'category[name]': 'Art Supplies' } });
  expect(created.status()).toBe(201);
  const categories = await (await request.get('/api/admin/archive/categories', { headers: owner })).json();
  const oldArt = categories.categories.find((category: { name: string }) => category.name === 'Art Supplies');
  const clash = await request.post(`/api/admin/archive/categories/${oldArt.id}/restore`, { headers: owner });
  expect(clash.status()).toBe(422);
  expect((await clash.json()).message).toBe('A category named “Art Supplies” already exists. Rename or delete it first.');

  // In the Deleted items page: restore the category, then its product.
  await loginAdmin(page, ACCOUNTS.superAdmin.username, ACCOUNTS.superAdmin.password);
  await page.goto('/admin/deleted');
  await page.getByRole('button', { name: 'Categories', exact: true }).click();
  await page.getByRole('button', { name: 'Restore Legacy Category' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Restore' }).click();
  await expect(page.locator('main').getByRole('status')).toHaveText('The category “Legacy Category” is restored.');
  await page.getByRole('button', { name: 'Products', exact: true }).click();
  await page.getByRole('button', { name: 'Restore Legacy Product' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Restore' }).click();
  await expect(page.locator('main').getByRole('status')).toHaveText('“Legacy Product” is back in the shop.');
  expect((await request.get('/products/legacy-product')).status()).toBe(200);
});

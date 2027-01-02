import { expect, test } from '@playwright/test';
import { ACCOUNTS, adminToken, chooseCategory, chooseCity, flatRateCard, loginAdmin, resetData } from './support';

// Smoke tests (@smoke): the paths the shop can't live without, run on every pull request and before every
// deploy (docs/CI.md) so a broken one fails in minutes: browsing (home, products, category, brand,
// product), the cart, checkout (its delivery step, cash on delivery, PayFast's sandbox mock), and the
// admin's login and product add.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);
test.afterAll(resetData);

test('home, category, brand and product pages @smoke', async ({ page, request }) => {
  const admin = { Authorization: `Bearer ${await adminToken(request)}` };
  const brand = await request.post('/api/brands', { headers: admin, data: { brand: { name: 'Smoke Brand' } } });
  expect(brand.status()).toBe(201);
  const { id } = (await brand.json()) as { id: number };
  const assigned = await request.put('/api/products/1', { headers: admin, multipart: { 'product[brand_id]': String(id) } });
  expect(assigned.ok()).toBe(true);

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.goto('/products');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('main [data-view] article').first()).toBeVisible();
  await page.goto('/categories/stationery');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Stationery');
  await expect(page.locator('main [data-view] article').first()).toBeVisible();
  await page.goto('/brands/smoke-brand');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Smoke Brand');
  await expect(page.locator('main [data-view] article')).toHaveCount(1);
  await page.locator('main [data-view] article').getByRole('link', { name: 'Blue Ball Pen' }).click();
  await expect(page).toHaveURL('/products/blue-ball-pen');
  await expect(page.locator('main').getByRole('link', { name: 'Smoke Brand' })).toHaveAttribute('href', '/brands/smoke-brand');
});

test('add to cart and check out with cash on delivery @smoke', async ({ page }) => {
  await flatRateCard(89);
  await page.goto('/products/geometry-box');
  await page.locator('main').getByRole('button', { name: 'Add to Cart' }).first().click();
  await page.goto('/cart');
  await expect(page.locator('main')).toContainText('Geometry Box');
  await page.goto('/checkout');

  // The delivery step: delivery is chosen at first, pickup is free, and a delivery is priced once its city is known.
  const delivery = page.getByRole('radio', { name: /^Delivery/ });
  const pickup = page.getByRole('radio', { name: /^Pickup from shop/ });
  await expect(delivery).toBeChecked();
  await pickup.check();
  await expect(page.getByRole('radio', { name: /^Pickup from shop Free/ })).toBeChecked();
  await expect(page.locator('#city')).toHaveCount(0);
  await delivery.check();

  await page.getByLabel('Full name *').fill('Smoke Guest');
  await page.getByLabel('Phone number *').fill('03009990001');
  await page.getByLabel('Address *').fill('House 4, Street 9, Farid Town near the park');
  await chooseCity(page, 'Sahiwal');
  await expect(page.getByRole('radio', { name: /^Delivery ₨89/ })).toBeChecked();
  await expect(page.locator('aside')).toContainText('₨89');
  await page.getByRole('button', { name: 'Place order', exact: true }).click();
  await expect(page).toHaveURL(/\/order-confirmation\/\d+#t=/);
  await expect(page.locator('main')).toContainText('Order confirmed!');
});

test('check out with PayFast (sandbox) @smoke', async ({ page }) => {
  await page.goto('/products/geometry-box');
  await page.locator('main').getByRole('button', { name: 'Add to Cart' }).first().click();
  await page.goto('/checkout');
  await page.getByLabel('Full name *').fill('Smoke Payer');
  await page.getByLabel('Phone number *').fill('03009990002');
  await page.getByLabel('Address *').fill('House 4, Street 9, Farid Town near the park');
  await chooseCity(page, 'Sahiwal');
  await page.getByRole('radio', { name: 'Easypaisa' }).check();
  await page.getByRole('button', { name: 'Place order and pay' }).click();
  await page.getByRole('button', { name: 'Pay' }).click();
  await expect(page.getByRole('heading', { name: 'Payment received' })).toBeVisible();
});

test('the admin logs in and adds a product @smoke', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products/new');
  await page.locator('#name').fill('Smoke Test Pencil');
  await chooseCategory(page, 'Stationery');
  await page.locator('#stock').fill('10');
  await page.locator('#cost').fill('15');
  await page.locator('#product-price').fill('25');
  await page.getByRole('button', { name: 'Create product' }).click();
  await expect(page).toHaveURL('/admin/products');
  const found = await (await page.request.get('/api/products?search=Smoke%20Test%20Pencil')).json();
  expect(found.products.map((product: { name: string }) => product.name)).toContain('Smoke Test Pencil');
});

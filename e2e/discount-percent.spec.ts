import { expect, test, type APIRequestContext } from '@playwright/test';
import { ACCOUNTS, adminToken, loginAdmin, resetData } from './support';

// Percentage discounts: in the product form a discount is a discounted price or a "% off". A
// percentage gives the discounted price in whole rupees, follows the price when it changes, and the
// storefront, the cart and orders charge it like any discount. Packs take one too.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);
test.afterAll(resetData);

const api = async (request: APIRequestContext, id: number, admin = false) =>
  (await (await request.get(`/api/products/${id}`, admin ? { headers: { Authorization: `Bearer ${await adminToken(request)}` } } : {})).json()) as Record<string, unknown>;

test('the admin gives a product 10% off in the form; customers see and pay the lower price', async ({ page, request }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products/1');
  const discount = page.getByRole('group', { name: 'Discount as' });
  await discount.getByRole('button', { name: '% off' }).click();
  await expect(discount.getByRole('button', { name: '% off' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Discount (% off)').fill('10');
  await expect(page.getByText('Customers pay ₨45.')).toBeVisible();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL(/\/admin\/products(\?|$)/);

  expect(await api(request, 1)).toMatchObject({ price: '45.0', sellingPrice: '50.0', hasDiscount: true, discountPercentage: '10.0' });
  // The percentage is the admin's to see (the form loads it back); customers get the prices only.
  expect(await api(request, 1)).not.toHaveProperty('discountPercent');
  expect((await api(request, 1, true)).discountPercent).toBe(10);

  await page.goto('/admin/products/1');
  await expect(page.getByLabel('Discount (% off)')).toHaveValue('10');

  await page.goto('/products/blue-ball-pen');
  const main = page.locator('main');
  await expect(main).toContainText('₨45');
  await expect(main.locator('s').first()).toHaveText('₨50');
  await main.getByRole('button', { name: 'Add to cart' }).click();
  await page.goto('/cart');
  await expect(page.getByRole('complementary')).toContainText('₨45');
});

test('a new price moves a percentage discount; switching back to a price keeps that price', async ({ page, request }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products/1');
  await page.locator('#product-price').fill('60');
  await expect(page.getByText('Customers pay ₨54.')).toBeVisible();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL(/\/admin\/products(\?|$)/);
  expect(await api(request, 1)).toMatchObject({ price: '54.0', sellingPrice: '60.0' });

  await page.goto('/admin/products/1');
  await page.getByRole('group', { name: 'Discount as' }).getByRole('button', { name: 'Price' }).click();
  await page.getByLabel('Discount (₨)').fill('40');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL(/\/admin\/products(\?|$)/);
  expect(await api(request, 1)).toMatchObject({ price: '40.0', sellingPrice: '60.0' });
  expect(await api(request, 1, true)).not.toHaveProperty('discountPercent');
});

test('a pack takes a percentage too; bad percentages are refused', async ({ request }) => {
  const headers = { Authorization: `Bearer ${await adminToken(request)}` };
  const saved = await request.put('/api/products/3', {
    headers,
    multipart: { 'product[sell_pack]': 'true', 'product[pack_size]': '10', 'product[pack_price]': '900', 'product[pack_discount_percent]': '12.5' },
  });
  expect(saved.ok(), await saved.text()).toBe(true);
  // 12.5% off 900 is 787.50, to the paisa (only a bill's total is rounded to whole rupees).
  expect(await api(request, 3)).toMatchObject({ packSize: 10, packSellingPrice: '900.0', packPrice: '787.5', packHasDiscount: true });

  const refused = await request.put('/api/products/3', { headers, multipart: { 'product[discount_percent]': '100' } });
  expect(refused.status()).toBe(422);
  expect(JSON.stringify(await refused.json())).toContain('Discount percent must be more than 0 and less than 100');
});

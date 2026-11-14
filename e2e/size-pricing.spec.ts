import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, chooseCategory, loginAdmin, loginCustomer, resetData } from './support';

// Sizes priced in their own row (DESIGN.md §7 "Product form"): each size is its name and price in
// step 2, its stock, discounts and packs in step 3. An Urdu register in 50, 100, 150 and 200 pages,
// each at its own price, from the form to the product page, the cart and an order.
// Each test builds on the one before it.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);

const PRODUCT = 'E2E Urdu Register';
const SIZES = [
  ['50', '50'],
  ['100', '100'],
  ['150', '150'],
  ['200', '200'],
] as const;

const rows = (page: Page) => page.locator('li[aria-label^="Size"]');
const row = (page: Page, name: string) => page.getByRole('listitem', { name: `Size "${name}"`, exact: true });
const card = (page: Page, name: string) => page.getByRole('listitem', { name: `Stock and prices of Size "${name}"` });
/** A size button's second line: its price, where a code used to be. */
const secondLine = (button: ReturnType<Page['locator']>) => button.locator(':scope > span').nth(1);
/** The price the product page shows above the choices. */
const shownPrice = (page: Page) => page.locator('main span[class*="text-[32px]"]').first();

interface SizeJson {
  sizeName: string;
  sizeCode: string;
  sku: string | null;
  price: string;
}

async function sizesOf(page: Page, search: string): Promise<SizeJson[]> {
  const listed = await (await page.request.get(`/api/products?search=${encodeURIComponent(search)}&include_sizes=true`)).json();
  return listed.products[0].sizes;
}

test('the admin adds sizes as a size and a price each', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products/new');
  await page.locator('#name').fill(PRODUCT);
  await chooseCategory(page, 'Stationery');
  await page.getByRole('switch', { name: 'Comes in sizes' }).click();

  for (const [index, [name, price]] of SIZES.entries()) {
    if (index > 0) await page.getByRole('button', { name: 'Add size' }).click();
    const added = rows(page).nth(index);
    // Two fields: no size code or SKU.
    await expect(added.getByRole('textbox')).toHaveCount(2);
    await added.getByLabel('Size', { exact: true }).fill(name);
    await added.getByLabel('Price (₨)').fill(price);
    await card(page, name).getByLabel('Stock (pieces)').fill('20');
  }
  // Step 3 shows the price typed in step 2.
  await expect(card(page, '150')).toContainText('Price ₨150, set in step 2.');

  // A size without its price is caught before saving, its row marked.
  await row(page, '50').getByLabel('Price (₨)').fill('');
  await page.getByRole('button', { name: 'Create product' }).click();
  await expect(page.locator('main').getByRole('alert')).toHaveText('Size "50": enter the single piece price.');
  await expect(row(page, '50')).toHaveClass(/border-sale/);
  await row(page, '50').getByLabel('Price (₨)').fill('50');

  await page.getByRole('button', { name: 'Create product' }).click();
  await expect(page).toHaveURL('/admin/products');

  // Each size at its own price; its code is its name, and it has no SKU.
  const sizes = await sizesOf(page, PRODUCT);
  expect(sizes.map(({ sizeName, sizeCode, sku, price }) => ({ sizeName, sizeCode, sku, price }))).toEqual(
    SIZES.map(([name, price]) => ({ sizeName: name, sizeCode: name, sku: null, price: `${price}.0` })),
  );
});

test('the product page shows each size at its price, and the chosen one goes through to the order', async ({ page }) => {
  await page.goto('/products/e2e-urdu-register');
  const group = page.getByRole('group', { name: 'Sizes' });
  for (const [name, price] of SIZES) {
    // The size, then its price: no code under the name.
    const button = group.getByRole('button', { name: new RegExp(`^${name}`) });
    await expect(button.locator(':scope > span').first()).toHaveText(name);
    await expect(secondLine(button)).toHaveText(`₨${price}`);
  }
  await expect(page.locator('main')).toContainText('From');
  await expect(shownPrice(page)).toHaveText('₨50');
  await group.getByRole('button', { name: /^150/ }).click();
  await expect(shownPrice(page)).toHaveText('₨150');
  await group.getByRole('button', { name: /^200/ }).click();
  await expect(shownPrice(page)).toHaveText('₨200');
  await group.getByRole('button', { name: /^150/ }).click();
  await expect(shownPrice(page)).toHaveText('₨150');

  await page.locator('main').getByRole('button', { name: 'One more', exact: true }).click();
  await page.locator('main').getByRole('button', { name: 'Add to cart' }).click();
  await page.goto('/cart');
  const line = page.locator('main li').filter({ hasText: PRODUCT });
  await expect(line).toContainText('150');
  await expect(line).toContainText('₨300');

  await loginCustomer(page, ACCOUNTS.ali.email, ACCOUNTS.ali.password, '/checkout');
  await expect(page.locator('aside')).toContainText(PRODUCT);
  await expect(page.locator('aside')).toContainText('₨300');
  await page.getByLabel('Address *').fill('7 Register Road, Sahiwal');
  await page.locator('button[aria-pressed]').first().click();
  await page.getByRole('button', { name: 'Place Order' }).click();
  await expect(page).toHaveURL(/\/order-confirmation\/\d+/);
  await expect(page.locator('main')).toContainText(PRODUCT);
  await expect(page.locator('main')).toContainText('150');
  await expect(page.locator('main')).toContainText('₨300');
});

test('editing: a size changes its price, another is removed', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  const { products } = await (await page.request.get(`/api/products?search=${encodeURIComponent(PRODUCT)}`)).json();
  await page.goto(`/admin/products/${products[0].id}`);
  await expect(row(page, '100').getByLabel('Price (₨)')).toHaveValue('100');
  await row(page, '100').getByLabel('Price (₨)').fill('110');
  await row(page, '200').getByRole('button', { name: 'Remove Size "200"' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL('/admin/products');

  await page.goto('/products/e2e-urdu-register');
  const group = page.getByRole('group', { name: 'Sizes' });
  await expect(group.getByRole('button')).toHaveCount(3);
  await expect(group.getByRole('button', { name: /^100/ })).toContainText('₨110');
  await group.getByRole('button', { name: /^100/ }).click();
  await expect(shownPrice(page)).toHaveText('₨110');
});

test('a product saved in the new form keeps the size codes and SKUs it had', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products/5');
  await expect(row(page, 'Small').getByRole('textbox')).toHaveCount(2);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL('/admin/products');
  const sizes = await sizesOf(page, 'Marker Set');
  expect(sizes.map(({ sizeName, sizeCode, sku }) => ({ sizeName, sizeCode, sku }))).toEqual([
    { sizeName: 'Small', sizeCode: 'S', sku: 'MS-S' },
    { sizeName: 'Medium', sizeCode: 'M', sku: 'MS-M' },
  ]);
  // The shop no longer shows the codes.
  await page.goto('/products/marker-set');
  await expect(secondLine(page.getByRole('group', { name: 'Sizes' }).getByRole('button', { name: /^Small/ }))).toHaveText('₨200');
});

test('a size sold only in packs has no price in its row; on a phone, size and price share a line', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products/new');
  await page.getByRole('switch', { name: 'Comes in sizes' }).click();
  const first = rows(page).nth(0);
  await first.getByLabel('Size', { exact: true }).fill('A4');
  const [size, price] = [(await first.getByLabel('Size', { exact: true }).boundingBox())!, (await first.getByLabel('Price (₨)').boundingBox())!];
  expect(Math.abs(size.y - price.y)).toBeLessThan(2);
  expect(price.x).toBeGreaterThan(size.x + size.width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  await card(page, 'A4').getByRole('checkbox', { name: 'Sell single pieces' }).uncheck();
  await expect(first.getByLabel('Price (₨)')).toBeDisabled();
  await expect(first).toContainText('Sold in packs: its pack price is in step 3.');
  await card(page, 'A4').getByRole('checkbox', { name: 'Sell single pieces' }).check();
  await expect(first.getByLabel('Price (₨)')).toBeEnabled();
});

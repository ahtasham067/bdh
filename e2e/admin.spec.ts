import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, chooseCategory, chooseCity, loginAdmin, loginCustomer, resetData } from './support';

// Inventory AD1–AD16: the admin panel for both roles, including the fixes F-1…F-6.
test.beforeAll(resetData);

// A 1×1 PNG for the image uploads.
const IMAGE = {
  name: 'e2e.png',
  mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'),
};

/** A row of the admin products table, by the product's name link (a draft's cell also says "Hidden"). */
function productRow(page: Page, name: string) {
  return page.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });
}

function categoryCard(page: Page, name: string) {
  return page
    .locator('div')
    .filter({ has: page.getByRole('heading', { name, exact: true }) })
    .filter({ has: page.getByRole('link', { name: 'Edit' }) })
    .last();
}

/** A size's row in the product form's Variants step (labelled `Size "<name>"`; its heading adds "· inactive" when it is). */
function sizeCard(page: Page, name: string) {
  return page.getByRole('listitem', { name: `Size "${name}"`, exact: true });
}

/** A size's card in the Stock & pricing step. */
function pricingCard(page: Page, name: string) {
  return page.getByRole('listitem', { name: `Stock and prices of Size "${name}"`, exact: true });
}

test('stock manager sees no orders or settings and cannot delete products', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.stockManager.username, ACCOUNTS.stockManager.password);
  const menu = page.getByRole('navigation', { name: 'Admin menu' });
  await expect(menu.getByRole('link', { name: 'Categories' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Orders' })).toHaveCount(0);
  await expect(menu.getByRole('link', { name: 'Settings' })).toHaveCount(0);
  await page.goto('/admin/orders');
  await expect(page.locator('main')).toContainText('This page is for admins only.');

  await page.goto('/admin/products');
  await page.locator('#product-search').fill('Stapler');
  const row = productRow(page, 'Stapler');
  await row.getByRole('button', { name: 'Delete Stapler' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText("Your account doesn't have permission to delete this product.");
  await page.reload();
  await page.locator('#product-search').fill('Stapler');
  await expect(productRow(page, 'Stapler')).toBeVisible();
});

test('product create with image, edit, and delete from the products page', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.getByRole('link', { name: 'Add product' }).first().click();
  await expect(page).toHaveURL('/admin/products/new');
  await page.locator('#name').fill('E2E Notebook');
  await chooseCategory(page, 'Stationery');
  await page.locator('#description').fill('Made by the E2E suite');
  await page.locator('#stock').fill('7');
  await page.locator('#cost').fill('100');
  await page.locator('#product-price').fill('180');
  await page.locator('#product-images').setInputFiles(IMAGE);
  await page.getByRole('button', { name: 'Create product' }).click();
  await expect(page).toHaveURL('/admin/products');

  await page.goto('/products/e2e-notebook');
  await expect(page.getByRole('heading', { level: 1, name: 'E2E Notebook' })).toBeVisible();
  await expect(page.locator('main')).toContainText('₨180');
  // The upload's URL points at the mock Cloudinary's res.cloudinary.com, which the browser can't load
  // here, and the product page swaps a photo that fails for the product's illustration. So check the
  // server-rendered page carries the uploaded photo rather than waiting for it to paint.
  const html = await (await page.request.get('/products/e2e-notebook')).text();
  expect(html).toMatch(/<img(?=[^>]*alt="E2E Notebook")(?=[^>]*src="https:\/\/res\.cloudinary\.com\/)[^>]*>/);

  await page.goto('/admin/products');
  await page.locator('#product-search').fill('E2E Notebook');
  await productRow(page, 'E2E Notebook').getByRole('link', { name: 'Edit E2E Notebook' }).click();
  await expect(page.locator('#name')).toHaveValue('E2E Notebook');
  await expect(page.locator('#product-discount')).toHaveValue('');
  await page.locator('#product-price').fill('250');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL('/admin/products');

  await page.goto('/products/e2e-notebook');
  await expect(page.locator('main')).toContainText('₨250');

  await page.goto('/admin/products');
  await page.locator('#product-search').fill('E2E Notebook');
  await productRow(page, 'E2E Notebook').getByRole('button', { name: 'Delete E2E Notebook' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(productRow(page, 'E2E Notebook')).toHaveCount(0);
});

test('sizes in the product form: add, set default, remove', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products/5');
  await expect(page.getByRole('switch', { name: 'Comes in sizes' })).toBeChecked();
  await expect(sizeCard(page, 'Extra Large')).toContainText('inactive');

  await page.getByRole('button', { name: 'Add size' }).click();
  // The new size's row (labelled by its size; renaming it renames the row): its size and price,
  // then its stock in Stock & pricing.
  const added = page.locator('li[aria-label^="Size"]').last();
  await expect(added.getByRole('heading', { level: 4 })).toHaveText('Size 4');
  await added.getByLabel('Size', { exact: true }).fill('Jumbo');
  await added.getByLabel('Price (₨)').fill('400');
  await pricingCard(page, 'Jumbo').getByLabel('Stock (pieces)').fill('3');
  await sizeCard(page, 'Medium').getByRole('radio', { name: 'Default size' }).check();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL('/admin/products');

  await page.goto('/products/marker-set');
  // The new size is on sale; Medium (the default now) is out of stock.
  await expect(page.getByRole('button', { name: /^Jumbo/ })).toContainText('₨400');
  await expect(page.getByRole('button', { name: /^Medium/ })).toBeDisabled();

  await page.goto('/admin/products/5');
  await expect(sizeCard(page, 'Medium').getByRole('radio', { name: 'Default size' })).toBeChecked();
  await sizeCard(page, 'Jumbo').getByRole('button', { name: 'Remove Size "Jumbo"' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL('/admin/products');
  await page.goto('/products/marker-set');
  await expect(page.getByRole('button', { name: /^Jumbo/ })).toHaveCount(0);
});

test("featuring a product puts it in the home page's featured row", async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  const featured = page.getByRole('checkbox', { name: 'Featured on the home page' });
  const rail = page.getByRole('region', { name: 'Featured products' });
  const saveGlueStick = async (checked: boolean) => {
    await page.goto('/admin/products/4');
    await expect(page.locator('#name')).toHaveValue('Glue Stick');
    await expect(featured).toBeChecked({ checked: !checked });
    await featured.setChecked(checked);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page).toHaveURL('/admin/products');
  };

  await saveGlueStick(true);
  await page.goto('/');
  await expect(rail.getByRole('heading', { name: 'Glue Stick', exact: true })).toBeVisible();

  await saveGlueStick(false);
  await page.goto('/');
  await expect(rail.getByRole('heading', { name: 'Blue Ball Pen', exact: true })).toBeVisible();
  await expect(rail.getByRole('heading', { name: 'Glue Stick', exact: true })).toHaveCount(0);
});

test('categories: create with image, edit, delete; delete with products is refused (F-4)', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/categories/new');
  await page.locator('input[name="name"]').fill('E2E Category');
  await page.locator('textarea[name="description"]').fill('First description');
  await page.locator('input[name="image"]').setInputFiles(IMAGE);
  await page.getByRole('button', { name: 'Create Category' }).click();
  await expect(page).toHaveURL('/admin/categories');
  await expect(page.getByRole('heading', { name: 'E2E Category' })).toBeVisible();

  await categoryCard(page, 'E2E Category').getByRole('link', { name: 'Edit' }).click();
  await expect(page.locator('input[name="name"]')).toHaveValue('E2E Category');
  await page.locator('textarea[name="description"]').fill('Second description');
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await expect(page).toHaveURL('/admin/categories');
  await expect(categoryCard(page, 'E2E Category')).toContainText('Second description');

  await categoryCard(page, 'Stationery').getByRole('button').last().click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('First delete products against this category.')).toBeVisible();

  await categoryCard(page, 'E2E Category').getByRole('button').last().click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { name: 'E2E Category' })).toHaveCount(0);
});

async function manualOrder(page: Page, customer: { name: string; phone: string; email?: string; address: string }): Promise<{ orderId?: string }> {
  await page.goto('/admin/orders/new');
  await page.locator('#name').fill(customer.name);
  await page.locator('#phone').fill(customer.phone);
  if (customer.email) await page.locator('#email').fill(customer.email);
  await page.locator('#address').fill(customer.address);
  await chooseCity(page, 'Sahiwal');
  await page.getByPlaceholder('Search products...').fill('Geometry');
  await page.getByRole('button', { name: 'Add Geometry Box' }).click();
  await page
    .getByRole('button', { name: /Today|Tomorrow/ })
    .first()
    .click();
  const created = page.waitForResponse((r) => r.url().endsWith('/api/orders') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Create Order' }).click();
  return (await created).json();
}

test('manual phone orders (F-6): existing customer by email, and a walk-in guest', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/orders');
  await page.locator('main').getByRole('link', { name: 'New manual order' }).click();
  await expect(page).toHaveURL('/admin/orders/new');

  const { orderId } = await manualOrder(page, { name: ACCOUNTS.ali.name, phone: ACCOUNTS.ali.phone, email: ACCOUNTS.ali.email, address: '7 Phone Order Lane' });
  expect(orderId).toMatch(/^\d+$/);
  await expect(page.getByText(`Order #${orderId} created. Opening its details...`)).toBeVisible();
  // The new order opens on its own page.
  await expect(page).toHaveURL(`/admin/orders/${orderId}`);
  await expect(page.getByRole('heading', { name: `Order #${orderId}` })).toBeVisible();

  const walkIn = await manualOrder(page, { name: 'Walk-in E2E', phone: '03449990000', address: '9 Counter Street' });
  await expect(page.getByText(`Order #${walkIn.orderId} created. Opening its details...`)).toBeVisible();

  // The customer sees the phone order under My Orders.
  await loginCustomer(page, ACCOUNTS.ali.email, ACCOUNTS.ali.password, '/orders');
  await expect(page.locator('main')).toContainText(`Order #${orderId}`);
});

test('manual order for a known phone without its email fails, as in Rails (D-12)', async ({ page }) => {
  // The page sends `<phone>@phoneorder.local` when the email is blank, so the phone lookup never
  // runs and creating the guest hits the phone uniqueness validation.
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await manualOrder(page, { name: ACCOUNTS.sara.name, phone: ACCOUNTS.sara.phone, address: 'Anywhere' });
  await expect(page.locator('main').getByRole('alert')).toHaveText(
    'Something went wrong on our end while trying to create this order. Please try again in a moment.',
  );
});

test('orders page: status update persists, status filter', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/orders');
  // Newest first: the walk-in order heads the list.
  const first = page.getByRole('row').nth(1);
  await expect(first).toContainText('Walk-in E2E');
  await expect(first).toContainText('Geometry Box × 1');
  const update = page.waitForResponse((r) => r.url().includes('/api/orders/') && r.request().method() === 'PUT');
  await first.getByRole('combobox').selectOption('delivered');
  expect((await update).status()).toBe(200);
  await page.reload();
  await expect(page.getByRole('row').nth(1).getByRole('combobox')).toHaveValue('delivered');

  await page.locator('#status-filter').selectOption('delivered');
  const statuses = page.getByRole('row').getByRole('combobox');
  await expect(statuses.first()).toHaveValue('delivered');
  for (const value of await statuses.evaluateAll((els) => els.map((el) => (el as HTMLSelectElement).value))) expect(value).toBe('delivered');
});

test('import / export: the export imports back unchanged; delete from the products page (F-3)', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/import-export');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Excel file' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^products_\d{4}-\d{2}-\d{2}\.xlsx$/);
  const exported = test.info().outputPath(download.suggestedFilename());
  await download.saveAs(exported);

  await page.locator('#import-file').setInputFiles(exported);
  await page.getByRole('button', { name: 'Import file' }).click();
  await expect(page.locator('main').getByRole('status').filter({ hasText: 'Import complete' })).toContainText('unchanged');
  await expect(page.locator('main').getByRole('alert')).toHaveCount(0);

  await page.goto('/admin/products');
  await expect(productRow(page, 'Eraser')).toBeVisible();
  await productRow(page, 'Eraser').getByRole('button', { name: 'Delete Eraser' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(productRow(page, 'Eraser')).toHaveCount(0);
  await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
});

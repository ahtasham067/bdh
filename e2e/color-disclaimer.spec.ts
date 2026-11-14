import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, loginAdmin, resetData } from './support';

// The color disclaimer, per product: the admin turns it on or off with the product form's colors, and
// the product page and the quick-add dialog show it only for a product with colors that has it on.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);

const DISCLAIMER = 'Product colors may vary slightly from the images';
const setting = (page: Page) => page.getByRole('checkbox', { name: 'Show color variation disclaimer' });
const productJson = async (page: Page, id: number) => (await page.request.get(`/api/products/${id}`)).json();

/** Red Notebook (2) on the storefront: its page, then its card's dialog. Whether each shows the disclaimer. */
async function storefrontShows(page: Page): Promise<{ page: number; dialog: number }> {
  await page.goto('/products/red-notebook');
  const main = page.locator('main');
  await expect(main.getByRole('group', { name: 'Colors' })).toBeVisible();
  const onPage = await main.getByText(DISCLAIMER).count();

  await page.goto('/products?search=Notebook');
  await page.getByRole('button', { name: 'Choose color for Red Notebook' }).click();
  const dialog = page.getByRole('dialog', { name: 'Red Notebook' });
  await expect(dialog.getByRole('group', { name: 'Colors' })).toBeVisible();
  const inDialog = await dialog.getByText(DISCLAIMER).count();
  await dialog.getByRole('button', { name: 'Close' }).click();
  return { page: onPage, dialog: inDialog };
}

test('a new product has the setting only once it has a color, and off', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products/new');
  await expect(page.getByRole('button', { name: 'Add color' })).toBeVisible();
  await expect(setting(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Add color' }).click();
  await expect(setting(page)).toBeVisible();
  await expect(setting(page)).not.toBeChecked();
});

test('turned on, it is saved, shown again in the form, and shown once on the product page and in the dialog', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products/2');
  await page.getByRole('button', { name: 'Add color' }).click();
  await page.getByRole('textbox', { name: 'Name of color 1' }).fill('Pink');
  await page.getByRole('button', { name: 'Add color' }).click();
  await page.getByRole('textbox', { name: 'Name of color 2' }).fill('Blue');
  await expect(setting(page)).not.toBeChecked();
  await setting(page).check();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL('/admin/products');

  await page.goto('/admin/products/2');
  await expect(page.getByRole('textbox', { name: 'Name of color 2' })).toHaveValue('Blue');
  await expect(setting(page)).toBeChecked();
  expect(await productJson(page, 2)).toMatchObject({ colors: [{ name: 'Pink' }, { name: 'Blue' }], colorDisclaimer: true });

  expect(await storefrontShows(page)).toEqual({ page: 1, dialog: 1 });
  await page.goto('/products/red-notebook');
  // On the product page it is a note under the colors.
  await expect(page.locator('main').getByRole('status').filter({ hasText: DISCLAIMER })).toBeVisible();
});

test('turned off, it is gone from both and stays off; the colors stay', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products/2');
  await setting(page).uncheck();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL('/admin/products');

  await page.goto('/admin/products/2');
  await expect(page.getByRole('textbox', { name: 'Name of color 1' })).toHaveValue('Pink');
  await expect(setting(page)).not.toBeChecked();
  expect(await productJson(page, 2)).toMatchObject({ colors: [{ name: 'Pink' }, { name: 'Blue' }], colorDisclaimer: false });

  expect(await storefrontShows(page)).toEqual({ page: 0, dialog: 0 });
});

test('removing the colors removes the setting; a product without colors shows no disclaimer', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products/2');
  await setting(page).check();
  await page.getByRole('button', { name: 'Remove Pink' }).click();
  await page.getByRole('button', { name: 'Remove Blue' }).click();
  await expect(setting(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL('/admin/products');

  // Without colors the product keeps the response it always had.
  const json = await productJson(page, 2);
  expect(json).not.toHaveProperty('colors');
  expect(json).not.toHaveProperty('colorDisclaimer');

  for (const path of ['/products/red-notebook', '/products/blue-ball-pen']) {
    await page.goto(path);
    await expect(page.locator('main').getByRole('button', { name: 'Add to cart' })).toBeVisible();
    await expect(page.locator('main').getByText(DISCLAIMER)).toHaveCount(0);
  }

  // Colors again: the setting starts off, whatever was ticked before they were removed.
  await page.goto('/admin/products/2');
  await page.getByRole('button', { name: 'Add color' }).click();
  await expect(setting(page)).not.toBeChecked();
});

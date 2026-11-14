import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ACCOUNTS, cloudinaryCalls, failCloudinaryDestroy, loginAdmin, resetData } from './support';

// Deleted items: the super admin restores archived products or deletes them permanently, one at a
// time or a selection at once, after a confirmation. A permanent delete removes the product's image
// from Cloudinary (the test stack's mock) first: when that fails, nothing is deleted. A restore never
// touches the image. Everyone else is refused by the API itself.
test.describe.configure({ mode: 'serial' });

async function tokenOf(request: APIRequestContext, account: { username: string; password: string }): Promise<string> {
  const response = await request.post('/api/admin/login', { data: { username: account.username, password: account.password } });
  expect(response.status()).toBe(200);
  return ((await response.json()) as { token: string }).token;
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
/** The public id of a (mock) Cloudinary image URL: …/upload/v1/<public id>.<format>. */
const publicIdOf = (url: string) => /\/upload\/v\d+\/(.+)\.\w+$/.exec(url)![1];
/** Images the Cloudinary mock deleted since this file started (earlier files may have deleted some). */
const destroyed = async () => (await cloudinaryCalls()).slice(callsBefore).filter((call) => call.action === 'destroy').map((call) => call.publicId);
const item = (page: Page, name: string) => page.locator('main li').filter({ has: page.getByRole('heading', { name, exact: true }) });

let images: { pen: string; markers: string };
let callsBefore = 0;

test.beforeAll(async ({ playwright }) => {
  await resetData();
  callsBefore = (await cloudinaryCalls()).length;
  const request = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });
  const admin = bearer(await tokenOf(request, ACCOUNTS.admin));
  const pen = await (await request.get('/api/products/1')).json();
  const markers = await (await request.get('/api/products/5')).json();
  images = { pen: publicIdOf(pen.image), markers: publicIdOf(markers.image) };
  // Archived by an admin: Blue Ball Pen, Stapler, Eraser, Glue Stick, Geometry Box, Marker Set, and
  // Legacy Product with its category.
  for (const id of [1, 8, 7, 4, 3, 5, 11]) expect((await request.delete(`/api/products/${id}`, { headers: admin })).status()).toBe(200);
  const categories = (await (await request.get('/api/categories')).json()) as { id: number; name: string }[];
  const legacy = categories.find((category) => category.name === 'Legacy Category')!;
  expect((await request.delete(`/api/categories/${legacy.id}`, { headers: admin })).status()).toBe(200);
  await request.dispose();
});

test('only the super admin restores or deletes permanently, and only products in Deleted items', async ({ request }) => {
  for (const account of [ACCOUNTS.admin, ACCOUNTS.stockManager]) {
    const headers = bearer(await tokenOf(request, account));
    expect((await request.delete('/api/admin/archive/products/8', { headers })).status(), account.username).toBe(403);
    expect((await request.post('/api/admin/archive/products/bulk', { headers, data: { action: 'delete', ids: [8] } })).status(), account.username).toBe(403);
    expect((await request.post('/api/admin/archive/products/bulk', { headers, data: { action: 'restore', ids: [8] } })).status(), account.username).toBe(403);
  }
  const customer = await request.post('/api/auth/user-login', { data: { emailOrPhone: ACCOUNTS.ali.email, password: ACCOUNTS.ali.password } });
  expect((await request.delete('/api/admin/archive/products/8', { headers: bearer((await customer.json()).token) })).status()).toBe(401);
  expect((await request.delete('/api/admin/archive/products/8')).status()).toBe(401);
  expect((await request.post('/api/admin/archive/products/bulk', { data: { action: 'delete', ids: [8] } })).status()).toBe(401);

  // A live product is never deleted this way, alone or in a selection.
  const owner = bearer(await tokenOf(request, ACCOUNTS.superAdmin));
  const live = await request.delete('/api/admin/archive/products/2', { headers: owner });
  expect(live.status()).toBe(404);
  expect((await live.json()).message).toBe('This item is not in Deleted items.');
  const bulk = await (await request.post('/api/admin/archive/products/bulk', { headers: owner, data: { action: 'delete', ids: [2] } })).json();
  expect(bulk).toMatchObject({ succeeded: 0, failed: 1, results: [{ id: 2, ok: false, message: 'This item is not in Deleted items.' }] });
  expect((await request.get('/api/products/2')).status()).toBe(200);

  // Requests that aren't a selection.
  for (const data of [{ action: 'delete', ids: [] }, { action: 'delete', ids: ['x'] }, { action: 'delete' }, { action: 'purge', ids: [8] }]) {
    expect((await request.post('/api/admin/archive/products/bulk', { headers: owner, data })).status(), JSON.stringify(data)).toBe(422);
  }
  expect(await destroyed()).toEqual([]);
});

test('one product: restored, or deleted permanently with its image after a confirmation', async ({ page, request }) => {
  await loginAdmin(page, ACCOUNTS.superAdmin.username, ACCOUNTS.superAdmin.password);
  await page.goto('/admin/deleted');
  const status = page.locator('main').getByRole('status');

  await item(page, 'Stapler').getByRole('button', { name: 'Restore Stapler' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Restore' }).click();
  await expect(status).toHaveText('“Stapler” is back in the shop.');
  await expect(item(page, 'Stapler')).toHaveCount(0);

  // Cancelled, nothing happens; confirmed, it is gone for good.
  const pen = item(page, 'Blue Ball Pen');
  await pen.getByRole('button', { name: 'Delete Blue Ball Pen permanently' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('“Blue Ball Pen” is removed for good, with its sizes and image. This can\'t be undone.');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(pen).toHaveCount(1);
  expect(await destroyed()).toEqual([]);
  await pen.getByRole('button', { name: 'Delete Blue Ball Pen permanently' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete permanently' }).click();
  await expect(status).toHaveText('“Blue Ball Pen” is permanently deleted.');
  await expect(pen).toHaveCount(0);
  expect(await destroyed()).toEqual([images.pen]);

  // Gone from the database; its past order keeps the item.
  const admin = bearer(await tokenOf(request, ACCOUNTS.admin));
  expect((await request.get('/api/products/1', { headers: admin })).status()).toBe(404);
  const order = await (await request.get('/api/admin/orders/6', { headers: admin })).json();
  expect(JSON.stringify(order)).toContain('Blue Ball Pen');
});

test('a selection: restored or deleted together, each failure named, after a confirmation', async ({ page, request }) => {
  await loginAdmin(page, ACCOUNTS.superAdmin.username, ACCOUNTS.superAdmin.password);
  await page.goto('/admin/deleted');
  const main = page.locator('main');
  const bar = page.getByRole('group', { name: 'Selected products' });
  await expect(item(page, 'Marker Set')).toHaveCount(1);
  await expect(bar.getByRole('button', { name: 'Restore selected' })).toBeDisabled();

  // Two restored: the Marker Set keeps its image.
  await page.getByRole('checkbox', { name: 'Select Marker Set' }).check();
  await page.getByRole('checkbox', { name: 'Select Eraser' }).check();
  await expect(bar).toContainText('2 selected');
  await bar.getByRole('button', { name: 'Restore selected' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('“Marker Set” and “Eraser” go back into the shop');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Restore' }).click();
  await expect(main.getByRole('status')).toHaveText('2 products restored.');
  await expect(item(page, 'Marker Set')).toHaveCount(0);
  const markers = await (await request.get('/api/products/5')).json();
  expect(publicIdOf(markers.image)).toBe(images.markers);
  expect(await destroyed()).not.toContain(images.markers);

  // One of two fails (its category is deleted too): it is named, and stays selected.
  await page.getByRole('checkbox', { name: 'Select Legacy Product' }).check();
  await page.getByRole('checkbox', { name: 'Select Glue Stick' }).check();
  await bar.getByRole('button', { name: 'Restore selected' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Restore' }).click();
  await expect(main.getByRole('status')).toHaveText('1 product restored, 1 failed.');
  await expect(main.getByRole('alert')).toContainText('1 could not be restored:');
  await expect(main.getByRole('alert')).toContainText('Restore the category “Legacy Category” first: “Legacy Product” belongs to it.');
  await expect(page.getByRole('checkbox', { name: 'Select Legacy Product' })).toBeChecked();
  await expect(item(page, 'Glue Stick')).toHaveCount(0);

  // Everything left on the page, deleted permanently.
  await page.getByRole('checkbox', { name: 'Select all on this page' }).check();
  await expect(bar).toContainText('2 selected');
  await bar.getByRole('button', { name: 'Delete permanently', exact: true }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('Delete 2 products permanently');
  await expect(dialog).toContainText('“Legacy Product” and “Geometry Box” are removed for good');
  await dialog.getByRole('button', { name: 'Delete permanently' }).click();
  await expect(main.getByRole('status')).toHaveText('2 products permanently deleted.');
  await expect(main).toContainText('No deleted products.');

  const owner = bearer(await tokenOf(request, ACCOUNTS.superAdmin));
  const archived = await (await request.get('/api/admin/archive/products', { headers: owner })).json();
  expect(archived.products).toEqual([]);
  expect((await request.get('/api/products/3')).status()).toBe(404);
  // The live products that were never selected are all there.
  for (const id of [2, 4, 5, 7, 8]) expect((await request.get(`/api/products/${id}`)).status(), `product ${id}`).toBe(200);
});

test('when Cloudinary fails, the product is kept with its image; trying again deletes it', async ({ page, request }) => {
  const admin = bearer(await tokenOf(request, ACCOUNTS.admin));
  const owner = bearer(await tokenOf(request, ACCOUNTS.superAdmin));
  expect((await request.delete('/api/products/5', { headers: admin })).status()).toBe(200);
  await failCloudinaryDestroy(true);
  try {
    await loginAdmin(page, ACCOUNTS.superAdmin.username, ACCOUNTS.superAdmin.password);
    await page.goto('/admin/deleted');
    await item(page, 'Marker Set').getByRole('button', { name: 'Delete Marker Set permanently' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete permanently' }).click();
    await expect(page.locator('main').getByRole('alert')).toHaveText(
      "“Marker Set” was not deleted: its image couldn't be removed from image storage. Nothing was changed. Please try again.",
    );
    await expect(item(page, 'Marker Set')).toHaveCount(1);

    // A selection reports it too.
    const bulk = await (await request.post('/api/admin/archive/products/bulk', { headers: owner, data: { action: 'delete', ids: [5] } })).json();
    expect(bulk).toMatchObject({ message: 'No products permanently deleted: 1 failed.', succeeded: 0, failed: 1 });
    const archived = await (await request.get('/api/admin/archive/products', { headers: owner })).json();
    expect(archived.products).toEqual([expect.objectContaining({ id: 5, name: 'Marker Set', image: expect.stringContaining(images.markers) })]);
    expect(await destroyed()).not.toContain(images.markers);
  } finally {
    await failCloudinaryDestroy(false);
  }

  await item(page, 'Marker Set').getByRole('button', { name: 'Delete Marker Set permanently' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete permanently' }).click();
  await expect(page.locator('main').getByRole('status')).toHaveText('“Marker Set” is permanently deleted.');
  expect(await destroyed()).toContain(images.markers);
  expect((await request.get('/api/products/5', { headers: admin })).status()).toBe(404);
});

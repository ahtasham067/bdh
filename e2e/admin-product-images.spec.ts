import { expect, test, type Locator, type Page } from '@playwright/test';
import { ACCOUNTS, cloudinaryCalls, fitsWidth, loginAdmin, resetData } from './support';

// The admin's products list shows each product's photo beside its name (DESIGN.md §7 "Admin").
// From supabase/seed.sql: Blue Ball Pen has an uploaded photo (answered here with a real PNG),
// Marker Set and Red Notebook have photo URLs that don't load, and Geometry Box has no image.
test.beforeAll(resetData);

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

async function stubPhotos(page: Page) {
  // The last route added is tried first: the one uploaded photo loads, every other seed photo fails.
  await page.route('https://res.cloudinary.com/parity/**', (route) => route.abort());
  await page.route('https://cdn.example.com/**', (route) => route.fulfill({ status: 404, body: '' }));
  await page.route('**/wv54q89zxj24y2euuehjyz61qcqv.jpg', (route) => route.fulfill({ contentType: 'image/png', body: PNG }));
}

const productRow = (page: Page, name: string) => page.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });
const productCard = (page: Page, name: string) =>
  page.locator('section[aria-label="Products"] li').filter({ has: page.getByRole('link', { name, exact: true }) });

async function expectThumbs(item: (name: string) => Locator) {
  // An uploaded photo: loaded, asked of Cloudinary at thumbnail size, 48px square.
  const photo = item('Blue Ball Pen').locator('img');
  // Thumbnails load lazily, as they near the screen.
  await photo.scrollIntoViewIfNeeded();
  await expect(photo).toHaveAttribute('src', /\/image\/upload\/f_auto,q_auto,c_limit,w_96\//);
  await expect.poll(() => photo.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
  expect(await photo.boundingBox()).toMatchObject({ width: 48, height: 48 });

  // No image: a placeholder that says so, the same size.
  const none = item('Geometry Box');
  await expect(none.locator('img')).toHaveCount(0);
  await expect(none.getByText('No image', { exact: true })).toBeVisible();
  expect(await none.getByText('No image', { exact: true }).boundingBox()).toMatchObject({ width: 48, height: 48 });

  // A photo URL that fails: never a broken image.
  for (const name of ['Marker Set', 'Red Notebook']) {
    await expect(item(name).getByText("Can't load", { exact: true })).toBeVisible();
    await expect(item(name).locator('img')).toHaveCount(0);
  }
}

test('desktop: each product row shows its photo, or says it has none', async ({ page }) => {
  await stubPhotos(page);
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products');
  await expectThumbs((name) => productRow(page, name));

  // The thumbnail sits left of the name, centred on it.
  const row = productRow(page, 'Blue Ball Pen');
  const [thumb, name] = [(await row.locator('img').boundingBox())!, (await row.getByRole('link', { name: 'Blue Ball Pen', exact: true }).boundingBox())!];
  expect(thumb.x + thumb.width).toBeLessThan(name.x);
  expect(Math.abs(thumb.y + thumb.height / 2 - (name.y + name.height / 2))).toBeLessThan(2);
  // The rest of the row still works.
  await expect(row.getByRole('link', { name: 'Edit Blue Ball Pen' })).toBeVisible();
});

test('phone: each product card shows its photo, or says it has none, within the screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubPhotos(page);
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products');
  await expectThumbs((name) => productCard(page, name));
  expect(await fitsWidth(page)).toBe(true);
});

test('a picture can be deleted in the product form: the product stays, with the placeholder', async ({ page }) => {
  await stubPhotos(page);
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  const before = await (await page.request.get('/api/products/1')).json();
  expect(before.image).toMatch(/wv54q89zxj24y2euuehjyz61qcqv\.jpg$/);

  await page.goto('/admin/products/1');
  const pictures = page.getByRole('region', { name: 'Pictures', exact: true });
  await expect(pictures.getByText('1 of 5 pictures')).toBeVisible();
  await expect(pictures.getByText('Cover', { exact: true })).toBeVisible();
  // Deleting asks first; Cancel keeps the picture.
  await pictures.getByRole('button', { name: 'Delete picture 1' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(pictures.getByText('1 of 5 pictures')).toBeVisible();
  await pictures.getByRole('button', { name: 'Delete picture 1' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  // Saved at once, without the form's Save.
  await expect(pictures.getByText('0 of 5 pictures')).toBeVisible();

  // The product and everything else about it stay; the shop shows its drawing instead.
  const after = await (await page.request.get('/api/products/1')).json();
  expect(after).toMatchObject({ id: 1, name: before.name, stock: before.stock, price: before.price, image: '/products/blue-ball-pen.jpg' });
  await page.goto('/admin/products');
  await expect(productRow(page, 'Blue Ball Pen').getByText('No image', { exact: true })).toBeVisible();
  await expect
    .poll(async () => (await cloudinaryCalls()).some((call) => call.action === 'destroy' && call.publicId === 'bdh/parity/wv54q89zxj24y2euuehjyz61qcqv'))
    .toBe(true);
  await page.goto('/products/blue-ball-pen');
  await expect(page.getByRole('heading', { level: 1, name: 'Blue Ball Pen' })).toBeVisible();
  await expect(page.locator('main img[src*="wv54q89zxj24y2euuehjyz61qcqv"]')).toHaveCount(0);
});

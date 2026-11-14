import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ACCOUNTS, fitsWidth, loginCustomer, resetData } from './support';

// The wishlist (DESIGN.md §7 "Wishlist page"): a heart on every card and on the product page saves a
// product in this browser, for guests and customers alike. /wishlist lists the saved products as the
// shop lists them now, adds them to the cart (choosing first when there is a choice), and names the
// ones the shop no longer lists. Each test starts in a fresh browser, so its wishlist is empty.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);

const card = (page: Page, name: string) => page.locator('[data-view] article').filter({ has: page.getByRole('heading', { name, exact: true }) });
const heart = (page: Page, name: string) => card(page, name).getByRole('button', { name: `Save ${name} to wishlist` });
const headerWishlist = (page: Page) => page.locator('header').getByRole('link', { name: /^Wishlist, / });
const saved = (page: Page) => page.getByRole('list', { name: 'Saved products' }).getByRole('listitem');
const row = (page: Page, name: string) => saved(page).filter({ hasText: name });
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('wishlist') ?? '[]'));
const cartLines = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('cart') ?? '[]'));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

async function adminToken(request: APIRequestContext): Promise<string> {
  const login = await request.post('/api/admin/login', { data: { username: ACCOUNTS.admin.username, password: ACCOUNTS.admin.password } });
  return (await login.json()).token;
}

async function updateProduct(request: APIRequestContext, id: number, multipart: Record<string, string>) {
  const response = await request.put(`/api/products/${id}`, { headers: { Authorization: `Bearer ${await adminToken(request)}` }, multipart });
  expect(response.ok(), await response.text()).toBe(true);
}

/** Saves products from the product list, as a shopper would. */
async function save(page: Page, names: string[]) {
  await page.goto('/products');
  for (const name of names) await heart(page, name).click();
}

test('the catalog: two colors on Red Notebook', async ({ request }) => {
  await updateProduct(request, 2, { 'product[colors]': JSON.stringify([{ name: 'Pink', hex: '#F48FB1' }, { name: 'Blue', hex: '#1565C0' }]) });
});

test('a guest saves from a card and from the product page; it stays saved across reloads and pages', async ({ page }) => {
  await page.goto('/products');
  await expect(headerWishlist(page)).toHaveAccessibleName('Wishlist, 0 items');
  await expect(heart(page, 'Blue Ball Pen')).toHaveAttribute('aria-pressed', 'false');
  await heart(page, 'Blue Ball Pen').click();
  await expect(heart(page, 'Blue Ball Pen')).toHaveAttribute('aria-pressed', 'true');
  await expect(headerWishlist(page)).toHaveAccessibleName('Wishlist, 1 item');
  await expect(headerWishlist(page)).toContainText('1');

  await page.goto('/products/marker-set');
  const button = page.locator('main').getByRole('button', { name: 'Add to wishlist' });
  await button.click();
  await expect(page.locator('main').getByRole('button', { name: 'Remove from wishlist' })).toBeVisible();
  await expect(headerWishlist(page)).toHaveAccessibleName('Wishlist, 2 items');

  await page.reload();
  await expect(page.locator('main').getByRole('button', { name: 'Remove from wishlist' })).toBeVisible();
  await expect(headerWishlist(page)).toHaveAccessibleName('Wishlist, 2 items');
  await page.goto('/');
  await page.goto('/products');
  await expect(heart(page, 'Blue Ball Pen')).toHaveAttribute('aria-pressed', 'true');
  await expect(heart(page, 'Marker Set')).toHaveAttribute('aria-pressed', 'true');
  // The heart takes it off again; nothing is kept but the product (no price).
  await heart(page, 'Blue Ball Pen').click();
  await expect(headerWishlist(page)).toHaveAccessibleName('Wishlist, 1 item');
  expect(await stored(page)).toEqual([{ productId: 5, name: 'Marker Set', slug: 'marker-set', image: expect.any(String), addedAt: expect.any(String) }]);
});

test('the wishlist shows each product as it is now, and adds it to the cart the way it is sold', async ({ page }) => {
  // Blue Ball Pen's seeded photo, answered here (the seed's Cloudinary account doesn't exist).
  await page.route('**/wv54q89zxj24y2euuehjyz61qcqv.jpg', (route) => route.fulfill({ contentType: 'image/png', body: PNG }));
  await save(page, ['Blue Ball Pen', 'Marker Set', 'Red Notebook']);
  await page.goto('/wishlist');
  await expect(page.getByRole('heading', { level: 1, name: 'Your wishlist' })).toBeVisible();
  await expect(page.locator('main')).toContainText('3 saved products');
  // Newest first.
  await expect(saved(page).getByRole('heading', { level: 3 })).toHaveText(['Red Notebook', 'Marker Set', 'Blue Ball Pen']);

  const pen = row(page, 'Blue Ball Pen');
  // The photo (its link is left out of the accessibility tree: the name links to the same page).
  await expect(pen.locator('img[alt="Blue Ball Pen"]')).toBeVisible();
  await expect(pen).toContainText('₨50');
  await expect(pen).toContainText('In stock');
  const markers = row(page, 'Marker Set');
  await expect(markers).toContainText('Sizes: Small, Medium');
  await expect(markers).toContainText('From');
  await expect(row(page, 'Red Notebook')).toContainText('Colors: Pink, Blue');

  // A simple product goes straight in; one with sizes asks first; one with colors takes the swatch.
  await pen.getByRole('button', { name: 'Add Blue Ball Pen to cart' }).click();
  await expect(pen.getByRole('button', { name: 'One more Blue Ball Pen' })).toBeVisible();
  await markers.getByRole('button', { name: /^Choose .* for Marker Set$/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Marker Set' });
  await dialog.getByRole('button', { name: /^Small/ }).click();
  await dialog.getByRole('button', { name: 'Add to cart' }).click();
  await expect(dialog).toHaveCount(0);
  const notebook = row(page, 'Red Notebook');
  await notebook.getByRole('group', { name: 'Colors of Red Notebook' }).getByRole('button', { name: 'Blue', exact: true }).click();
  await notebook.getByRole('button', { name: 'Add Red Notebook in Blue to cart' }).click();

  expect(await cartLines(page)).toEqual([
    expect.objectContaining({ name: 'Blue Ball Pen', quantity: 1 }),
    expect.objectContaining({ name: 'Marker Set', sizeName: 'Small', quantity: 1 }),
    expect.objectContaining({ name: 'Red Notebook', color: 'Blue', quantity: 1 }),
  ]);
  // Still saved after going into the cart.
  await expect(saved(page)).toHaveCount(3);
  await page.goto('/cart');
  await expect(page.locator('main').getByRole('spinbutton')).toHaveCount(3);
});

test('a new price shows on the wishlist and is what the cart charges', async ({ page, request }) => {
  await save(page, ['Blue Ball Pen']);
  await updateProduct(request, 1, { 'product[selling_price]': '65' });
  await page.goto('/wishlist');
  await expect(row(page, 'Blue Ball Pen')).toContainText('₨65');
  await row(page, 'Blue Ball Pen').getByRole('button', { name: 'Add Blue Ball Pen to cart' }).click();
  await page.goto('/cart');
  await expect(page.locator('main')).toContainText('₨65');
  await updateProduct(request, 1, { 'product[selling_price]': '50' });
});

test('a product the shop deletes or hides says it is no longer available, and can be removed', async ({ page, request }) => {
  await save(page, ['Eraser', 'Glue Stick', 'Blue Ball Pen']);
  const token = await adminToken(request);
  expect((await request.delete('/api/products/7', { headers: { Authorization: `Bearer ${token}` } })).ok()).toBe(true);
  await updateProduct(request, 4, { 'product[status]': 'draft' });

  await page.goto('/wishlist');
  for (const name of ['Eraser', 'Glue Stick']) {
    await expect(row(page, name)).toContainText('No longer available');
    await expect(row(page, name).getByRole('button', { name: `Add ${name} to cart` })).toHaveCount(0);
  }
  await expect(row(page, 'Blue Ball Pen')).toContainText('In stock');
  await row(page, 'Eraser').getByRole('button', { name: 'Remove Eraser from wishlist' }).click();
  await expect(saved(page)).toHaveCount(2);

  // Shown again, it is back on the wishlist as it is.
  await updateProduct(request, 4, { 'product[status]': 'published' });
  await page.reload();
  await expect(row(page, 'Glue Stick')).not.toContainText('No longer available');
  await expect(row(page, 'Glue Stick').getByRole('button', { name: 'Add Glue Stick to cart' })).toBeVisible();
});

test('remove, undo, and the empty wishlist', async ({ page }) => {
  await page.goto('/wishlist');
  await expect(page.getByRole('heading', { name: 'Your wishlist is empty' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browse products' })).toHaveAttribute('href', '/products');

  await save(page, ['Blue Ball Pen', 'Stapler']);
  await page.goto('/wishlist');
  // Sold out, and still on the wishlist.
  await expect(row(page, 'Stapler')).toContainText('Out of stock');
  await row(page, 'Stapler').getByRole('button', { name: 'Remove Stapler from wishlist' }).click();
  await expect(saved(page)).toHaveCount(1);
  await expect(page.locator('main')).toContainText('Removed “Stapler” from your wishlist.');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(saved(page).getByRole('heading', { level: 3 })).toHaveText(['Stapler', 'Blue Ball Pen']);

  // The card's heart removes it too.
  await saved(page).first().getByRole('button', { name: 'Save Stapler to wishlist' }).click();
  await row(page, 'Blue Ball Pen').getByRole('button', { name: 'Remove Blue Ball Pen from wishlist' }).click();
  await expect(page.getByRole('heading', { name: 'Your wishlist is empty' })).toBeVisible();
  await expect(headerWishlist(page)).toHaveAccessibleName('Wishlist, 0 items');
});

test('a hand-edited wishlist shows each product once and ignores what is not one', async ({ page }) => {
  await page.goto('/products');
  await page.evaluate(() =>
    localStorage.setItem('wishlist', JSON.stringify([{ productId: 1, name: 'Pen' }, { productId: 1, name: 'Pen' }, { productId: 'x' }, { productId: 999999, name: 'Gone Product' }])),
  );
  await page.goto('/wishlist');
  await expect(saved(page)).toHaveCount(2);
  await expect(row(page, 'Blue Ball Pen')).toContainText('₨50');
  await expect(row(page, 'Gone Product')).toContainText('No longer available');
  await page.evaluate(() => localStorage.setItem('wishlist', '{broken'));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Your wishlist is empty' })).toBeVisible();
});

test('a customer who logs in keeps the wishlist of this browser, and logging out keeps it too', async ({ page }) => {
  await save(page, ['Blue Ball Pen']);
  await loginCustomer(page, ACCOUNTS.ali.email, ACCOUNTS.ali.password);
  await page.goto('/products');
  await expect(heart(page, 'Blue Ball Pen')).toHaveAttribute('aria-pressed', 'true');
  await heart(page, 'Marker Set').click();
  await expect(headerWishlist(page)).toHaveAccessibleName('Wishlist, 2 items');

  await page.locator('header').getByRole('button', { name: 'Account' }).click();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await expect(page).toHaveURL('/');
  await expect(headerWishlist(page)).toHaveAccessibleName('Wishlist, 2 items');
});

test('on a phone the menu lists the wishlist with its count, and the page fits', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await save(page, ['Blue Ball Pen', 'Marker Set']);
  // No room in the header row on a phone.
  await expect(headerWishlist(page)).toBeHidden();
  await page.getByRole('button', { name: 'Toggle menu' }).click();
  await page.getByRole('navigation', { name: 'Mobile' }).getByRole('link', { name: 'Wishlist (2)' }).click();
  await expect(page).toHaveURL('/wishlist');
  await expect(saved(page)).toHaveCount(2);
  expect(await fitsWidth(page)).toBe(true);
});

import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, chooseCity, loginAdmin, resetData } from './support';

// Choosing before adding: a product card says what has to be chosen ("Choose size", "Choose color",
// "Choose options") or adds a simple product directly; the quick-add dialog adds nothing until the
// size and color are chosen; the chosen color goes through the cart, checkout and the order; and the
// server refuses a line without a color the customer had to choose.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);

const cartLines = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('cart') ?? '[]'));
const card = (page: Page, name: string) => page.locator('[data-view] article').filter({ has: page.getByRole('heading', { name, exact: true }) });

test('the catalog: two colors on Red Notebook and Geometry Box (with a pack of 10), one on Eraser', async ({ request }) => {
  const login = await request.post('/api/admin/login', { data: { username: ACCOUNTS.admin.username, password: ACCOUNTS.admin.password } });
  const { token } = await login.json();
  const update = async (id: number, multipart: Record<string, string>) =>
    expect((await request.put(`/api/products/${id}`, { headers: { Authorization: `Bearer ${token}` }, multipart })).ok()).toBe(true);
  const twoColors = JSON.stringify([
    { name: 'Pink', hex: '#F48FB1' },
    { name: 'Blue', hex: '#1565C0' },
  ]);
  await update(2, { 'product[colors]': twoColors });
  await update(3, { 'product[colors]': twoColors, 'product[sell_pack]': 'true', 'product[pack_size]': '10', 'product[pack_price]': '900' });
  await update(7, { 'product[colors]': JSON.stringify([{ name: 'Pink', hex: '#F48FB1' }]) });
});

test('each card says what comes first; a simple product still goes straight into the cart', async ({ page }) => {
  await page.goto('/products');
  // The card's action (not its wishlist heart or color swatches).
  const button = (name: string) => card(page, name).getByRole('button', { name: /^(Choose .+ for |Add .+ to cart$|Out of stock: )/ });
  await expect(button('Marker Set')).toHaveText('Choose size');
  await expect(button('Marker Set')).toHaveAccessibleName('Choose size for Marker Set');
  await expect(button('Red Notebook')).toHaveText('Choose color');
  await expect(button('Geometry Box')).toHaveText('Choose options');
  for (const name of ['Marker Set', 'Red Notebook', 'Geometry Box']) await expect(button(name)).toHaveAttribute('aria-haspopup', 'dialog');
  // One color is no choice: Eraser is added like any simple product, in its color.
  await expect(button('Eraser')).toHaveText('Add to cart');
  await expect(button('Blue Ball Pen')).toHaveText('Add to cart');

  await button('Blue Ball Pen').click();
  await button('Eraser').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await cartLines(page)).toEqual([
    expect.objectContaining({ name: 'Blue Ball Pen', quantity: 1 }),
    expect.objectContaining({ name: 'Eraser', color: 'Pink', quantity: 1 }),
  ]);
});

test('closing the dialog without adding leaves the cart as it was', async ({ page }) => {
  await page.goto('/products');
  await card(page, 'Red Notebook').getByRole('button', { name: 'Choose color for Red Notebook' }).click();
  const dialog = page.getByRole('dialog', { name: 'Red Notebook' });
  await dialog.getByRole('button', { name: 'Pink', exact: true }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);

  await card(page, 'Red Notebook').getByRole('button', { name: 'Choose color for Red Notebook' }).click();
  // Opened again: nothing chosen.
  await expect(dialog.getByRole('button', { name: 'Pink', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await cartLines(page)).toEqual([]);
});

test('the color must be chosen; the chosen one goes through checkout to the order', async ({ page }) => {
  await page.goto('/products');
  const notebook = card(page, 'Red Notebook');
  await notebook.getByRole('button', { name: 'Choose color for Red Notebook' }).click();
  const dialog = page.getByRole('dialog', { name: 'Red Notebook' });
  await expect(dialog).toContainText('Choose a color');
  await expect(dialog.getByRole('heading', { name: 'Color (choose one)' })).toBeVisible();

  await dialog.getByRole('button', { name: 'Add to cart' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Please select a color before adding this product to your cart.');
  await expect(dialog.getByRole('group', { name: 'Colors' })).toHaveAccessibleDescription('Please select a color before adding this product to your cart.');
  expect(await cartLines(page)).toEqual([]);

  await dialog.getByRole('button', { name: 'Blue', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Color: Blue' })).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  // A double click adds one, not two: the dialog closes on the first.
  await dialog.getByRole('button', { name: 'Add to cart' }).dblclick();
  await expect(dialog).toHaveCount(0);
  await expect(notebook.getByRole('button', { name: 'Choose color for Red Notebook' })).toHaveText('Added to cart');
  await expect(notebook).toContainText('1 in cart');
  expect(await cartLines(page)).toEqual([expect.objectContaining({ name: 'Red Notebook', color: 'Blue', price: 90, quantity: 1 })]);

  await page.goto('/cart');
  await expect(page.locator('main').getByRole('spinbutton', { name: 'Quantity of Red Notebook (Blue)' })).toHaveValue('1');

  // A guest checks out.
  await page.goto('/checkout');
  await expect(page.locator('aside')).toContainText('Red Notebook (Blue) × 1');
  await page.getByLabel('Full name *').fill('Color Shopper');
  await page.getByLabel('Phone number *').fill('03001112233');
  await page.getByLabel('Address *').fill('12 Color Street, Farid Town, Sahiwal');
  await chooseCity(page, 'Sahiwal');
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page).toHaveURL(/\/order-confirmation\/\d+#t=/);
  await expect(page.locator('main')).toContainText('Red Notebook (Blue)');
  const orderId = new URL(page.url()).pathname.split('/').pop();

  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto(`/admin/orders/${orderId}`);
  await expect(page.getByRole('list', { name: 'What was chosen' })).toContainText('Color: Blue');
});

test('on the product page the color is asked for, and stays asked for until it is chosen', async ({ page }) => {
  await page.goto('/products/geometry-box');
  const main = page.locator('main');
  // No sizes here: a color, and single piece (to start with) or pack.
  await expect(main.getByRole('button', { name: /^Single piece/ })).toHaveAttribute('aria-pressed', 'true');
  await main.getByRole('button', { name: 'Add to cart' }).click();
  await expect(main.getByRole('alert')).toHaveText('Please select a color before adding this product to your cart.');
  expect(await cartLines(page)).toEqual([]);
  // Another change keeps the request for the color.
  await main.getByRole('button', { name: /^Pack of 10/ }).click();
  await expect(main.getByRole('alert')).toHaveText('Please select a color before adding this product to your cart.');
  // The picker's own colors (related products' cards below have swatches too).
  await main.getByRole('group', { name: 'Colors', exact: true }).getByRole('button', { name: 'Pink', exact: true }).click();
  await expect(main.getByRole('alert')).toHaveCount(0);
  await main.getByRole('button', { name: 'Add to cart' }).click();
  expect(await cartLines(page)).toEqual([expect.objectContaining({ name: 'Geometry Box', color: 'Pink', purchase: 'pack', packSize: 10, quantity: 1 })]);
});

test('on a narrow phone the dialog fits and its Add to cart is in reach', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/products');
  await card(page, 'Geometry Box').getByRole('button', { name: 'Choose options for Geometry Box' }).click();
  const dialog = page.getByRole('dialog', { name: 'Geometry Box' });
  await expect(dialog.getByRole('group', { name: 'Colors' })).toBeVisible();
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  expect(box.y + box.height).toBeLessThanOrEqual(640);
  await expect(dialog.getByRole('button', { name: 'Add to cart' })).toBeInViewport();
  for (const name of ['Pink', 'Blue']) {
    const swatch = (await dialog.getByRole('button', { name, exact: true }).boundingBox())!;
    expect(swatch.height).toBeGreaterThanOrEqual(44);
  }
  await dialog.getByRole('button', { name: 'Add to cart' }).click();
  await expect(dialog.getByRole('alert')).toBeInViewport();
  await dialog.getByRole('button', { name: 'Blue', exact: true }).click();
  await dialog.getByRole('button', { name: 'Add to cart' }).click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('the server refuses a line without a color when there are several, and fills in a lone one', async ({ request }) => {
  const quote = async (items: unknown[]) => (await request.post('/api/cart/quote', { data: { items } })).json();
  const missing = await quote([{ id: 2, quantity: 1 }]);
  expect(missing.ok).toBe(false);
  expect(missing.lines[0].problems).toEqual(['Please select a color of “Red Notebook” before adding it to your cart.']);
  const chosen = await quote([{ id: 2, quantity: 1, color: 'Pink' }]);
  expect(chosen.ok).toBe(true);
  expect(chosen.lines[0]).toMatchObject({ color: 'Pink', title: 'Red Notebook (Pink)' });
  const lone = await quote([{ id: 7, quantity: 1 }]);
  expect(lone.lines[0]).toMatchObject({ color: 'Pink', problems: [] });

  const order = await request.post('/api/orders', {
    data: {
      guest: true,
      items: [{ id: 2, quantity: 1, price: 90 }],
      shippingAddress: { name: 'No Color', phone: '03004445566', address: '1 Plain Street, Farid Town, Sahiwal', city: 'Sahiwal' },
      paymentMethod: 'cod',
      deliverySlot: 'tomorrow-3:00-PM',
    },
  });
  expect(order.status()).toBe(422);
  expect((await order.json()).errors).toEqual(['Please select a color of “Red Notebook” before adding it to your cart.']);
});

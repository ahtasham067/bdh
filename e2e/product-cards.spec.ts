import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, resetData } from './support';

// The product cards' Add to cart and Choose options (home and product list), the quick-add dialog of
// a product with sizes, colors and packs (the product page's picker: nothing chosen for the customer),
// the cart the two fill, and the home page's categories and search at phone and desktop widths.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);

const cartLink = (page: Page) => page.locator('header').getByRole('link', { name: /^Cart, / });
// The listing's card (`[data-view]`), not the home page's featured rail, which repeats featured products.
const card = (page: Page, name: string) => page.locator('[data-view] article').filter({ has: page.getByRole('heading', { name, exact: true }) });
const cartLines = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('cart') ?? '[]'));

test('Marker Set gets two colors, and a pack on its Small size (as the admin form saves it)', async ({ request }) => {
  const login = await request.post('/api/admin/login', { data: { username: ACCOUNTS.admin.username, password: ACCOUNTS.admin.password } });
  const { token } = await login.json();
  const size = (fields: Record<string, unknown>) => ({ purchasing_price: '150', sell_single: true, discounted_price: '', sell_pack: false, pack_size: '', pack_price: '', pack_discounted_price: '', ...fields });
  const sizes = [
    size({ id: 1, size_name: 'Small', size_code: 'S', sku: 'MS-S', status: 'active', is_default: true, stock: '25', selling_price: '200', discounted_price: '180',
      sell_pack: true, pack_size: '10', pack_price: '1800', pack_discounted_price: '1700' }),
    size({ id: 2, size_name: 'Medium', size_code: 'M', sku: 'MS-M', status: 'active', is_default: false, stock: '12', selling_price: '250' }),
    size({ id: 3, size_name: 'Extra Large', size_code: 'XL', sku: 'MS-XL', status: 'inactive', is_default: false, stock: '5', selling_price: '300' }),
  ];
  const response = await request.put('/api/products/5', {
    headers: { Authorization: `Bearer ${token}` },
    multipart: {
      'product[colors]': JSON.stringify([{ name: 'Red', hex: '#D32F2F' }, { name: 'Blue', hex: '#1565C0' }]),
      'product[sizes]': JSON.stringify(sizes),
    },
  });
  expect(response.ok()).toBe(true);
});

test('a product bought one way goes straight into the cart from the home page; its card then steps the cart line', async ({ page }) => {
  await page.goto('/');
  const notebook = card(page, 'Red Notebook');
  await expect(notebook).toContainText('₨90');
  // No quantity counter until it is in the cart.
  await expect(notebook.getByRole('button', { name: 'One more Red Notebook' })).toHaveCount(0);
  await notebook.getByRole('button', { name: 'Add Red Notebook to cart' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(notebook).toContainText('1 in cart');
  await expect(cartLink(page)).toHaveAccessibleName('Cart, 1 item');

  // Up to its stock of 5, then a message.
  for (let i = 0; i < 4; i += 1) await notebook.getByRole('button', { name: 'One more Red Notebook' }).click();
  await expect(notebook).toContainText('5 in cart');
  await notebook.getByRole('button', { name: 'One more Red Notebook' }).click();
  await expect(notebook.getByRole('alert')).toHaveText('All the stock of this item is already in your cart.');
  expect(await cartLines(page)).toEqual([expect.objectContaining({ name: 'Red Notebook', price: 90, originalPrice: 120, quantity: 5 })]);

  // Down to none: the Add to cart button is back, and the cart is empty.
  for (let i = 0; i < 5; i += 1) await notebook.getByRole('button', { name: 'One less Red Notebook' }).click();
  await expect(notebook.getByRole('button', { name: 'Add Red Notebook to cart' })).toBeVisible();
  expect(await cartLines(page)).toEqual([]);
  await expect(cartLink(page)).toHaveAccessibleName('Cart, 0 items');
});

test('a product with sizes, colors and packs opens the quick-add dialog; the customer makes each choice', async ({ page }) => {
  await page.goto('/');
  const markers = card(page, 'Marker Set');
  await expect(markers).toContainText(/From\s*₨180/);
  // The card says a choice comes first.
  await expect(markers.getByRole('button', { name: 'Choose options for Marker Set' })).toHaveText('Choose options');
  await markers.getByRole('button', { name: 'Choose options for Marker Set' }).click();
  const dialog = page.getByRole('dialog', { name: 'Marker Set' });
  await expect(dialog).toContainText('Choose a size, a color and single piece or pack');

  // Nothing is chosen for the customer: Add to cart asks for the size and the color, next to the sizes.
  await expect(dialog.getByRole('button', { name: /^Small/ })).toHaveAttribute('aria-pressed', 'false');
  await expect(dialog.getByRole('button', { name: 'Red', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(dialog).toContainText('Choose a size to see its stock');
  await dialog.getByRole('button', { name: 'Add to cart' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Please select a size and a color before adding this product to your cart.');
  expect(await cartLines(page)).toEqual([]);

  // Small: ₨180 (was ₨200) a piece, 25 in stock; its pack of 10: ₨1,700 (was ₨1,800), 2 packs.
  // The message now asks only for the color.
  await dialog.getByRole('button', { name: /^Small/ }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Please select a color before adding this product to your cart.');
  await expect(dialog.getByRole('button', { name: /^Single piece/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog).toContainText('25 in stock');
  await dialog.getByRole('button', { name: /^Pack of 10/ }).click();
  await expect(dialog).toContainText('Pack of 10 pieces');
  await expect(dialog).toContainText('2 packs in stock');
  await expect(dialog.locator('s').first()).toHaveText('₨1,800');

  // Still no color: nothing goes into the cart.
  await dialog.getByRole('button', { name: 'Add to cart' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Please select a color before adding this product to your cart.');
  expect(await cartLines(page)).toEqual([]);
  await dialog.getByRole('button', { name: 'Blue', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Add to cart' }).click();

  await expect(dialog).toHaveCount(0);
  await expect(markers.getByRole('button', { name: 'Choose options for Marker Set' })).toHaveText('Added to cart');
  await expect(markers).toContainText('1 in cart');
  await expect(cartLink(page)).toHaveAccessibleName('Cart, 1 item');
  expect(await cartLines(page)).toEqual([
    expect.objectContaining({ name: 'Marker Set', sizeId: 1, sizeName: 'Small', color: 'Blue', purchase: 'pack', packSize: 10, price: 1700, originalPrice: 1800, quantity: 1 }),
  ]);
});

test('from the product list too, with other products; the product page shows the same, and the cart adds them up', async ({ page }) => {
  await page.goto('/products');
  await card(page, 'Marker Set').getByRole('button', { name: 'Choose options for Marker Set' }).click();
  const dialog = page.getByRole('dialog', { name: 'Marker Set' });
  // Medium sells single pieces only: no "Buy as" choice.
  await dialog.getByRole('button', { name: /^Medium/ }).click();
  await expect(dialog.getByRole('group', { name: 'Buy as' })).toHaveCount(0);
  await expect(dialog).toContainText('12 in stock');
  await dialog.getByRole('button', { name: 'Red', exact: true }).click();
  await dialog.getByRole('button', { name: 'One more', exact: true }).click();
  await dialog.getByRole('button', { name: 'One more', exact: true }).click();
  await expect(dialog).toContainText('3 pieces · ₨750');
  await dialog.getByRole('button', { name: 'Add to cart' }).click();
  await expect(dialog).toHaveCount(0);

  // A product bought one way, straight from its card.
  await card(page, 'Glue Stick').getByRole('button', { name: 'Add Glue Stick to cart' }).click();
  await expect(cartLink(page)).toHaveAccessibleName('Cart, 4 items');
  expect(await cartLines(page)).toEqual([
    expect.objectContaining({ name: 'Marker Set', sizeId: 2, sizeName: 'Medium', color: 'Red', price: 250, quantity: 3 }),
    expect.objectContaining({ name: 'Glue Stick', price: 60, quantity: 1 }),
  ]);

  // The product page: the same sizes, prices and stock.
  await page.goto('/products/marker-set');
  const main = page.locator('main');
  await expect(main.getByRole('button', { name: /^Small/ })).toHaveAttribute('aria-pressed', 'false');
  await main.getByRole('button', { name: /^Small/ }).click();
  await expect(main.getByRole('button', { name: /^Single piece/ })).toContainText('₨180');
  await expect(main.getByRole('button', { name: /^Pack of 10/ })).toContainText('₨1,700');
  await main.getByRole('button', { name: /^Medium/ }).click();
  await main.getByRole('button', { name: 'Red', exact: true }).click();
  await expect(main).toContainText('3 pieces in your cart');

  // The cart: both lines, priced by the server; ₨750 + ₨60.
  await page.goto('/cart');
  await expect(page.locator('main').getByRole('spinbutton', { name: 'Quantity of Marker Set (Medium, Red)' })).toHaveValue('3');
  await expect(page.locator('main').getByRole('spinbutton', { name: 'Quantity of Glue Stick' })).toHaveValue('1');
  await expect(page.locator('aside')).toContainText('₨810');
});

test('on a phone: cards, the dialog, the categories and the search fit the screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(card(page, 'Blue Ball Pen')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  // Categories as text tiles, from the admin's list.
  const categories = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Shop by category' }) });
  await expect(categories.getByRole('link', { name: 'Stationery', exact: true })).toBeVisible();
  await expect(categories.locator('img')).toHaveCount(0);

  // The search shares a row with the view toggle and takes the rest of it, inside the page's 16px sides.
  const search = (await page.getByRole('searchbox', { name: 'Filter products by name' }).boundingBox())!;
  const toggle = (await page.getByRole('group', { name: 'Show products as' }).boundingBox())!;
  expect(Math.min(search.x, toggle.x)).toBeGreaterThanOrEqual(16);
  expect(Math.max(search.x + search.width, toggle.x + toggle.width)).toBeLessThanOrEqual(390 - 16);
  expect(Math.abs(search.y + search.height / 2 - (toggle.y + toggle.height / 2))).toBeLessThanOrEqual(3);
  expect(search.width).toBeGreaterThanOrEqual(200);

  // The dialog is a sheet inside the screen, its Add to cart in view.
  await card(page, 'Marker Set').getByRole('button', { name: 'Choose options for Marker Set' }).click();
  const dialog = page.getByRole('dialog', { name: 'Marker Set' });
  await dialog.getByRole('button', { name: /^Small/ }).click();
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(box.y + box.height).toBeLessThanOrEqual(844);
  await expect(dialog.getByRole('button', { name: 'Add to cart' })).toBeInViewport();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);
});

test('on a desktop: the search sits beside the section title, above the category pills', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const title = (await page.getByRole('heading', { name: 'Shop our products' }).boundingBox())!;
  const search = (await page.getByRole('searchbox', { name: 'Filter products by name' }).boundingBox())!;
  const pills = (await page.getByRole('group', { name: 'Filter by category' }).boundingBox())!;
  expect(search.width).toBeGreaterThanOrEqual(420);
  expect(search.x).toBeGreaterThan(title.x + title.width);
  expect(search.y + search.height).toBeLessThanOrEqual(pills.y);
  // Four cards a row, their Add to cart buttons level.
  const buttons = page.locator('#shop article').getByRole('button', { name: /^Add .* to cart$/ });
  const tops = await Promise.all([0, 1, 2, 3].map(async (index) => (await buttons.nth(index).boundingBox())!.y));
  expect(new Set(tops).size).toBe(1);
});

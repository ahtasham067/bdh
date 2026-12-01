import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, chooseCity, loginAdmin, loginCustomer, photoPng, resetData } from './support';

// Admin-managed categories on the storefront, the cart count, product colors and single piece /
// pack selling from the admin form through the product page, cart and checkout, and image zoom.
test.beforeAll(resetData);

// A photo-sized PNG, served for product photos (the seeded image URLs don't resolve).
const PNG = photoPng();

const cartLink = (page: Page) => page.locator('header').getByRole('link', { name: /^Cart, / });

/** Gives Geometry Box (3) the colors Red and Blue and a pack of 10, through the API as the admin. */
async function configureGeometryBox(page: Page): Promise<void> {
  const login = await page.request.post('/api/admin/login', { data: { username: ACCOUNTS.admin.username, password: ACCOUNTS.admin.password } });
  const { token } = (await login.json()) as { token: string };
  const response = await page.request.put('/api/products/3', {
    headers: { Authorization: `Bearer ${token}` },
    multipart: {
      'product[colors]': JSON.stringify([
        { name: 'Red', hex: '#D32F2F' },
        { name: 'Blue', hex: '#1565C0' },
      ]),
      'product[sell_pack]': 'true',
      'product[pack_size]': '10',
      'product[pack_price]': '900',
    },
  });
  expect(response.ok()).toBe(true);
}

async function categoryId(page: Page, name: string): Promise<number> {
  const categories = (await (await page.request.get('/api/categories')).json()) as { id: number; name: string }[];
  return categories.find((category) => category.name === name)!.id;
}

test('categories the admin creates, renames and deletes show on the storefront', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/categories/new');
  await page.locator('input[name="name"]').fill('E2E Pens');
  await page.getByRole('button', { name: 'Create category' }).click();
  await expect(page).toHaveURL('/admin/categories');

  await page.goto('/');
  await expect(page.getByRole('link', { name: 'E2E Pens' }).first()).toBeVisible();
  await page.goto('/products');
  await expect(page.getByRole('navigation', { name: 'Filter by category' }).getByRole('link', { name: 'E2E Pens' })).toBeVisible();

  await page.goto(`/admin/categories/${await categoryId(page, 'E2E Pens')}/edit`);
  await page.locator('input[name="name"]').fill('E2E Markers');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL('/admin/categories');

  // An old link to the renamed category says so and shows everything.
  await page.goto('/products?category=E2E%20Pens');
  await expect(page.locator('main').getByRole('status')).toHaveText('The category “E2E Pens” is no longer available. Showing all products.');
  const filters = page.getByRole('navigation', { name: 'Filter by category' });
  await expect(filters.getByRole('link', { name: 'E2E Markers' })).toBeVisible();
  await expect(filters.getByRole('link', { name: 'All products' })).toHaveAttribute('aria-current', 'page');

  await page.goto('/admin/categories');
  await page.getByRole('button', { name: 'Delete E2E Markers' }).click();
  // Wait for the server's answer itself: while the dialog closes, the page behind it is hidden from
  // the accessibility tree, so the row's button "goes" before the delete is done.
  const deleted = page.waitForResponse((response) => response.request().method() === 'DELETE' && /\/api\/categories\/\d+$/.test(response.url()));
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  expect((await deleted).ok()).toBe(true);
  await expect(page.getByRole('button', { name: 'Delete E2E Markers' })).toHaveCount(0);

  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Stationery' }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'E2E Markers' })).toHaveCount(0);
});

test('the categories come with the page: a failing categories API leaves the search scope and tiles in place', async ({ page }) => {
  // The storefront's server loads them (and only falls back to the browser when it couldn't), so the
  // browser never asks for them here. The header's "Search in" list holds every one.
  const asked: string[] = [];
  await page.route(
    (url) => url.pathname === '/api/categories',
    (route) => {
      asked.push(route.request().url());
      return route.fulfill({ status: 500, body: '' });
    },
  );
  for (const path of ['/', '/products', '/categories/stationery', '/products/geometry-box']) {
    await page.goto(path);
    await expect(page.locator('header select[aria-label="Search in"] option', { hasText: 'General Store' }), path).toHaveCount(1);
    await expect(page.locator('main').getByRole('alert'), path).toHaveCount(0);
  }
  expect(asked).toEqual([]);
});

test('the cart count follows every quantity change, across pages and reloads', async ({ page }) => {
  await page.goto('/products');
  const card = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Blue Ball Pen', exact: true }) });
  await card.getByRole('button', { name: 'Add Blue Ball Pen to cart' }).click();
  await expect(cartLink(page)).toHaveAccessibleName('Cart, 1 item');
  // In the cart, the card's button becomes a stepper on its cart line.
  await expect(card.getByRole('button', { name: 'Add Blue Ball Pen to cart' })).toHaveCount(0);
  await expect(card).toContainText('1 in cart');
  await card.getByRole('button', { name: 'One more Blue Ball Pen' }).click();
  await card.getByRole('button', { name: 'One more Blue Ball Pen' }).click();
  await expect(cartLink(page)).toHaveAccessibleName('Cart, 3 items');
  await expect(card).toContainText('3 in cart');

  await page.goto('/products/blue-ball-pen');
  await page.locator('main').getByRole('button', { name: 'One more' }).first().click();
  await page.locator('main').getByRole('button', { name: 'Add to cart' }).click();
  await expect(cartLink(page)).toHaveAccessibleName('Cart, 5 items');
  await expect(page.locator('main')).toContainText('5 pieces in your cart');

  await page.goto('/cart');
  const main = page.locator('main');
  await expect(main.getByRole('spinbutton', { name: 'Quantity of Blue Ball Pen' })).toHaveValue('5');
  await main.getByRole('button', { name: 'One more Blue Ball Pen' }).click();
  await expect(cartLink(page)).toHaveAccessibleName('Cart, 6 items');
  await page.reload();
  await expect(cartLink(page)).toHaveAccessibleName('Cart, 6 items');
  await expect(main.getByRole('spinbutton', { name: 'Quantity of Blue Ball Pen' })).toHaveValue('6');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('cart') ?? '[]'))).toEqual([
    expect.objectContaining({ id: 1, product_id: 1, name: 'Blue Ball Pen', quantity: 6 }),
  ]);
});

test('the admin validates how a product is sold', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products/4');
  // Glue Stick's discount of 0 was never a discount: the form shows none.
  await expect(page.locator('#product-discount')).toHaveValue('');
  await page.getByRole('checkbox', { name: 'Sell single pieces' }).uncheck();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('main').getByRole('alert')).toHaveText('Choose at least one way to sell it: single pieces or packs.');

  await page.getByRole('checkbox', { name: 'Sell single pieces' }).check();
  await page.locator('#product-discount').fill('70');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('main').getByRole('alert')).toHaveText('The single piece discounted price must be less than the single piece price.');
  await page.locator('#product-discount').fill('');
  await page.getByRole('button', { name: 'Add color' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('main').getByRole('alert')).toHaveText('Each color needs a name.');
});

test('colors and packs: admin form → product page → cart → checkout → orders', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products/3');
  await page.getByRole('button', { name: 'Add color' }).click();
  await page.getByRole('textbox', { name: 'Name of color 1' }).fill('Red');
  await page.getByRole('button', { name: 'Add color' }).click();
  await page.getByRole('textbox', { name: 'Name of color 2' }).fill('Blue');
  await page.getByLabel('Shade of Blue').fill('#1565c0');
  // Geometry boxes vary in shade: the admin turns the color disclaimer on.
  await page.getByRole('checkbox', { name: 'Show color variation disclaimer' }).check();
  await page.getByRole('checkbox', { name: 'Pack/Bulk' }).check();
  await page.getByLabel('Pieces per pack').fill('10');
  await page.getByLabel('Pack price (₨)', { exact: true }).fill('900');
  // Room for two packs and a piece.
  await page.locator('#stock').fill('30');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL('/admin/products');

  // The card offers the choice in a dialog; the product page has it too.
  await page.goto('/products');
  await page.getByRole('button', { name: 'Choose options for Geometry Box' }).click();
  await expect(page.getByRole('dialog', { name: 'Geometry Box' }).getByRole('group', { name: 'Colors' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await page.goto('/products/geometry-box');

  const main = page.locator('main');
  await expect(main.getByRole('status').filter({ hasText: 'Product colors may vary slightly' })).toBeVisible();
  await expect(main).toContainText('Per piece');
  // Two colors: the customer chooses one (none to start with); single piece is where buying starts.
  await expect(main.getByRole('button', { name: 'Red', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(main.getByRole('heading', { name: 'Color (choose one)' })).toBeVisible();
  await expect(main.getByRole('button', { name: /^Single piece/ })).toHaveAttribute('aria-pressed', 'true');

  // Two packs of Blue…
  await main.getByRole('button', { name: /^Pack/ }).click();
  await main.getByRole('button', { name: 'Blue', exact: true }).click();
  await expect(main.getByRole('heading', { name: 'Color: Blue' })).toBeVisible();
  await main.getByRole('button', { name: 'One pack more' }).click();
  await expect(main).toContainText('2 packs = 20 pieces · ₨1,800');
  await main.getByRole('button', { name: 'Add to cart' }).click();
  // …and one Red single piece: two lines, three units.
  await main.getByRole('button', { name: /^Single piece/ }).click();
  await main.getByRole('button', { name: 'Red', exact: true }).click();
  await main.getByRole('button', { name: /Add to cart|Added to cart/ }).click();
  await expect(cartLink(page)).toHaveAccessibleName('Cart, 3 items');

  await page.goto('/cart');
  await expect(main.getByRole('spinbutton', { name: 'Quantity of Geometry Box (Pack of 10, Blue)' })).toHaveValue('2');
  await expect(main.getByRole('spinbutton', { name: 'Quantity of Geometry Box (Red)' })).toHaveValue('1');
  await expect(page.locator('aside')).toContainText('₨1,900');

  await loginCustomer(page, ACCOUNTS.ali.email, ACCOUNTS.ali.password, '/checkout');
  const summary = page.locator('aside');
  await expect(summary).toContainText('Geometry Box (Pack of 10, Blue) × 2');
  await expect(summary).toContainText('₨1,800');
  await expect(summary).toContainText('Geometry Box (Red) × 1');
  await page.getByLabel('Address *').fill('5 Color Street, Sahiwal');
  await chooseCity(page, 'Sahiwal');
  await page.getByRole('button', { name: 'Place Order' }).click();
  await expect(page).toHaveURL(/\/order-confirmation\/\d+/);
  await expect(main).toContainText('Geometry Box (Pack of 10, Blue)');
  await expect(main).toContainText('Geometry Box (Red)');
  expect(await page.evaluate(() => localStorage.getItem('cart'))).toBe('[]');
  // Two packs of 10 and a piece took 21 of the 30 pieces.
  expect((await (await page.request.get('/api/products/3')).json()).stock).toBe(9);

  // The admin sees what to pack.
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/orders');
  const newest = page.getByRole('row').nth(1);
  await expect(newest).toContainText('Geometry Box (Pack of 10, Blue) × 2');
  await expect(newest).toContainText('Geometry Box (Red) × 1');
});

test('a product without colors or packs looks and sells as before', async ({ page }) => {
  await page.goto('/products/eraser');
  const main = page.locator('main');
  await expect(main.getByRole('group', { name: 'Colors' })).toHaveCount(0);
  await expect(main.getByRole('button', { name: /^Pack/ })).toHaveCount(0);
  await main.getByRole('button', { name: 'Add to cart' }).click();
  const [line] = await page.evaluate(() => JSON.parse(localStorage.getItem('cart') ?? '[]'));
  expect(line).toEqual(expect.objectContaining({ name: 'Eraser', quantity: 1 }));
  expect(line).not.toHaveProperty('color');
  expect(line).not.toHaveProperty('purchase');
});

test.describe('image zoom', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/*.{jpg,jpeg,png}', (route) =>
      new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.fulfill({ contentType: 'image/png', body: PNG }),
    );
  });

  test('the photo magnifies under the mouse and resets when it leaves', async ({ page }) => {
    await page.goto('/products/blue-ball-pen');
    const photo = page.locator('main img[alt="Blue Ball Pen"]');
    await expect(photo).toBeVisible();
    const box = (await photo.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.75);
    await expect(photo).toHaveCSS('transform', 'matrix(2, 0, 0, 2, 0, 0)');
    // Magnified around the pointer (the frame's 1px border shifts it a fraction of a percent).
    const [x, y] = (await photo.evaluate((element) => element.style.transformOrigin)).split(' ').map((value) => Number.parseFloat(value));
    expect(x).toBeCloseTo(25, 0);
    expect(y).toBeCloseTo(75, 0);
    await page.mouse.move(0, 0);
    await expect(photo).toHaveCSS('transform', 'none');
  });
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('tapping the photo opens it large instead of magnifying it in place, and the page fits the phone', async ({ page }) => {
    await page.route('**/*.{jpg,jpeg,png}', (route) =>
      new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.fulfill({ contentType: 'image/png', body: PNG }),
    );
    await page.goto('/products/blue-ball-pen');
    const photo = page.locator('main img[alt="Blue Ball Pen"]');
    await photo.tap();
    await expect(page.getByRole('dialog', { name: 'Blue Ball Pen' })).toBeVisible();
    await expect(photo).toHaveCSS('transform', 'none');
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).tap();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

for (const viewport of [
  { name: 'phone', width: 390, height: 844 },
  { name: 'tablet', width: 820, height: 1180 },
]) {
  test(`product options and the admin form fit a ${viewport.name}`, async ({ page }) => {
    await configureGeometryBox(page);
    await page.setViewportSize(viewport);
    await page.goto('/products/geometry-box');
    const main = page.locator('main');
    await expect(main.getByRole('group', { name: 'Colors' })).toBeVisible();
    await expect(main.getByRole('button', { name: /^Pack/ })).toBeVisible();
    await expect(main.getByRole('button', { name: 'Add to cart' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

    await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
    await page.goto('/admin/products/3');
    await expect(page.getByRole('textbox', { name: 'Name of color 1' })).toHaveValue('Red');
    await expect(page.getByLabel('Pieces per pack')).toHaveValue('10');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
}

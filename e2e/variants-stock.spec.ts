import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ACCOUNTS, chooseCategory, loginAdmin, loginCustomer, resetData } from './support';

// Sizes as full variants (stock, single piece and pack prices and discounts per size), stock counted
// in pieces and taken by orders, prices set by the server, and the free-delivery setting.
// Each test builds on the one before it (a failure skips the rest rather than rerunning on reset data).
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);

const cartLink = (page: Page) => page.locator('header').getByRole('link', { name: /^Cart, / });

async function adminToken(request: APIRequestContext): Promise<string> {
  const response = await request.post('/api/admin/login', { data: { username: ACCOUNTS.admin.username, password: ACCOUNTS.admin.password } });
  return ((await response.json()) as { token: string }).token;
}

async function customerToken(request: APIRequestContext): Promise<string> {
  const response = await request.post('/api/auth/user-login', { data: { emailOrPhone: ACCOUNTS.ali.email, password: ACCOUNTS.ali.password } });
  return ((await response.json()) as { token: string }).token;
}

interface SizeJson {
  id: number;
  sizeName: string;
  stock: number;
  price: string;
  sellSingle?: boolean;
  sellPack?: boolean;
  packSize?: number;
  packPrice?: string;
  packSellingPrice?: string;
  packHasDiscount?: boolean;
}

/** The product (with its active sizes) as the shop lists it, found by name. */
async function productNamed(request: APIRequestContext, name: string): Promise<{ id: number; sizes: SizeJson[]; stock: number }> {
  const listed = await (await request.get(`/api/products?search=${encodeURIComponent(name)}&include_sizes=true`)).json();
  return listed.products[0];
}

const size = (product: { sizes: SizeJson[] }, name: string) => product.sizes.find((entry) => entry.sizeName === name)!;

test('the admin creates a product with sizes, each sold its own way', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products/new');
  await page.locator('#name').fill('E2E Highlighter');
  await chooseCategory(page, 'Stationery');
  await page.getByRole('switch', { name: 'Comes in sizes' }).click();

  // Sizes are named and priced in step 2 (Variants), their stock, discounts and packs set in step 3
  // (Stock & pricing); the first size starts from the product's (empty) prices.
  const rows = page.locator('li[aria-label^="Size"]');
  const cards = page.locator('li[aria-label^="Stock and prices of"]');
  await rows.nth(0).getByLabel('Size', { exact: true }).fill('Small');
  await rows.nth(0).getByLabel('Price (₨)').fill('20');
  const small = cards.nth(0);
  await expect(small).toHaveAccessibleName('Stock and prices of Size "Small"');
  await small.getByLabel('Stock (pieces)').fill('15');
  await small.getByLabel('Cost per piece (₨)').fill('10');
  await small.getByLabel('Discount (₨)', { exact: true }).fill('18');
  await small.getByRole('checkbox', { name: 'Pack/Bulk' }).check();
  await small.getByLabel('Pieces per pack').fill('10');
  await small.getByLabel('Pack price (₨)', { exact: true }).fill('180');
  await small.getByLabel('Pack discount (₨)').fill('170');
  await expect(small).toContainText('15 pieces · single ₨18 (was ₨20) · pack of 10 ₨170 (was ₨180)');

  await page.getByRole('button', { name: 'Add size' }).click();
  await rows.nth(1).getByLabel('Size', { exact: true }).fill('Medium');
  const medium = cards.nth(1);
  await medium.getByLabel('Stock (pieces)').fill('25');
  await medium.getByRole('checkbox', { name: 'Sell single pieces' }).uncheck();
  // Sold only in packs, its row has no single piece price to type.
  await expect(rows.nth(1).getByLabel('Price (₨)')).toBeDisabled();
  await medium.getByLabel('Pieces per pack').fill('12');
  // A mistake is caught before saving, named by its size.
  await page.getByRole('button', { name: 'Create product' }).click();
  await expect(page.locator('main').getByRole('alert')).toHaveText('Size "Medium": enter the pack price.');
  await expect(medium).toHaveClass(/border-sale/);
  await medium.getByLabel('Pack price (₨)', { exact: true }).fill('250');
  await medium.getByLabel('Pack discount (₨)').fill('0');

  await page.getByRole('button', { name: 'Add color' }).click();
  await page.getByRole('textbox', { name: 'Name of color 1' }).fill('Yellow');
  await page.getByRole('button', { name: 'Add color' }).click();
  await page.getByRole('textbox', { name: 'Name of color 2' }).fill('Pink');
  await page.getByRole('button', { name: 'Create product' }).click();
  await expect(page).toHaveURL('/admin/products');

  const product = await productNamed(page.request, 'E2E Highlighter');
  expect(size(product, 'Small')).toMatchObject({ stock: 15, price: '18.0', sellPack: true, packSize: 10, packPrice: '170.0', packSellingPrice: '180.0', packHasDiscount: true });
  // A pack discount of 0 is no discount.
  expect(size(product, 'Medium')).toMatchObject({ stock: 25, sellSingle: false, sellPack: true, packSize: 12, packPrice: '250.0', packHasDiscount: false });

  // The edit form loads the same, discounts only where there are some.
  await page.goto(`/admin/products/${product.id}`);
  await expect(cards.nth(0).getByLabel('Discount (₨)', { exact: true })).toHaveValue('18');
  await expect(cards.nth(1).getByLabel('Pack discount (₨)')).toHaveValue('');
  await expect(cards.nth(1).getByRole('checkbox', { name: 'Sell single pieces' })).not.toBeChecked();
});

test('the product page shows each size’s units, prices and discounts', async ({ page }) => {
  await page.goto('/products/e2e-highlighter');
  const main = page.locator('main');
  // The customer picks the size: until then the price is the lowest one.
  await expect(main.getByRole('button', { name: /^Small/ })).toHaveAttribute('aria-pressed', 'false');
  await expect(main).toContainText('From');
  await main.getByRole('button', { name: /^Small/ }).click();
  // Single piece: ₨18, ₨20 struck through; the pack: ₨170, ₨180 struck through.
  await expect(main.getByRole('button', { name: /^Single piece/ })).toContainText('₨18');
  await expect(main.getByRole('button', { name: /^Single piece/ }).locator('s')).toHaveText('₨20');
  await expect(main.getByRole('button', { name: /^Pack of 10/ })).toContainText('₨170');
  await expect(main.getByRole('button', { name: /^Pack of 10/ }).locator('s')).toHaveText('₨180');

  // Medium comes only in packs of 12, with no discount shown.
  await main.getByRole('button', { name: /^Medium/ }).click();
  await expect(main.getByRole('group', { name: 'Buy as' })).toHaveCount(0);
  // The price block (the price and its "Pack of 12 pieces" line) and the Medium button: no struck price.
  const price = main.getByText(/^Pack of 12 pieces/).locator('..');
  await expect(price).toContainText('₨250');
  await expect(price.locator('s')).toHaveCount(0);
  await expect(price).not.toContainText('Save');
  await expect(main.getByRole('button', { name: /^Medium/ }).locator('s')).toHaveCount(0);
  await expect(main.getByText('2 packs in stock')).toBeVisible();
});

test('15 pieces make one pack and five singles; a second pack is refused', async ({ page }) => {
  await page.goto('/products/e2e-highlighter');
  const main = page.locator('main');
  await main.getByRole('button', { name: /^Small/ }).click();
  await main.getByRole('button', { name: /^Pack of 10/ }).click();
  // Two colors: none is chosen for the customer.
  await expect(main.getByRole('button', { name: 'Yellow' })).toHaveAttribute('aria-pressed', 'false');
  await main.getByRole('button', { name: 'Yellow' }).click();
  await expect(main.getByText('1 pack in stock')).toBeVisible();
  await expect(main.getByRole('button', { name: 'One pack more' })).toBeEnabled();
  await main.getByRole('button', { name: 'One pack more' }).click();
  await expect(main.getByRole('alert')).toHaveText('Only 1 pack is available.');
  await main.getByRole('button', { name: 'Add to cart' }).click();
  await expect(main).toContainText('1 pack in your cart');
  // The pack took 10 of the 15 pieces: no second pack…
  await expect(main.getByRole('button', { name: 'All in your cart' })).toBeDisabled();
  await expect(main).toContainText('There are not enough pieces in stock for a pack of 10 with what is already in your cart.');

  // …but five single pieces.
  await main.getByRole('button', { name: /^Single piece/ }).click();
  for (let i = 0; i < 4; i += 1) await main.getByRole('button', { name: 'One more', exact: true }).click();
  await main.getByRole('button', { name: 'One more', exact: true }).click();
  await expect(main.getByRole('alert')).toHaveText('Only 5 pieces are available with what is already in your cart.');
  await main.getByRole('button', { name: 'Add to cart' }).click();
  await expect(cartLink(page)).toHaveAccessibleName('Cart, 6 items');

  // The cart shows each line, with the pack's pieces, and caps them at the stock.
  await page.goto('/cart');
  const packLine = page.locator('li').filter({ hasText: 'Pack of 10' });
  await expect(packLine).toContainText('1 pack = 10 pieces');
  await expect(packLine).toContainText('₨170');
  await expect(packLine.locator('s')).toHaveText('₨180');
  await expect(packLine.getByRole('button', { name: /^One more/ })).toBeDisabled();
  await expect(page.locator('aside')).toContainText('₨260');

  // A second pack typed into the cart is refused before checkout.
  await packLine.getByRole('spinbutton').fill('2');
  await expect(packLine.getByRole('spinbutton')).toHaveValue('1');
  await expect(packLine.getByRole('alert')).toHaveText('Only 1 pack is available.');
});

test('orders take pieces from the size bought, and the server refuses tampered carts', async ({ page, request }) => {
  const token = await customerToken(request);
  const product = await productNamed(request, 'E2E Highlighter');
  const medium = size(product, 'Medium');
  const small = size(product, 'Small');
  const order = (items: unknown[]) =>
    request.post('/api/orders', {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        items,
        shippingAddress: { name: 'Ali', email: ACCOUNTS.ali.email, phone: ACCOUNTS.ali.phone, address: '1 Stock Street' },
        paymentMethod: 'cod',
        deliverySlot: 'tomorrow-3:00-PM',
        // Totals sent by a browser are ignored.
        subtotal: 1,
        deliveryCharges: 0,
        total: 1,
      },
    });

  // A price edited in the browser is refused.
  const cheap = await order([{ id: product.id, sizeId: medium.id, purchase: 'pack', packSize: 12, quantity: 1, price: 1, color: 'Pink' }]);
  expect(cheap.status()).toBe(422);
  expect((await cheap.json()).errors).toEqual(['The price of “E2E Highlighter (Medium, Pack of 12, Pink)” has changed to ₨250.']);
  // So is more than the stock, and a color the product doesn't come in.
  const many = await order([{ id: product.id, sizeId: medium.id, purchase: 'pack', quantity: 3, color: 'Pink' }]);
  expect((await many.json()).errors).toEqual(['Only 2 packs of “E2E Highlighter (Medium, Pack of 12, Pink)” are available.']);
  const green = await order([{ id: product.id, sizeId: small.id, quantity: 1, color: 'Green' }]);
  expect((await green.json()).errors).toEqual(['The color “Green” of “E2E Highlighter” is no longer available.']);
  // A line without a color: the product comes in two, so one must be chosen (the quote the cart and
  // checkout use, and the order).
  const quote = await (await request.post('/api/cart/quote', { data: { items: [{ id: product.id, sizeId: small.id, quantity: 1 }] } })).json();
  expect(quote.ok).toBe(false);
  expect(quote.lines[0]).toMatchObject({ color: null, problems: ['Please select a color of “E2E Highlighter” before adding it to your cart.'] });
  const colorless = await order([{ id: product.id, sizeId: small.id, quantity: 1, price: 18 }]);
  expect(colorless.status()).toBe(422);
  expect((await colorless.json()).errors).toEqual(['Please select a color of “E2E Highlighter” before adding it to your cart.']);

  // One pack of Medium: 12 of its 25 pieces; Small keeps its 15.
  const placed = await order([{ id: product.id, sizeId: medium.id, purchase: 'pack', quantity: 1, price: 250, color: 'Pink' }]);
  expect(placed.status()).toBe(201);
  const { orderId } = await placed.json();
  const after = await productNamed(request, 'E2E Highlighter');
  expect(size(after, 'Medium').stock).toBe(13);
  expect(size(after, 'Small').stock).toBe(15);

  // The order records what was bought, priced by the server.
  const saved = await (await request.get(`/api/orders/${orderId}`, { headers: { Authorization: `Bearer ${token}` } })).json();
  expect(saved.items).toEqual([expect.objectContaining({ name: 'E2E Highlighter (Medium, Pack of 12, Pink)', price: 250, quantity: 1 })]);
  expect(saved).toMatchObject({ subtotal: '250.0', deliveryCharges: '89.0', total: 339 });
});

test('checkout places the cart; free delivery follows the amount set in Settings', async ({ page }) => {
  // The announcement bar states the default: free from ₨4,000.
  await page.goto('/');
  await expect(page.locator('[data-announcement]')).toContainText('Free delivery on orders of ₨4,000 or more');

  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/settings');
  await expect(page.locator('#free-delivery-threshold')).toHaveValue('4000');
  await page.locator('#free-delivery-threshold').fill('abc');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.locator('main').getByRole('alert')).toHaveText('Enter the free-delivery amount as a number of 0 or more (0 turns free delivery off).');
  await page.locator('#free-delivery-threshold').fill('300');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.locator('main').getByRole('status').filter({ hasText: 'Saved' })).toHaveText('Saved. Delivery is a fixed ₨89. Delivery is free on orders of ₨300 or more.');

  // Geometry Box costs ₨100: two are ₨200 plus delivery, three are free to deliver.
  await page.goto('/products/geometry-box');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'One more', exact: true }).click();
  await main.getByRole('button', { name: 'Add to cart' }).click();
  await page.goto('/cart');
  const summary = page.locator('aside');
  await expect(summary).toContainText('Add ₨100 more for free delivery.');
  await expect(summary).toContainText('₨289');
  await main.getByRole('button', { name: 'One more Geometry Box' }).click();
  await expect(summary.getByText('Free', { exact: true })).toBeVisible();
  await expect(summary).toContainText('₨300');

  await loginCustomer(page, ACCOUNTS.ali.email, ACCOUNTS.ali.password, '/checkout');
  await expect(page.locator('aside')).toContainText('Free');
  await page.getByLabel('Address *').fill('3 Free Delivery Road');
  await page.locator('button[aria-pressed]').first().click();
  await page.getByRole('button', { name: 'Place Order' }).click();
  await expect(page).toHaveURL(/\/order-confirmation\/\d+/);
  await expect(page.locator('main')).toContainText('Free');
  const geometry = await (await page.request.get('/api/products/3')).json();
  expect(geometry.stock).toBe(17);

  // 0 turns free delivery off.
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/settings');
  await page.locator('#free-delivery-threshold').fill('0');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.locator('main').getByRole('status').filter({ hasText: 'Saved' })).toHaveText('Saved. Delivery is a fixed ₨89. Free delivery is off.');
  const settings = await (await page.request.get('/api/settings')).json();
  // The delivery settings (the response also carries the store hours and later settings).
  expect(settings).toMatchObject({
    deliveryCharge: 89,
    freeDeliveryThreshold: 0,
    deliveryPricing: 'flat',
    storeLocation: null,
    deliveryRatePerKm: null,
    deliveryMinCharge: null,
    deliveryMaxKm: null,
    minimumOrderAmount: 0,
  });
  expect(settings.storeHours).toHaveLength(7);
});

test('the listing adds simple products with a stepper and opens options for the rest', async ({ page }) => {
  await page.goto('/products?search=Highlighter');
  const card = page.locator('article').filter({ hasText: 'E2E Highlighter' });
  await expect(card).toContainText('From');
  await card.getByRole('button', { name: 'Choose options for E2E Highlighter' }).click();
  const dialog = page.getByRole('dialog', { name: 'E2E Highlighter' });
  await dialog.getByRole('button', { name: /^Small/ }).click();
  await dialog.getByRole('button', { name: 'Yellow' }).click();
  await dialog.getByRole('button', { name: /^Single piece/ }).click();
  await dialog.getByRole('button', { name: 'One more', exact: true }).click();
  await dialog.getByRole('button', { name: 'Add to cart' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(card).toContainText('2 in cart');

  // A product sold one way: Add puts one in, then a stepper on its cart line, capped by the stock
  // (Red Notebook has 5).
  await page.goto('/products?search=Notebook');
  const notebook = page.locator('article').filter({ hasText: 'Red Notebook' });
  await notebook.getByRole('button', { name: 'Add Red Notebook to cart' }).click();
  for (let i = 0; i < 4; i += 1) await notebook.getByRole('button', { name: 'One more Red Notebook' }).click();
  await expect(notebook).toContainText('5 in cart');
  await notebook.getByRole('button', { name: 'One more Red Notebook' }).click();
  await expect(notebook.getByRole('alert')).toHaveText('All the stock of this item is already in your cart.');
  await expect(notebook).toContainText('5 in cart');

  const cart = await page.evaluate(() => JSON.parse(localStorage.getItem('cart') ?? '[]'));
  expect(cart).toEqual([
    expect.objectContaining({ name: 'E2E Highlighter', sizeName: 'Small', color: 'Yellow', price: 18, originalPrice: 20, quantity: 2 }),
    expect.objectContaining({ name: 'Red Notebook', price: 90, originalPrice: 120, quantity: 5 }),
  ]);
});

test('removing a size in the form removes it from the shop; sizes can be turned off', async ({ page, request }) => {
  const token = await adminToken(request);
  const product = await productNamed(request, 'E2E Highlighter');
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto(`/admin/products/${product.id}`);
  await page.getByRole('button', { name: 'Remove Size "Medium"' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL('/admin/products');
  const after = await (await request.get(`/api/products/${product.id}?include_sizes=all`, { headers: { Authorization: `Bearer ${token}` } })).json();
  expect(after.sizes.map((entry: SizeJson) => entry.sizeName)).toEqual(['Small']);

  // Without sizes, the product has its own stock and prices again.
  await page.goto(`/admin/products/${product.id}`);
  await page.getByRole('switch', { name: 'Comes in sizes' }).click();
  await expect(page.locator('main').getByRole('status').filter({ hasText: 'Saving without sizes' })).toBeVisible();
  await page.locator('#stock').fill('40');
  await page.locator('#product-price').fill('25');
  await page.locator('#product-discount').fill('');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL('/admin/products');
  const plain = await (await request.get(`/api/products/${product.id}?include_sizes=all`, { headers: { Authorization: `Bearer ${token}` } })).json();
  expect(plain).toMatchObject({ hasSizes: false, stock: 40, price: '25.0', sizes: [] });
});

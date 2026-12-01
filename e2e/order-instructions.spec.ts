import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ACCOUNTS, adminToken, chooseCity, loginAdmin, loginCustomer, resetData } from './support';

// Order instructions: optional plain text the customer (or a guest, or staff taking a phone order)
// writes at checkout, at most 500 characters. They are saved with the order, shown as text (never as
// HTML) to the customer and the admin, go into the rider's message, and survive status changes.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);

const NOTE = 'Call before coming.\nLeave it at <b>Gate 2</b> <script>window.__xss = 1; alert(1)</script>';
const NOTE_TEXT = 'Call before coming. Leave it at <b>Gate 2</b> <script>window.__xss = 1; alert(1)</script>';
const bearer = async (request: APIRequestContext) => ({ Authorization: `Bearer ${await adminToken(request)}` });

/** No script from the instructions may run: no dialog, no global it would set. */
function watchForScripts(page: Page): () => Promise<void> {
  const dialogs: string[] = [];
  page.on('dialog', async (dialog) => {
    dialogs.push(dialog.message());
    await dialog.dismiss();
  });
  return async () => {
    expect(dialogs).toEqual([]);
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  };
}

async function addGeometryBox(page: Page): Promise<void> {
  await page.goto('/products/geometry-box');
  await page.locator('main').getByRole('button', { name: 'Add to Cart' }).first().click();
}

async function customerCheckout(page: Page, instructions?: string): Promise<string> {
  await addGeometryBox(page);
  await loginCustomer(page, ACCOUNTS.ali.email, ACCOUNTS.ali.password, '/checkout');
  await expect(page.getByRole('heading', { name: 'Checkout' })).toBeVisible();
  await page.getByLabel('Address *').fill('12 Test Street, Sahiwal');
  await chooseCity(page, 'Sahiwal');
  const field = page.getByLabel('Order Instructions (Optional)');
  await expect(field).toHaveAttribute('placeholder', 'Any special instructions for your order?');
  await expect(page.getByText('0/500 characters')).toBeVisible();
  if (instructions !== undefined) await field.fill(instructions);
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page).toHaveURL(/\/order-confirmation\/\d+$/);
  return page.url().split('/').pop()!;
}

let withNote = '';

test('a customer places an order without instructions', async ({ page, request }) => {
  const orderId = await customerCheckout(page);
  await expect(page.locator('main')).toContainText('Geometry Box');
  await expect(page.getByText('Your order instructions')).toHaveCount(0);
  const details = await (await request.get(`/api/admin/orders/${orderId}`, { headers: await bearer(request) })).json();
  expect(details.instructions).toBeNull();
});

test('a customer writes instructions: saved, and shown as plain text with its line break', async ({ page }) => {
  const scriptsRan = watchForScripts(page);
  withNote = await customerCheckout(page, NOTE);
  const card = page.locator('main').locator('[data-slot="card"]').filter({ hasText: 'Your order instructions' });
  await expect(card).toContainText(NOTE_TEXT);
  // The markup is text on the page, not elements.
  await expect(card.locator('b, script')).toHaveCount(0);
  expect(await card.locator('p').innerText()).toBe(NOTE);
  // Still there after a reload.
  await page.reload();
  await expect(card).toContainText('Leave it at <b>Gate 2</b>');
  await scriptsRan();
});

test('the admin reads them on the order page, the list marks the order, the rider gets them', async ({ page }) => {
  const scriptsRan = watchForScripts(page);
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/orders');
  const row = page.getByRole('row').filter({ has: page.getByRole('link', { name: `#${withNote}` }) });
  await expect(row).toContainText('Instructions');

  await page.goto(`/admin/orders/${withNote}`);
  const section = page.getByRole('region', { name: 'Order instructions' });
  await expect(section).toBeVisible();
  expect(await section.locator('p').innerText()).toBe(NOTE);
  await expect(section.locator('b, script')).toHaveCount(0);
  const share = await page.getByRole('link', { name: 'Share on WhatsApp' }).getAttribute('href');
  expect(decodeURIComponent(share!.replace('https://wa.me/?text=', ''))).toContain(`Delivery time: `);
  expect(decodeURIComponent(share!.replace('https://wa.me/?text=', ''))).toContain(`Instructions: ${NOTE}`);

  // A status change keeps them.
  const saved = page.waitForResponse((response) => response.url().endsWith(`/api/orders/${withNote}`) && response.request().method() === 'PUT');
  await page.getByLabel(`Status of order ${withNote}`).selectOption('on-the-way');
  expect((await saved).status()).toBe(200);
  await page.reload();
  await expect(page.getByLabel(`Status of order ${withNote}`)).toHaveValue('on-the-way');
  expect(await page.getByRole('region', { name: 'Order instructions' }).locator('p').innerText()).toBe(NOTE);
  await scriptsRan();
});

test('a guest writes instructions; the order link shows them', async ({ page }) => {
  await addGeometryBox(page);
  await page.goto('/checkout');
  await expect(page.getByText('No account needed.')).toBeVisible();
  await page.getByLabel('Full name *').fill('Guest Note');
  await page.getByLabel('Phone number *').fill('0300 555 1212');
  await page.getByLabel('Address *').fill('House 4, Street 9, Farid Town near the park');
  await chooseCity(page, 'Sahiwal');
  await page.getByLabel('Order Instructions (Optional)').fill('  Ring the bell twice.  ');
  await expect(page.getByText('24/500 characters')).toBeVisible();
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page).toHaveURL(/\/order-confirmation\/\d+#t=[\w-]{43}$/);
  const card = page.locator('main').locator('[data-slot="card"]').filter({ hasText: 'Your order instructions' });
  await expect(card.locator('p')).toHaveText('Ring the bell twice.');
});

test('the server refuses instructions too long or not text, and places nothing', async ({ page, request }) => {
  const headers = await bearer(request);
  const count = async () => (await (await request.get('/api/orders?perPage=1', { headers })).json()).pagination.totalCount;
  const before = await count();
  const guestOrder = (instructions: unknown) =>
    request.post('/api/orders', {
      data: {
        guest: true,
        items: [{ id: 3, quantity: 1 }],
        shippingAddress: { name: 'Api Guest', phone: '0311 2224444', address: 'House 1, Street 2, Model Town', city: 'Sahiwal' },
        paymentMethod: 'cod',
        deliverySlot: 'tomorrow-3:00-PM',
        instructions,
      },
    });
  const tooLong = await guestOrder('a'.repeat(501));
  expect(tooLong.status()).toBe(422);
  expect((await tooLong.json()).errors).toEqual(['Order instructions can be at most 500 characters.']);
  const notText = await guestOrder({ html: '<script>' });
  expect(notText.status()).toBe(422);
  expect((await notText.json()).errors).toEqual(['Order instructions must be text.']);

  const login = await request.post('/api/auth/user-login', { data: { emailOrPhone: ACCOUNTS.sara.email, password: ACCOUNTS.sara.password } });
  const customer = await request.post('/api/orders', {
    headers: { Authorization: `Bearer ${(await login.json()).token}` },
    data: {
      items: [{ id: 3, quantity: 1 }],
      shippingAddress: { name: 'Sara', email: ACCOUNTS.sara.email, phone: ACCOUNTS.sara.phone, address: 'Flat 5', city: 'Sahiwal' },
      paymentMethod: 'cod',
      deliverySlot: 'tomorrow-3:00-PM',
      instructions: 'b'.repeat(501),
    },
  });
  expect(customer.status()).toBe(422);
  expect(await count()).toBe(before);

  // The text area itself stops at 500.
  await addGeometryBox(page);
  await page.goto('/checkout');
  const field = page.getByLabel('Order Instructions (Optional)');
  await expect(field).toHaveAttribute('maxlength', '500');
  await field.fill('x'.repeat(520));
  await expect(field).toHaveValue('x'.repeat(500));
  await expect(page.getByText('500/500 characters')).toBeVisible();
});

test('orders without instructions are unchanged: no key in their JSON, no card on their page', async ({ page, request }) => {
  const headers = await bearer(request);
  const seeded = await (await request.get('/api/orders/1', { headers })).json();
  expect(seeded).not.toHaveProperty('instructions');
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/orders/1');
  await expect(page.getByRole('heading', { name: 'Ordered items' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Order instructions' })).toHaveCount(0);
});

test('staff add the customer’s instructions to a phone order', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/orders/new');
  await page.locator('#name').fill('Phone Note E2E');
  await page.locator('#phone').fill('03449990011');
  await page.locator('#address').fill('9 Counter Street');
  await chooseCity(page, 'Sahiwal');
  await page.getByLabel('Order Instructions (Optional)').fill('Deliver after 5 pm');
  await page.getByPlaceholder('Search products...').fill('Geometry');
  await page.getByRole('button', { name: 'Add Geometry Box' }).click();
  await page
    .getByRole('button', { name: /Today|Tomorrow/ })
    .first()
    .click();
  const created = page.waitForResponse((response) => response.url().endsWith('/api/orders') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Create Order' }).click();
  const { orderId } = await (await created).json();
  await expect(page).toHaveURL(`/admin/orders/${orderId}`);
  await expect(page.getByRole('region', { name: 'Order instructions' })).toContainText('Deliver after 5 pm');
});

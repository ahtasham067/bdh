import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ACCOUNTS, adminToken, chooseCity, flatRateCard, loginAdmin, resetData } from './support';

// Guest checkout: an order without an account. The contact details are checked by the page and the
// server alike, the confirmation link carries a secret token in its fragment, a phone number places
// at most 5 orders a day, and the admin sees the order marked "Guest". Logged-in checkout is unchanged.
test.describe.configure({ mode: 'serial' });
// Delivery at a flat ₨89 (as before courier delivery): the bills below are built on it.
test.beforeAll(async () => {
  await resetData();
  await flatRateCard(89);
});

const GUEST = {
  name: 'Guest Shopper',
  phone: '+92 300 111 2222',
  normalized: '03001112222',
  address: 'House 4, Street 9, Farid Town near the park',
  city: 'Sahiwal',
};

async function addGeometryBox(page: Page): Promise<void> {
  await page.goto('/products/geometry-box');
  await page.locator('main').getByRole('button', { name: 'Add to Cart' }).first().click();
}

function guestOrder(request: APIRequestContext, overrides: Record<string, unknown> = {}) {
  return request.post('/api/orders', {
    data: {
      guest: true,
      items: [{ id: 3, quantity: 1 }],
      shippingAddress: { name: 'Api Guest', phone: '0311 2223333', address: 'House 1, Street 2, Model Town', city: 'Sahiwal' },
      paymentMethod: 'cod',
      deliverySlot: 'tomorrow-3:00-PM',
      ...overrides,
    },
  });
}

let guestOrderId = '';

test('a guest orders without an account and reopens the order by its link', async ({ page }) => {
  await addGeometryBox(page);
  await page.goto('/checkout');
  await expect(page).toHaveURL('/checkout');
  await expect(page.getByText('No account needed.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Have one? Log in' })).toHaveAttribute('href', '/login?redirect=/checkout');
  await expect(page.getByLabel('Email (optional)')).toBeVisible();

  // The page checks the details with the server's rules before sending anything.
  await page.getByLabel('Full name *').fill('Guest Shopper');
  await page.getByLabel('Phone number *').fill('12345');
  await page.getByLabel('Address *').fill('Short');
  await chooseCity(page, 'Sahiwal');
  await page.getByRole('button', { name: 'Place order' }).click();
  const error = page.locator('main').getByRole('alert');
  await expect(error).toContainText('Please enter a valid Pakistani mobile number, like 0300 1234567.');
  await expect(error).toContainText('Please enter your full address');

  await page.getByLabel('Phone number *').fill(GUEST.phone);
  await page.getByLabel('Address *').fill(GUEST.address);
  await chooseCity(page, 'Sahiwal');
  await expect(page.locator('aside')).toContainText('₨89');
  await page.getByRole('button', { name: 'Place order' }).click();

  await expect(page).toHaveURL(/\/order-confirmation\/\d+#t=[\w-]{43}$/);
  const url = new URL(page.url());
  guestOrderId = url.pathname.split('/').pop()!;
  const main = page.locator('main');
  await expect(main).toContainText(`Order ID: ${guestOrderId}`);
  await expect(main).toContainText(GUEST.name);
  await expect(main).toContainText(`Phone: ${GUEST.normalized}`);
  await expect(main).toContainText("Keep this page's link to check your order later.");
  await expect(main.getByRole('link', { name: 'View my orders' })).toHaveCount(0);

  // The link keeps working; a wrong token finds nothing.
  await page.reload();
  await expect(main).toContainText(GUEST.name);
  // (From another page: changing only the fragment doesn't load the page again.)
  await page.goto('/products');
  await page.goto(`/order-confirmation/${guestOrderId}#t=${'A'.repeat(43)}`);
  await expect(page.getByRole('heading', { name: 'Order not found' })).toBeVisible();
});

test('the guest is remembered on this device, and can clear it', async ({ page }) => {
  // Same browser context as a returning guest: the details come from the last successful order.
  await addGeometryBox(page);
  await page.goto('/checkout');
  await page.evaluate((details) => localStorage.setItem('guestCheckout', JSON.stringify(details)), {
    name: GUEST.name,
    phone: GUEST.normalized,
    email: '',
    address: GUEST.address,
  });
  await page.reload();
  await expect(page.getByLabel('Full name *')).toHaveValue(GUEST.name);
  await expect(page.getByLabel('Phone number *')).toHaveValue(GUEST.normalized);
  await page.getByRole('button', { name: 'Not you? Clear saved details' }).click();
  await expect(page.getByLabel('Full name *')).toHaveValue('');
  expect(await page.evaluate(() => localStorage.getItem('guestCheckout'))).toBeNull();
});

test('the order link only opens with its token; a guest order needs the explicit flag', async ({ request }) => {
  const placed = await guestOrder(request);
  expect(placed.status()).toBe(201);
  const { orderId, guestToken } = await placed.json();
  expect(Object.keys(await placed.json()).sort()).toEqual(['guestToken', 'orderId']);

  const opened = await request.post(`/api/orders/${orderId}/guest`, { data: { token: guestToken } });
  expect(opened.status()).toBe(200);
  expect(await opened.json()).toMatchObject({ id: orderId, guest: true, deliveryCharges: '89.0' });
  for (const token of ['', 'A'.repeat(43), guestToken.slice(1)]) {
    expect((await request.post(`/api/orders/${orderId}/guest`, { data: { token } })).status()).toBe(404);
  }
  // A customer's order is never reachable this way.
  expect((await request.post('/api/orders/1/guest', { data: { token: guestToken } })).status()).toBe(404);

  // Without `guest: true` (a JSON boolean), no session is still a 401.
  expect((await guestOrder(request, { guest: undefined })).status()).toBe(401);
  expect((await guestOrder(request, { guest: 'true' })).status()).toBe(401);
});

test('the server checks every detail and prices the order itself', async ({ request }) => {
  const invalid = await guestOrder(request, {
    shippingAddress: { name: 'A', phone: '042 1234567', email: 'nope', address: 'Short', city: 'Sahiwal' },
    paymentMethod: 'card',
    deliverySlot: '',
  });
  expect(invalid.status()).toBe(422);
  expect((await invalid.json()).errors).toEqual([
    'Please enter your full name.',
    'Please enter a valid Pakistani mobile number, like 0300 1234567.',
    'Please enter a valid email address, or leave it empty.',
    'Please enter your full address: house number, street, area and a nearby landmark.',
    'Please choose a delivery time slot.',
    // The test stack has online payment (PayFast's mock) on; without it the message is
    // "Cash on delivery is the only payment method for now."
    'Please choose a payment method we offer: cash on delivery or an online payment.',
  ]);

  // Tampered prices and totals: a changed item price is refused, totals are recomputed.
  const tamperedPrice = await guestOrder(request, { items: [{ id: 3, quantity: 1, price: 1 }] });
  expect(tamperedPrice.status()).toBe(422);
  expect(JSON.stringify(await tamperedPrice.json())).toContain('The price of');
  // A delivery charge that isn't the server's is refused with the right one; totals are recomputed.
  const tamperedCharge = await guestOrder(request, { deliveryCharges: 0 });
  expect(tamperedCharge.status()).toBe(422);
  expect((await tamperedCharge.json()).errors).toEqual(['The delivery charge to Sahiwal is now ₨89. Please check your order and place it again.']);
  const tamperedTotals = await guestOrder(request, { subtotal: 1, total: 1 });
  expect(tamperedTotals.status()).toBe(201);
  const { orderId, guestToken } = await tamperedTotals.json();
  const order = await (await request.post(`/api/orders/${orderId}/guest`, { data: { token: guestToken } })).json();
  expect(order).toMatchObject({ subtotal: '100.0', deliveryCharges: '89.0', total: 189 });
});

test('one phone number places at most 5 guest orders a day; failed attempts do not count', async ({ request }) => {
  const phone = '0345 9876543';
  // A refused order doesn't use up the number.
  expect((await guestOrder(request, { shippingAddress: { name: 'Limit Guest', phone, address: 'x', city: 'Sahiwal' } })).status()).toBe(422);
  for (let placed = 0; placed < 5; placed++) {
    expect(
      (await guestOrder(request, { shippingAddress: { name: 'Limit Guest', phone, address: 'House 7, Street 1, Civil Lines', city: 'Sahiwal' } })).status(),
    ).toBe(201);
  }
  // The same number typed another way is the same number.
  const sixth = await guestOrder(request, {
    shippingAddress: { name: 'Limit Guest', phone: '+923459876543', address: 'House 7, Street 1, Civil Lines', city: 'Sahiwal' },
  });
  expect(sixth.status()).toBe(429);
  expect((await sixth.json()).message).toBe('Too many orders from this phone number or network. Please try again later, or call or WhatsApp us to order.');
});

test('the admin sees guest orders marked, with the guest’s details', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/orders');
  const row = page.getByRole('row').filter({ hasText: `#${guestOrderId}` });
  await expect(row).toContainText('Guest');
  await expect(row).toContainText(GUEST.normalized);

  await page.goto(`/admin/orders/${guestOrderId}`);
  const main = page.locator('main');
  await expect(main).toContainText('Ordered without an account.');
  await expect(main).toContainText(GUEST.name);
  await expect(main.getByRole('link', { name: GUEST.normalized }).first()).toHaveAttribute('href', `tel:${GUEST.normalized}`);
  await expect(main).toContainText(GUEST.address);
});

test("a logged-in customer's order is unchanged: only its id comes back, and it is theirs", async ({ request }) => {
  const login = await request.post('/api/auth/user-login', { data: { emailOrPhone: ACCOUNTS.ali.email, password: ACCOUNTS.ali.password } });
  const { token } = await login.json();
  const placed = await request.post('/api/orders', {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      // `guest` is ignored with a session.
      guest: true,
      items: [{ id: 3, quantity: 1 }],
      shippingAddress: { name: ACCOUNTS.ali.name, email: ACCOUNTS.ali.email, phone: ACCOUNTS.ali.phone, address: '12 Test Street, Sahiwal', city: 'Sahiwal' },
      paymentMethod: 'cod',
      deliverySlot: 'tomorrow-3:00-PM',
    },
  });
  expect(placed.status()).toBe(201);
  const body = await placed.json();
  expect(Object.keys(body)).toEqual(['orderId']);

  const details = await request.get(`/api/admin/orders/${body.orderId}`, { headers: { Authorization: `Bearer ${await adminToken(request)}` } });
  const order = await details.json();
  expect(order.guest).toBe(false);
  expect(order.customer).toMatchObject({ email: ACCOUNTS.ali.email });
});

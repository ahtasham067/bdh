import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ACCOUNTS, adminToken, chooseUrgent, fitsWidth, loginAdmin, loginCustomer, ordering, putSettings, resetData, SHOP, stubGoogleMaps } from './support';

// Delivery by distance inside a radius: the admin sets the shop, the radius, a base charge and a rate
// per km; inside the circle customers are charged base + rate × road km, outside it they still order
// (cash on delivery, normal delivery only) and the shop sets the charge on the order, which works the
// total out again. The checkout's place search (Google Places, mocked by the test stack) sets the pin;
// road distances are the mock Google Routes' (straight line × 1.3). Logged-in customers save addresses for next time.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);
test.afterAll(resetData);
test.beforeEach(({ page }) => stubGoogleMaps(page));

const SUMMARY = (page: Page) => page.locator('aside');
const FARID_TOWN = { lat: 30.67661, lng: 73.052442 };
const LAHORE = { lat: 31.5204, lng: 74.3587 };
const TO_CONFIRM = 'Delivery charges will be discussed. The shopkeeper will tell you.';

async function addGeometryBox(page: Page): Promise<void> {
  await page.goto('/products/geometry-box');
  await page.locator('main').getByRole('button', { name: 'Add to Cart' }).first().click();
}

async function searchPlace(page: Page, typed: string, pick: RegExp): Promise<void> {
  await page.getByLabel('Search your city or area').fill(typed);
  await page.getByRole('option', { name: pick }).click();
}

async function guestDetails(page: Page, name: string, phone: string, address: string): Promise<void> {
  await page.getByLabel('Full name *').fill(name);
  await page.getByLabel('Phone number *').fill(phone);
  await page.getByLabel('Address *').fill(address);
}

const admin = async (request: APIRequestContext) => ({ Authorization: `Bearer ${await adminToken(request)}` });

test('the admin sets distance delivery: shop, radius, base charge, rate, and urgent delivery', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/settings');
  await page.getByLabel(/^Distance-based delivery charges/).click();
  await page.getByLabel('Coordinates (latitude, longitude) or a Google Maps link').fill(`${SHOP.lat}, ${SHOP.lng}`);
  await page.getByLabel('Delivery radius (km)').fill('9');
  await page.getByLabel('Base charge (₨)').fill('50');
  await page.getByLabel('Rate per km (₨)').fill('25');
  await page.getByLabel('Minimum charge (₨)').fill('');
  // The "for example" line follows the fields.
  await expect(page.getByText('For example, 3.2 km by road → ₨130.')).toBeVisible();
  await page.getByRole('checkbox', { name: /Offer urgent delivery/ }).check();
  await page.getByLabel('Urgent delivery charge (₨)').fill('300');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(
    page.getByText(
      /^Saved\. Delivery by distance: ₨50 \+ ₨25 per km within 9 km of our shop; farther, the shop confirms the charge\..*Urgent delivery: ₨300\./,
    ),
  ).toBeVisible();
  expect(await fitsWidth(page)).toBe(true);

  const settings = await (await page.request.get('/api/settings')).json();
  expect(settings).toMatchObject({
    deliveryPricing: 'distance',
    storeLocation: SHOP,
    deliveryMaxKm: 9,
    deliveryBaseCharge: 50,
    deliveryRatePerKm: 25,
    deliveryMinCharge: null,
    urgentEnabled: true,
    urgentCharge: 300,
    placesEnabled: true,
  });
  expect(settings).not.toHaveProperty('zoneRadiusKm');
});

let urgentOrder = '';

test('a guest inside the area searches their area, is priced by road, and picks urgent delivery and a time', async ({ page }) => {
  await addGeometryBox(page);
  await page.goto('/cart');
  await expect(SUMMARY(page)).toContainText('₨50 + ₨25 per km within 9 km of our shop; farther, the shop confirms the charge');

  await page.goto('/checkout');
  await guestDetails(page, 'Radius Guest', '0300 4445566', 'House 7, Street 2, Farid Town');
  await searchPlace(page, 'farid', /Farid Town/);
  await expect(page.getByText(/8\.2 km by road from our shop · Delivery ₨255/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Place order' })).toBeEnabled();

  await chooseUrgent(page);
  await expect(SUMMARY(page)).toContainText('₨300');
  await expect(page.getByRole('button', { name: 'Place order' })).toBeDisabled();
  await page
    .locator('main button[aria-pressed]')
    .filter({ hasText: /Delivery/ })
    .first()
    .click();
  expect(await fitsWidth(page)).toBe(true);
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page).toHaveURL(/\/order-confirmation\/\d+#t=/);
  urgentOrder = new URL(page.url()).pathname.split('/').pop()!;
  await expect(page.locator('main')).toContainText('₨300');
});

test('the admin sees the option, the place and the road km', async ({ request }) => {
  const details = await (await request.get(`/api/admin/orders/${urgentOrder}`, { headers: await admin(request) })).json();
  expect(details).toMatchObject({
    deliveryCharges: 300,
    deliveryOption: 'urgent',
    deliveryPlace: 'Farid Town, Sahiwal, Punjab, Pakistan',
    deliveryChargePending: false,
    deliveryLocation: { latitude: FARID_TOWN.lat, longitude: FARID_TOWN.lng, distanceKm: 8.2, distanceSource: 'road' },
  });
});

let outsideOrder = '';
let outsideLink = '';

test('outside the area: the order goes on, cash only and normal delivery, with the charge to be confirmed', async ({ page, request }) => {
  await addGeometryBox(page);
  await page.goto('/checkout');
  await guestDetails(page, 'Lahore Guest', '0300 4445577', 'House 9, Main Boulevard, Gulberg');
  await searchPlace(page, 'gulberg', /Gulberg/);
  await expect(page.getByText(TO_CONFIRM)).toBeVisible();
  await expect(SUMMARY(page)).toContainText('To be confirmed');
  await expect(SUMMARY(page)).toContainText('+ delivery');
  // Urgent delivery and online payment need a known charge.
  await expect(page.getByRole('radio', { name: /Urgent delivery/ })).toBeDisabled();
  await expect(page.getByText('Only inside our delivery area: your location is outside it.')).toBeVisible();
  await expect(page.getByRole('radio', { name: /Bank card|Easypaisa|JazzCash/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page).toHaveURL(/\/order-confirmation\/\d+#t=/);
  outsideLink = page.url();
  outsideOrder = new URL(outsideLink).pathname.split('/').pop()!;
  const main = page.locator('main');
  await expect(main).toContainText('To be confirmed by the shop');
  await expect(main).toContainText(TO_CONFIRM);
  await expect(main).toContainText('Normal delivery (within 7 days)');

  // Straight to the API: urgent, or online payment, outside the area is refused; no map means no pin.
  const { options } = await ordering(request);
  const order = (extra: Record<string, unknown>) => ({
    guest: true,
    items: [{ id: 3, product_id: 3, quantity: 1 }],
    shippingAddress: { name: 'Api Guest', phone: '03004445588', address: 'House 1, Gulberg, Lahore' },
    paymentMethod: 'cod',
    ...extra,
  });
  const urgent = await request.post('/api/orders', { data: order({ deliveryOption: 'urgent', deliverySlot: options[0].id, deliveryLocation: LAHORE }) });
  expect((await urgent.json()).errors).toEqual(['Urgent delivery is only available inside our delivery area. Please choose normal delivery.']);
  const online = await request.post('/api/orders', { data: order({ deliveryOption: 'normal', deliveryLocation: LAHORE, paymentMethod: 'payfast_card' }) });
  expect(online.status()).toBe(422);
  expect(JSON.stringify(await online.json())).toContain('cash on delivery');
  const unknown = await request.post('/api/orders', { data: order({ deliveryOption: 'express', deliveryLocation: FARID_TOWN }) });
  expect((await unknown.json()).errors).toEqual(['Choose normal or urgent delivery.']);
  expect((await request.post('/api/orders', { data: order({ deliveryOption: 'normal' }) })).status()).toBe(422);
  expect((await request.post('/api/orders', { data: order({ deliveryOption: 'normal', noDeliveryPin: true }) })).status()).toBe(201);
});

test('the shop sets the charge: the bill is worked out again everywhere, rounded to the rupee', async ({ page, request }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/orders?deliveryCharge=pending');
  const row = page.locator('main').getByText(`#${outsideOrder}`).first();
  await expect(row).toBeVisible();
  await expect(page.locator('main').getByText('Delivery charge to confirm').first()).toBeVisible();

  await page.goto(`/admin/orders/${outsideOrder}`);
  const main = page.locator('main');
  await expect(main).toContainText('Delivery charge to be confirmed');
  await expect(main.getByText('To be confirmed', { exact: true })).toBeVisible();
  // ₨100 of items + ₨420.70: the total rounds to ₨521.
  await main.getByLabel('Delivery charge (₨)').fill('420.70');
  await expect(main).toContainText('New total: ₨521');
  await main.getByRole('button', { name: 'Set delivery charge' }).click();
  await expect(main).toContainText('Saved. The total is now ₨521.');
  await expect(main).toContainText('₨420.70');
  await expect(main).toContainText('+₨0.30');
  // The WhatsApp confirmation, which waited for the charge, goes out now; the page reads it without a reload.
  await expect(main).toContainText('Sent, waiting for the customer', { timeout: 10_000 });

  const details = await (await request.get(`/api/admin/orders/${outsideOrder}`, { headers: await admin(request) })).json();
  expect(details).toMatchObject({ deliveryCharges: 420.7, roundingAdjustment: 0.3, total: 521, deliveryChargePending: false });
  expect(details.deliveryChargeSetAt).toBeTruthy();
  // The rider message has the cash to collect.
  const share = (await main.getByRole('link', { name: 'Share on WhatsApp' }).getAttribute('href'))!;
  expect(decodeURIComponent(share)).toContain('Collect: ₨521 (cash on delivery)');

  // The customer's own link shows the new bill.
  await page.goto(outsideLink);
  await expect(page.locator('main')).toContainText('₨420.70');
  await expect(page.locator('main')).toContainText('₨521');
  await expect(page.locator('main')).not.toContainText('To be confirmed by the shop');

  // Bad amounts, and closed orders, are refused.
  const set = (id: string, deliveryCharges: unknown) =>
    admin(request).then((headers) => request.post(`/api/admin/orders/${id}/delivery-charge`, { headers, data: { deliveryCharges } }));
  expect((await set(outsideOrder, '12.345')).status()).toBe(422);
  expect((await set(outsideOrder, -5)).status()).toBe(422);
  expect((await request.post(`/api/admin/orders/${outsideOrder}/delivery-charge`, { data: { deliveryCharges: 10 } })).status()).toBe(401);
  await request.put(`/api/orders/${outsideOrder}`, { headers: await admin(request), data: { status: 'delivered' } });
  expect((await set(outsideOrder, 10)).status()).toBe(422);
});

test('a phone order outside the area waits for its charge like a customer’s', async ({ request }) => {
  const headers = await admin(request);
  const { options } = await ordering(request);
  const placed = await request.post('/api/orders', {
    headers,
    data: {
      adminCreated: true,
      items: [{ id: 3, product_id: 3, quantity: 1 }],
      shippingAddress: { name: 'Phone Far', email: 'phone.far@example.com', phone: '03451112233', address: 'Gulberg, Lahore' },
      paymentMethod: 'cod',
      deliverySlot: options[0].id,
      deliveryLocation: LAHORE,
    },
  });
  expect(placed.status(), await placed.text()).toBe(201);
  const details = await (await request.get(`/api/admin/orders/${(await placed.json()).orderId}`, { headers })).json();
  expect(details).toMatchObject({ status: 'approved', deliveryCharges: 0, deliveryChargePending: true, deliveryLocation: { distanceSource: 'straight' } });
});

async function customerHeaders(request: APIRequestContext, account: { email: string; password: string }) {
  const login = await request.post('/api/auth/user-login', { data: { emailOrPhone: account.email, password: account.password } });
  return { Authorization: `Bearer ${((await login.json()) as { token: string }).token}` };
}

test('a customer saves the address at checkout and picks it next time', async ({ page }) => {
  await addGeometryBox(page);
  await loginCustomer(page, ACCOUNTS.ali.email, ACCOUNTS.ali.password, '/checkout');
  await page.getByLabel('Address *').fill('House 1, Street 2, Farid Town, Sahiwal');
  await searchPlace(page, 'farid', /Farid Town/);
  await page.getByRole('checkbox', { name: 'Save this address to my account' }).check();
  await page.getByLabel('Name it').fill('Home');
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page).toHaveURL(/\/order-confirmation\/\d+$/);

  await addGeometryBox(page);
  await page.goto('/checkout');
  const saved = page.getByRole('list', { name: 'Saved addresses' });
  await expect(saved).toContainText('Home');
  await page.getByLabel('Address *').fill('');
  await saved.getByRole('button', { name: /^Home/ }).click();
  await expect(page.getByLabel('Address *')).toHaveValue('House 1, Street 2, Farid Town, Sahiwal');
  await expect(page.getByText(/8\.2 km by road from our shop · Delivery ₨255/)).toBeVisible();
  // A saved address isn't offered for saving again.
  await expect(page.getByRole('checkbox', { name: 'Save this address to my account' })).toHaveCount(0);
});

test('saved addresses are each customer’s own', async ({ request }) => {
  const ali = await customerHeaders(request, ACCOUNTS.ali);
  const sara = await customerHeaders(request, ACCOUNTS.sara);
  const [home] = await (await request.get('/api/addresses', { headers: ali })).json();
  expect(home).toMatchObject({ label: 'Home', place: 'Farid Town, Sahiwal, Punjab, Pakistan', location: FARID_TOWN });

  expect(await (await request.get('/api/addresses', { headers: sara })).json()).toEqual([]);
  expect((await request.delete(`/api/addresses/${home.id}`, { headers: sara })).status()).toBe(404);
  expect((await request.get('/api/addresses')).status()).toBe(401);
  expect((await request.get('/api/addresses', { headers: await admin(request) })).status()).toBe(401);

  const refused = await request.post('/api/addresses', { headers: sara, data: { label: '', address: '' } });
  expect(refused.status()).toBe(422);
  expect((await refused.json()).errors).toEqual(['Give the address a name, like Home or Office.', 'Enter the address.']);
  for (let index = 0; index < 5; index += 1) {
    const created = await request.post('/api/addresses', { headers: sara, data: { label: `Place ${index + 1}`, address: `House ${index + 1}, Sahiwal` } });
    expect(created.status(), await created.text()).toBe(201);
  }
  const sixth = await request.post('/api/addresses', { headers: sara, data: { label: 'Sixth', address: 'House 6, Sahiwal' } });
  expect((await sixth.json()).errors).toEqual(['You can save at most 5 addresses. Remove one first.']);

  expect((await request.delete(`/api/addresses/${home.id}`, { headers: ali })).status()).toBe(204);
  expect(await (await request.get('/api/addresses', { headers: ali })).json()).toEqual([]);
});

test('without urgent delivery the checkout offers normal delivery only', async ({ page, request }) => {
  await putSettings(request, { urgentEnabled: false });
  await addGeometryBox(page);
  await page.goto('/checkout');
  await expect(page.getByRole('radio', { name: /Urgent delivery/ })).toHaveCount(0);
  await expect(page.getByRole('radio', { name: /Normal delivery/ })).toBeChecked();
  await expect(page.locator('main')).toContainText('Delivery will be available within 7 days');
});

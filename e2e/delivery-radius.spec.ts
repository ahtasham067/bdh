import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ACCOUNTS, adminToken, chooseUrgent, fitsWidth, loginAdmin, loginCustomer, ordering, putSettings, resetData, stubMapTiles } from './support';

// Delivery across Pakistan: the admin draws the city on the map (a centre and a radius) with a charge
// within it and another outside; customers pick normal delivery (within 7 days, no time) or, when
// offered, urgent delivery in the city at a time they choose. The checkout's place search (Google
// Places, mocked by the test stack) sets the pin. Logged-in customers save addresses for next time.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);
test.afterAll(resetData);
test.beforeEach(({ page }) => stubMapTiles(page));

const SUMMARY = (page: Page) => page.locator('aside');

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

test('the admin sets city zones and urgent delivery in Settings', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/settings');
  await page.getByLabel(/^Within the city and outside the city/).click();
  await expect(page.getByRole('application', { name: 'Map: the city for delivery charges' })).toBeVisible();
  await page.getByLabel('City radius (km)').fill('8');
  await page.getByLabel('Within the city (₨)').fill('150');
  await page.getByLabel('Outside the city (₨)').fill('400');
  await page.getByRole('checkbox', { name: /Offer urgent delivery/ }).check();
  await page.getByLabel('Urgent delivery charge (₨)').fill('300');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText(/^Saved\. Delivery is ₨150 within the city \(8 km\) and ₨400 outside it\..*Urgent delivery: ₨300\./)).toBeVisible();
  expect(await fitsWidth(page)).toBe(true);

  const settings = await (await page.request.get('/api/settings')).json();
  expect(settings).toMatchObject({ deliveryPricing: 'zones', zoneRadiusKm: 8, withinCityCharge: 150, outsideCityCharge: 400, urgentEnabled: true, urgentCharge: 300, placesEnabled: true });
});

let urgentOrder = '';

test('a guest in the city searches their area, picks urgent delivery and a time', async ({ page }) => {
  await addGeometryBox(page);
  await page.goto('/cart');
  await expect(SUMMARY(page)).toContainText('₨150 within the city, ₨400 elsewhere in Pakistan');
  await expect(SUMMARY(page)).toContainText('Delivery will be available within 7 days');
  await expect(SUMMARY(page)).toContainText('Urgent delivery in the city: ₨300');

  await page.goto('/checkout');
  await guestDetails(page, 'Zone Guest', '0300 4445566', 'House 7, Street 2, Farid Town');
  await searchPlace(page, 'farid', /Farid Town/);
  await expect(page.getByText('Within the city · Normal delivery ₨150')).toBeVisible();
  await expect(SUMMARY(page)).toContainText('Normal delivery, within the city');
  // Normal delivery needs no time.
  await expect(page.getByRole('button', { name: 'Place order' })).toBeEnabled();

  await chooseUrgent(page);
  await expect(page.getByText('Within the city · Urgent delivery ₨300')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Place order' })).toBeDisabled();
  await page.locator('main button[aria-pressed]').filter({ hasText: /Delivery/ }).first().click();
  expect(await fitsWidth(page)).toBe(true);
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page).toHaveURL(/\/order-confirmation\/\d+#t=/);
  urgentOrder = new URL(page.url()).pathname.split('/').pop()!;
  await expect(page.locator('main')).toContainText('₨300');
});

test('the admin sees the option, the zone and the place, and the rider message has them', async ({ page, request }) => {
  const details = await (await request.get(`/api/admin/orders/${urgentOrder}`, { headers: { Authorization: `Bearer ${await adminToken(request)}` } })).json();
  expect(details).toMatchObject({
    deliveryCharges: 300,
    deliveryOption: 'urgent',
    deliveryZone: 'within',
    deliveryPlace: 'Farid Town, Sahiwal, Punjab, Pakistan',
    deliveryLocation: { latitude: 30.67661, longitude: 73.052442, distanceKm: null },
  });
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto(`/admin/orders/${urgentOrder}`);
  const main = page.locator('main');
  await expect(main).toContainText('Urgent delivery, within the city');
  await expect(main).toContainText('Farid Town, Sahiwal, Punjab, Pakistan');
});

test('outside the city: the outside charge, normal delivery only, and the server refuses urgent', async ({ page, request }) => {
  await addGeometryBox(page);
  await page.goto('/checkout');
  await guestDetails(page, 'Lahore Guest', '0300 4445577', 'House 9, Main Boulevard, Gulberg');
  await searchPlace(page, 'gulberg', /Gulberg/);
  await expect(page.getByText('Outside the city · Normal delivery ₨400')).toBeVisible();
  await expect(page.getByRole('radio', { name: /Urgent delivery/ })).toBeDisabled();
  await expect(page.getByText('Only within the city: your location is outside it.')).toBeVisible();
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page).toHaveURL(/\/order-confirmation\/\d+#t=/);
  const main = page.locator('main');
  await expect(main).toContainText('₨400');
  await expect(main).toContainText('Normal delivery (within 7 days)');

  // Straight to the API: urgent delivery outside the city, or with no time, is refused.
  const { options } = await ordering(request);
  const order = (extra: Record<string, unknown>) => ({
    guest: true,
    items: [{ id: 3, product_id: 3, quantity: 1 }],
    shippingAddress: { name: 'Api Guest', phone: '03004445588', address: 'House 1, Gulberg, Lahore' },
    paymentMethod: 'cod',
    ...extra,
  });
  const outside = await request.post('/api/orders', { data: order({ deliveryOption: 'urgent', deliverySlot: options[0].id, deliveryLocation: { lat: 31.5204, lng: 74.3587 } }) });
  expect(outside.status()).toBe(422);
  expect((await outside.json()).errors).toEqual(['Urgent delivery is only available within the city. Please choose normal delivery.']);
  const noTime = await request.post('/api/orders', { data: order({ deliveryOption: 'urgent', deliveryLocation: { lat: 30.67661, lng: 73.052442 } }) });
  expect(noTime.status()).toBe(422);
  const unknown = await request.post('/api/orders', { data: order({ deliveryOption: 'express', deliveryLocation: { lat: 30.67661, lng: 73.052442 } }) });
  expect((await unknown.json()).errors).toEqual(['Choose normal or urgent delivery.']);
  // A normal-delivery order needs a pin with city zones.
  const noPin = await request.post('/api/orders', { data: order({ deliveryOption: 'normal' }) });
  expect(noPin.status()).toBe(422);
});

test('a phone order takes the zone charge from its pin', async ({ request }) => {
  const admin = { Authorization: `Bearer ${await adminToken(request)}` };
  const { options } = await ordering(request);
  const placed = await request.post('/api/orders', {
    headers: admin,
    data: {
      adminCreated: true,
      items: [{ id: 3, product_id: 3, quantity: 1 }],
      shippingAddress: { name: 'Phone Zone', email: 'phone.zone@example.com', phone: '03451112233', address: 'Shop 4, Urdu Bazaar, Sahiwal' },
      paymentMethod: 'cod',
      deliverySlot: options[0].id,
      deliveryLocation: { lat: 30.67661, lng: 73.052442 },
    },
  });
  expect(placed.status(), await placed.text()).toBe(201);
  const details = await (await request.get(`/api/admin/orders/${(await placed.json()).orderId}`, { headers: admin })).json();
  expect(details).toMatchObject({ status: 'approved', deliveryCharges: 150, deliveryZone: 'within', deliveryOption: null });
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
  await expect(page.getByText('Within the city · Normal delivery ₨150')).toBeVisible();
  // A saved address isn't offered for saving again.
  await expect(page.getByRole('checkbox', { name: 'Save this address to my account' })).toHaveCount(0);
});

test('saved addresses are each customer’s own', async ({ request }) => {
  const ali = await customerHeaders(request, ACCOUNTS.ali);
  const sara = await customerHeaders(request, ACCOUNTS.sara);
  const [home] = await (await request.get('/api/addresses', { headers: ali })).json();
  expect(home).toMatchObject({ label: 'Home', place: 'Farid Town, Sahiwal, Punjab, Pakistan', location: { lat: 30.67661, lng: 73.052442 } });

  expect(await (await request.get('/api/addresses', { headers: sara })).json()).toEqual([]);
  expect((await request.delete(`/api/addresses/${home.id}`, { headers: sara })).status()).toBe(404);
  expect((await request.get('/api/addresses')).status()).toBe(401);
  const admin = { Authorization: `Bearer ${await adminToken(request)}` };
  expect((await request.get('/api/addresses', { headers: admin })).status()).toBe(401);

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

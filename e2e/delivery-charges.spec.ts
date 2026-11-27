import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  ACCOUNTS,
  addressWithoutCity,
  adminToken,
  chooseCity,
  CONTRACT_RATES,
  fitsWidth,
  loginAdmin,
  loginCustomer,
  putDeliveryCharges,
  resetData,
} from './support';

// Delivery charges from the courier's rate card (Leopards COD tariff, Appendix B; Store → Delivery charges),
// by the order's weight and the customer's city, the cheapest service charged; or pickup from Outlet 1,
// free. Only the server prices; customers never see which service carries their parcel. The seed data's
// products have no weight, so the default weight (500 g a piece) applies until one is set.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);
test.afterAll(resetData);

const GEOMETRY_BOX = 3; // ₨100 (150 before its discount), stock tracked.
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function addGeometryBox(page: Page): Promise<void> {
  await page.goto('/products/geometry-box');
  await page.locator('main').getByRole('button', { name: 'Add to Cart' }).first().click();
}

async function guestDetails(page: Page): Promise<void> {
  await page.goto('/checkout');
  await page.getByLabel('Full name *').fill('Courier Guest');
  await page.getByLabel('Phone number *').fill('0300 7778888');
}

const summary = (page: Page) => page.locator('aside');
const placeOrder = (page: Page) => page.getByRole('button', { name: 'Place order' });

/** A product's weight per piece, as the product form saves it (whole grams). */
async function setWeight(request: APIRequestContext, productId: number, grams: number | ''): Promise<void> {
  const response = await request.put(`/api/products/${productId}`, {
    headers: bearer(await adminToken(request)),
    multipart: { 'product[weight_grams]': String(grams) },
  });
  expect(response.ok(), await response.text()).toBe(true);
}

function guestOrder(request: APIRequestContext, data: Record<string, unknown>) {
  return request.post('/api/orders', {
    data: {
      guest: true,
      items: [{ id: GEOMETRY_BOX, quantity: 1 }],
      shippingAddress: { name: 'Api Guest', phone: '0311 4445555', address: 'House 1, Street 2, Model Town', city: 'Sahiwal' },
      paymentMethod: 'cod',
      deliveryType: 'delivery',
      ...data,
    },
  });
}

test('the admin edits a rate and a product weight, and the checkout charge follows', async ({ page, browser }) => {
  await addGeometryBox(page);
  await guestDetails(page);
  // No city yet: no charge, the total says "+ delivery".
  await expect(summary(page)).toContainText('Choose your city');
  await expect(summary(page)).toContainText('+ delivery');
  // Sahiwal, the default 500 g: Express up to 500 g within the city, 100 + 15% fuel + 16% GST.
  await chooseCity(page, 'Sahiwal');
  await expect(summary(page)).toContainText('₨133.40');
  // Lahore: the other cities' price, 160.
  await chooseCity(page, 'Lahore');
  await expect(summary(page)).toContainText('₨213.44');
  await chooseCity(page, 'Sahiwal');

  // The admin gives the product its weight (1 kg) in the product form.
  const admin = await (await browser.newContext()).newPage();
  await loginAdmin(admin, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await admin.goto(`/admin/products/${GEOMETRY_BOX}`);
  await admin.locator('#product-weight').fill('1');
  await admin.locator('#product-weight-unit').selectOption('kg');
  await admin.getByRole('button', { name: 'Save changes' }).click();
  await expect(admin).toHaveURL('/admin/products');
  await page.reload();
  await chooseCity(page, 'Sahiwal');
  // Up to 1 kg: 120 → ₨160.08.
  await expect(summary(page)).toContainText('₨160.08');

  // The admin changes that slab's price within the city to 130.
  await admin.goto('/admin/delivery-charges');
  await expect(admin.locator('#express-slab-2-local')).toHaveValue('120');
  await admin.locator('#express-slab-2-local').fill('130');
  await admin.getByRole('button', { name: 'Save delivery charges' }).click();
  await expect(admin.getByText(/^Saved\./)).toBeVisible();
  await page.reload();
  await chooseCity(page, 'Sahiwal');
  // 130 + 19.50 fuel + 23.92 GST.
  await expect(summary(page)).toContainText('₨173.42');
  await admin.context().close();
  await putDeliveryCharges(page.request);
});

test('the example on the admin page names the service an order would take', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/delivery-charges');
  await page.locator('#example-weight').fill('3');
  await page.locator('#example-weight-unit').selectOption('kg');
  await chooseCity(page, 'Sahiwal', '#example-city');
  await page.getByRole('button', { name: 'Work it out' }).click();
  const example = page.getByTestId('delivery-example');
  await expect(example).toContainText('3 kg to Sahiwal (within Sahiwal): Express / Overnight, ₨320.16');
  await expect(example).toContainText('₨533.60');
  await expect(example).toContainText('₨667');
  expect(await fitsWidth(page)).toBe(true);
});

test('city and address are required, on the page and by the server', async ({ page, request }) => {
  await addGeometryBox(page);
  await guestDetails(page);
  // The browser itself asks for the address (a required field); with one, the page asks for the city.
  await page.getByLabel('Address *').fill('House 1, Street 2, Model Town');
  await placeOrder(page).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('Please choose your city from the list.');
  await expect(page.locator('#city')).toHaveAttribute('aria-invalid', 'true');
  await expect(page).toHaveURL(/\/checkout$/);
  await chooseCity(page, 'Sahiwal');
  await expect(page.locator('#city')).not.toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Address *').fill('Short');
  await placeOrder(page).click();
  await expect(page.locator('main')).toContainText('Please enter your full address');
  await expect(page).toHaveURL(/\/checkout$/);

  for (const shippingAddress of [
    { name: 'Api Guest', phone: '0311 4445555', address: 'House 1, Street 2, Model Town' },
    { name: 'Api Guest', phone: '0311 4445555', address: 'House 1, Street 2, Model Town', city: 'Atlantis' },
    { name: 'Api Guest', phone: '0311 4445555', city: 'Sahiwal' },
  ]) {
    const refused = await guestOrder(request, { shippingAddress });
    expect(refused.status(), JSON.stringify(shippingAddress)).toBe(422);
  }
  const noCity = await guestOrder(request, { shippingAddress: { name: 'Api Guest', phone: '0311 4445555', address: 'House 1, Street 2, Model Town' } });
  expect((await noCity.json()).errors).toEqual(['Please choose your city from the list.']);
  // Urgent delivery is gone; an older page's normal delivery is a delivery.
  expect((await (await guestOrder(request, { deliveryType: undefined, deliveryOption: 'urgent' })).json()).errors).toEqual([
    "Urgent delivery isn't offered any more. Please choose delivery or pickup from the shop.",
  ]);
});

let threeKilos = { orderId: '', guestToken: '' };

test('a 3 kg order within Sahiwal goes by the cheapest service, Express; only the admin sees which', async ({ page, request }) => {
  await setWeight(request, GEOMETRY_BOX, 1000);
  const items = [{ id: GEOMETRY_BOX, quantity: 3 }];
  const quote = await (await request.post('/api/cart/quote', { data: { items, deliveryType: 'delivery', city: 'Sahiwal' } })).json();
  // Express 120 + 2 × 60 = 240, fuel 36, GST 44.16; Economy would be 533.60, Overland 667.
  expect(quote).toMatchObject({
    subtotal: 300,
    deliveryCharges: 320.16,
    roundingAdjustment: -0.16,
    total: 620,
    delivery: { status: 'priced', city: 'Sahiwal' },
  });
  expect(JSON.stringify(quote)).not.toMatch(/express|economy|overland|weight|working days/i);

  // A changed charge sent by an older page is refused with the new amount.
  const stale = await guestOrder(request, { items, deliveryCharges: 89 });
  expect((await stale.json()).errors).toEqual(['The delivery charge to Sahiwal is now ₨320.16. Please check your order and place it again.']);

  const placed = await guestOrder(request, { items, deliveryCharges: 320.16 });
  expect(placed.status(), await placed.text()).toBe(201);
  threeKilos = await placed.json();
  const own = await (await request.post(`/api/orders/${threeKilos.orderId}/guest`, { data: { token: threeKilos.guestToken } })).json();
  expect(own).toMatchObject({
    deliveryCharges: '320.16',
    total: 620,
    roundingAdjustment: -0.16,
    deliveryType: 'delivery',
    shippingAddress: { city: 'Sahiwal' },
  });
  expect(JSON.stringify(own)).not.toMatch(/express|overland|economy/i);

  const details = await (await request.get(`/api/admin/orders/${threeKilos.orderId}`, { headers: bearer(await adminToken(request)) })).json();
  expect(details).toMatchObject({
    deliveryType: 'delivery',
    deliveryService: 'express',
    deliveryWeightGrams: 3000,
    deliveryChargeCalculated: 320.16,
    deliveryChargeSource: 'calculated',
    deliveryQuote: { city: 'Sahiwal', zone: 'local', chosen: 'express', weightGrams: 3000, rateCard: CONTRACT_RATES },
  });

  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto(`/admin/orders/${threeKilos.orderId}`);
  await expect(page.getByTestId('delivery-service')).toHaveText('Express / Overnight');
  await expect(page.locator('main')).toContainText('₨240 + fuel ₨36 + GST ₨44.16 = ₨320.16');
  await expect(page.locator('main')).toContainText('Economy / Detain ₨533.60 · Overland / Logistic ₨667');
});

test('staff set the charge themselves (0 too), go back to the calculated one, and switch delivery and pickup', async ({ page, request }) => {
  const headers = bearer(await adminToken(request));
  const charge = (data: Record<string, unknown>) => request.post(`/api/admin/orders/${threeKilos.orderId}/delivery-charge`, { headers, data });
  const free = await charge({ deliveryCharges: '0' });
  expect(await free.json()).toMatchObject({ deliveryCharges: 0, total: 300, deliveryChargeSource: 'manual' });
  const details = await (await request.get(`/api/admin/orders/${threeKilos.orderId}`, { headers })).json();
  expect(details).toMatchObject({
    deliveryCharges: 0,
    deliveryChargeSource: 'manual',
    deliveryChargeCalculated: 320.16,
    deliveryChargeSetBy: { name: expect.any(String) },
  });
  expect(await (await charge({ useCalculated: true })).json()).toMatchObject({ deliveryCharges: 320.16, total: 620, deliveryChargeSource: 'calculated' });

  const change = (data: Record<string, unknown>) => request.put(`/api/admin/orders/${threeKilos.orderId}/delivery`, { headers, data });
  expect(await (await change({ deliveryType: 'pickup' })).json()).toMatchObject({ deliveryType: 'pickup', deliveryCharges: 0, total: 300 });
  // To Lahore: Express 180 + 2 × 100 = 380 → ₨506.92.
  const lahore = await change({ deliveryType: 'delivery', city: 'Lahore', address: 'Flat 5, Gulberg' });
  expect(await lahore.json()).toMatchObject({ deliveryType: 'delivery', deliveryCharges: 506.92, total: 807, roundingAdjustment: 0.08 });
  expect((await change({ deliveryType: 'delivery', city: 'Atlantis' })).status()).toBe(422);

  // The customer's own page shows the final charge.
  const own = await (await request.post(`/api/orders/${threeKilos.orderId}/guest`, { data: { token: threeKilos.guestToken } })).json();
  expect(own).toMatchObject({ deliveryCharges: '506.92', total: 807, shippingAddress: { address: 'Flat 5, Gulberg', city: 'Lahore' } });

  // On the order page: set it by hand, and go back.
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto(`/admin/orders/${threeKilos.orderId}`);
  await page.getByRole('button', { name: 'Set the charge myself' }).click();
  await page.locator('#set-delivery-charge').fill('250');
  await page.getByRole('button', { name: 'Set delivery charge' }).click();
  await expect(page.getByTestId('delivery-charge-source')).toContainText('Set by');
  await expect(page.getByTestId('delivery-charge-source')).toContainText('Calculated: ₨506.92');
  await page.getByRole('button', { name: /Use the calculated charge/ }).click();
  await expect(page.getByTestId('delivery-charge-source')).toContainText("Calculated from the courier's rates: ₨506.92");

  // Staff who may only see orders change nothing; customers and strangers neither.
  const login = await request.post('/api/admin/login', { data: { username: ACCOUNTS.stockManager.username, password: ACCOUNTS.stockManager.password } });
  const stock = bearer(((await login.json()) as { token: string }).token);
  expect((await request.post(`/api/admin/orders/${threeKilos.orderId}/delivery-charge`, { headers: stock, data: { deliveryCharges: '1' } })).status()).toBe(
    403,
  );
  expect((await request.put(`/api/admin/orders/${threeKilos.orderId}/delivery`, { headers: stock, data: { deliveryType: 'pickup' } })).status()).toBe(403);
  expect((await request.put(`/api/admin/orders/${threeKilos.orderId}/delivery`, { data: { deliveryType: 'pickup' } })).status()).toBe(401);
});

test('pickup from the shop: no city or address, no charge, Outlet 1 shown', async ({ page }) => {
  await addGeometryBox(page);
  await guestDetails(page);
  await page.getByRole('radio', { name: /Pickup from shop/ }).check();
  await expect(page.getByTestId('pickup-details')).toContainText('Urdu Bazar');
  await expect(page.locator('#city')).toHaveCount(0);
  await expect(summary(page)).toContainText('Pickup from shop');
  await expect(summary(page)).not.toContainText('+ delivery');
  await expect(page.getByText('Cash at pickup')).toBeVisible();
  await placeOrder(page).click();
  await expect(page).toHaveURL(/\/order-confirmation\/\d+#t=/);
  await expect(page.locator('main')).toContainText('Pickup from shop');
  await expect(page.locator('main')).toContainText('Free (pickup)');
  await expect(page.getByTestId('pickup-details')).toContainText('Bharawan Di Hatti, Urdu Bazar, Sahiwal');
});

test('a saved address without a city asks for one, and keeps it after the order', async ({ page }) => {
  await addressWithoutCity(1);
  await addGeometryBox(page);
  await loginCustomer(page, ACCOUNTS.ali.email, ACCOUNTS.ali.password, '/checkout');
  const saved = page.getByRole('list', { name: 'Saved addresses' });
  await expect(saved).toContainText('No city saved: choose it below');
  await saved.getByRole('button', { name: /^Old home/ }).click();
  await expect(page.getByLabel('Address *')).toHaveValue('House 2, Street 5, Farid Town');
  await expect(page.locator('main')).toContainText('This saved address has no city yet');
  await chooseCity(page, 'Okara');
  await placeOrder(page).click();
  await expect(page).toHaveURL(/\/order-confirmation\/\d+$/);
  const addresses = await (await page.request.get('/api/addresses', { headers: bearer(await customerToken(page)) })).json();
  expect(addresses).toEqual([expect.objectContaining({ label: 'Old home', city: 'Okara' })]);
});

async function customerToken(page: Page): Promise<string> {
  const response = await page.request.post('/api/auth/user-login', { data: { emailOrPhone: ACCOUNTS.ali.email, password: ACCOUNTS.ali.password } });
  return ((await response.json()) as { token: string }).token;
}

test('the product list warns about products without a weight', async ({ page, request }) => {
  await setWeight(request, GEOMETRY_BOX, 400);
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products');
  await expect(page.locator('main')).toContainText(/\d+ products have no weight/);
  await page.getByRole('button', { name: 'Show them' }).click();
  await expect(page.locator('main').getByText('No weight').first()).toBeVisible();
  // Geometry Box has its weight: not listed.
  await expect(page.locator('main').getByRole('link', { name: 'Geometry Box', exact: true })).toHaveCount(0);
  await setWeight(request, GEOMETRY_BOX, '');
  await page.reload();
  await page.getByRole('button', { name: 'Show them' }).click();
  await expect(page.locator('main').getByRole('link', { name: 'Geometry Box', exact: true }).first()).toBeVisible();
});

test('only admins with the Delivery right change the rates, and every value is checked', async ({ request }) => {
  const admin = bearer(await adminToken(request));
  const current = await (await request.get('/api/admin/delivery-charges', { headers: admin })).json();
  expect(current).toMatchObject({ rateCard: CONTRACT_RATES, originCity: 'Sahiwal', defaultWeightGrams: 500 });
  expect((await request.get('/api/admin/delivery-charges')).status()).toBe(401);
  const login = await request.post('/api/admin/login', { data: { username: ACCOUNTS.stockManager.username, password: ACCOUNTS.stockManager.password } });
  const stock = bearer(((await login.json()) as { token: string }).token);
  expect((await request.put('/api/admin/delivery-charges', { headers: stock, data: current })).status()).toBe(403);

  const bad = structuredClone(CONTRACT_RATES);
  bad.express.slabs[0].local = -5;
  bad.express.slabs[2].upToGrams = 400;
  const refused = await request.put('/api/admin/delivery-charges', { headers: admin, data: { ...current, rateCard: bad, originCity: 'Atlantis' } });
  expect(refused.status()).toBe(422);
  expect((await refused.json()).problems.map((problem: { path: string }) => problem.path)).toEqual([
    'express.slabs.0.local',
    'express.slabs.2.upToGrams',
    'originCity',
  ]);
  // The customers' settings never carry the rates.
  expect(JSON.stringify(await (await request.get('/api/settings')).json())).not.toMatch(/rateCard|express|upToGrams/);
});

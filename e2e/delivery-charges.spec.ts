import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  ACCOUNTS,
  adminToken,
  FAR,
  fitsWidth,
  loginAdmin,
  NEAR,
  NO_ROAD,
  priceByDistance,
  putSettings,
  resetData,
  ROAD_FAR,
  ROUTE_FAILS,
  SHOP,
  blockGoogleMaps,
  stubGoogleMaps,
} from './support';

// Delivery charges, in the mode the admin chooses: a fixed charge, or by distance inside a radius around
// the shop (base + rate per km, never below the minimum) to the customer's pin on the map (Google Maps).
// Only the server prices; outside the radius the shop confirms the charge, and a road distance that
// fails is priced by the straight line. The map is a stand-in for Google's (e2e/fake-google-maps.js),
// road distances come from the mock Google Routes (straight line × 1.3); the browser's GPS answers NEAR.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);
test.use({ geolocation: { latitude: NEAR.lat, longitude: NEAR.lng, accuracy: 20 }, permissions: ['geolocation'] });
test.beforeEach(({ page }) => stubGoogleMaps(page));

async function checkoutAsGuest(page: Page): Promise<void> {
  await page.goto('/products/geometry-box');
  await page.locator('main').getByRole('button', { name: 'Add to Cart' }).first().click();
  await page.goto('/checkout');
  await page.getByLabel('Full name *').fill('Delivery Guest');
  await page.getByLabel('Phone number *').fill('0300 7778888');
  await page.getByLabel('Address *').fill('House 12, Street 3, Jahaz Ground');
}

const deliveryCard = (page: Page) => page.locator('form').filter({ hasText: 'Delivery location' });
const placeOrder = (page: Page) => page.getByRole('button', { name: 'Place order' });
const map = (page: Page, name: string) => page.getByRole('application', { name });
const SAVED = (page: Page) => page.locator('main').getByRole('status').filter({ hasText: 'Saved' });

function guestOrder(request: APIRequestContext, overrides: Record<string, unknown> = {}) {
  return request.post('/api/orders', {
    data: {
      guest: true,
      items: [{ id: 3, quantity: 1 }],
      shippingAddress: { name: 'Api Guest', phone: '0311 4445555', address: 'House 1, Street 2, Model Town' },
      paymentMethod: 'cod',
      deliverySlot: 'tomorrow-3:00-PM',
      ...overrides,
    },
  });
}

/** A guest order as its own link shows it (the charge the server stored). */
async function placedCharge(request: APIRequestContext, placed: Awaited<ReturnType<typeof guestOrder>>): Promise<string> {
  expect(placed.status(), await placed.text()).toBe(201);
  const { orderId, guestToken } = await placed.json();
  return (await (await request.post(`/api/orders/${orderId}/guest`, { data: { token: guestToken } })).json()).deliveryCharges;
}

test.describe('fixed delivery charges', () => {
  test('the admin sets the fixed charge: only its field shows, bad amounts are refused, it persists', async ({ page, request }) => {
    await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
    await page.goto('/admin/settings');
    await expect(page.getByLabel(/^Fixed delivery charges/)).toBeChecked();
    const fixed = page.getByLabel('Fixed delivery charge (₨)');
    await expect(fixed).toHaveValue('89');
    await expect(page.getByLabel('Rate per km (₨)')).toHaveCount(0);
    await expect(map(page, "Map: the shop's location")).toHaveCount(0);

    for (const bad of ['-5', '12.5', 'abc', '']) {
      await fixed.fill(bad);
      await page.getByRole('button', { name: 'Save settings' }).click();
      await expect(page.locator('main').getByRole('alert')).toHaveText('Enter the fixed delivery charge as a whole number of rupees, 0 or more.');
    }
    await fixed.fill('120');
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(SAVED(page)).toHaveText('Saved. Delivery is a fixed ₨120. Delivery is free on orders of ₨4,000 or more.');
    await page.reload();
    await expect(page.getByLabel('Fixed delivery charge (₨)')).toHaveValue('120');

    // The server checks it too.
    const refused = await request.put('/api/settings', {
      headers: { Authorization: `Bearer ${await adminToken(request)}` },
      data: { fixedDeliveryCharge: -1 },
    });
    expect(refused.status()).toBe(422);
    expect((await refused.json()).errors).toEqual(['Enter the fixed delivery charge as a whole number of rupees, 0 or more.']);
  });

  test('checkout shows the fixed charge without a map; the server charges it whatever the browser sends', async ({ page, request }) => {
    await checkoutAsGuest(page);
    await expect(page.getByText('Delivery location')).toHaveCount(0);
    await expect(page.locator('aside')).toContainText('₨120');
    await expect(page.locator('aside')).toContainText('₨220');
    await placeOrder(page).click();
    await expect(page).toHaveURL(/\/order-confirmation\/\d+#t=/);
    await expect(page.locator('main')).toContainText('₨120');

    // A pin and a charge from the browser change nothing.
    expect(await placedCharge(request, await guestOrder(request, { deliveryLocation: FAR, deliveryCharges: 0 }))).toBe('120.0');

    // A new amount applies to new orders; placed orders keep theirs.
    const before = await guestOrder(request);
    const { orderId, guestToken } = await before.json();
    await putSettings(request, { fixedDeliveryCharge: 150 });
    expect(await placedCharge(request, await guestOrder(request))).toBe('150.0');
    expect((await (await request.post(`/api/orders/${orderId}/guest`, { data: { token: guestToken } })).json()).deliveryCharges).toBe('120.0');
  });
});

test.describe('distance-based delivery charges', () => {
  test('the admin switches to distance: its settings show, the fixed field hides, the shop is set on the map', async ({ page, request }) => {
    await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
    await page.goto('/admin/settings');
    await page.getByLabel(/^Distance-based delivery charges/).click();
    await expect(page.getByLabel('Fixed delivery charge (₨)')).toHaveCount(0);
    await expect(page.getByLabel('Rate per km (₨)')).toHaveValue('25');
    await expect(page.getByLabel('Minimum charge (₨)')).toHaveValue('70');
    await expect(page.getByLabel('Delivery radius (km)')).toHaveValue('9');
    await expect(page.getByLabel('Base charge (₨)')).toHaveValue('');
    await expect(page.getByText('For example, 3.2 km by road → ₨80.')).toBeVisible();

    // The map: it renders, zooms, and a tap moves the shop's pin.
    const shopMap = map(page, "Map: the shop's location");
    await expect(shopMap).toHaveAttribute('data-map-ready', 'true');
    // It opens on the delivery area (the circle), then zooms in and out a step at a time.
    const zoom = Number(await shopMap.getAttribute('data-zoom'));
    await shopMap.getByRole('button', { name: 'Zoom in' }).click();
    await expect(shopMap).toHaveAttribute('data-zoom', String(zoom + 1));
    await shopMap.getByRole('button', { name: 'Zoom out' }).click();
    await expect(shopMap).toHaveAttribute('data-zoom', String(zoom));
    const box = (await shopMap.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2 + 60, box.y + box.height / 2);
    const coordinates = page.getByLabel('Coordinates (latitude, longitude) or a Google Maps link');
    await expect(coordinates).not.toHaveValue(`${SHOP.lat.toFixed(6)}, ${SHOP.lng.toFixed(6)}`);
    // Typed coordinates (or a Google Maps link) put it back exactly.
    await coordinates.fill(`https://www.google.com/maps/@${SHOP.lat},${SHOP.lng},17z`);
    await expect(shopMap.locator('[data-pin-label="Shop location"]')).toHaveAttribute('data-position', `${SHOP.lat.toFixed(6)},${SHOP.lng.toFixed(6)}`);

    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(SAVED(page)).toHaveText(
      'Saved. Delivery by distance: ₨25 per km (minimum ₨70) within 9 km of our shop; farther, the shop confirms the charge. Delivery is free on orders of ₨4,000 or more.',
    );
    // The delivery settings (the response also carries the store hours and later settings).
    expect(await (await request.get('/api/settings')).json()).toMatchObject({
      deliveryCharge: 150,
      freeDeliveryThreshold: 4000,
      deliveryPricing: 'distance',
      storeLocation: SHOP,
      deliveryBaseCharge: null,
      deliveryRatePerKm: 25,
      deliveryMinCharge: 70,
      deliveryMaxKm: 9,
      minimumOrderAmount: 0,
    });

    // Admins only; distance needs a shop location, and sane numbers.
    expect((await request.put('/api/settings', { data: { deliveryPricing: 'distance' } })).status()).toBe(401);
    const token = await adminToken(request);
    const refused = await request.put('/api/settings', { headers: { Authorization: `Bearer ${token}` }, data: { storeLocation: null, deliveryMaxKm: 0 } });
    expect((await refused.json()).errors).toEqual(['Enter the delivery radius in km, from 0.5 to 100.']);
    const noShop = await request.put('/api/settings', { headers: { Authorization: `Bearer ${token}` }, data: { storeLocation: null } });
    expect((await noShop.json()).errors).toEqual(["To charge by distance, set the shop's location, the delivery radius and the rate per km."]);
  });

  test('checkout prices the pin by road before ordering; the order and the rider message keep it', async ({ page, context }) => {
    await page.goto('/products/geometry-box');
    await page.locator('main').getByRole('button', { name: 'Add to Cart' }).first().click();
    await page.goto('/cart');
    await expect(page.locator('main')).toContainText(
      'Delivery: worked out at checkout from your location, ₨25 per km (minimum ₨70) within 9 km of our shop; farther, the shop confirms the charge',
    );

    // (Checkout adds one more: two in the cart.)
    await checkoutAsGuest(page);
    // No charge until there is a location.
    await expect(page.locator('aside')).toContainText('Set your location');
    await expect(placeOrder(page)).toBeDisabled();

    await deliveryCard(page).getByRole('button', { name: 'Use my current location' }).click();
    await expect(page.getByText('Location found (accurate to about 20 m).')).toBeVisible();
    await expect(page.getByText('3.9 km by road from our shop · Delivery ₨97.50')).toBeVisible();
    await expect(page.locator('aside')).toContainText('₨97.50 (3.9 km)');
    // ₨200 + ₨97.50: only the total is rounded, the rounding its own line.
    await expect(page.locator('aside')).toContainText('Rounding adjustment+₨0.50');
    await expect(page.locator('aside')).toContainText('₨298');
    await placeOrder(page).click();
    await expect(page).toHaveURL(/\/order-confirmation\/\d+#t=/);
    const orderId = new URL(page.url()).pathname.split('/').pop()!;
    await expect(page.locator('main')).toContainText('₨97.50');

    await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
    await page.goto(`/admin/orders/${orderId}`);
    const main = page.locator('main');
    await expect(main).toContainText('₨97.50 (3.9 km)');
    await expect(main).toContainText('3.9 km by road from the shop');
    const mapLink = `https://www.google.com/maps/search/?api=1&query=${NEAR.lat},${NEAR.lng}`;
    await expect(main.getByRole('link', { name: 'Open in Google Maps' })).toHaveAttribute('href', mapLink);
    await expect(main.getByRole('link', { name: 'Directions from the shop' })).toHaveAttribute('href', /travelmode=two-wheeler/);

    // The rider's WhatsApp message: who, where (the same map link), when, what, what to collect.
    const share = main.getByRole('link', { name: 'Share on WhatsApp' });
    const href = (await share.getAttribute('href'))!;
    expect(href.startsWith('https://wa.me/?text=')).toBe(true);
    const message = decodeURIComponent(href.slice('https://wa.me/?text='.length));
    expect(message).toContain(`*Delivery: order #${orderId}*`);
    expect(message).toContain('Customer: Delivery Guest');
    expect(message).toContain('Phone: 03007778888');
    expect(message).toContain('Address: House 12, Street 3, Jahaz Ground');
    expect(message).toContain(`Location: ${mapLink}`);
    expect(message).toContain('Distance: 3.9 km by road');
    expect(message).toContain('- 2 × Geometry Box');
    expect(message).toContain('Collect: ₨298 (cash on delivery)');

    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await main.getByRole('button', { name: 'Copy message' }).click();
    await expect(main.getByText('Copied. Paste it into the chat with the rider.')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(message);
  });

  test('the customer can tap, zoom, drag, expand and collapse the map, or paste a link; a reload keeps the pin', async ({ page }) => {
    await checkoutAsGuest(page);
    const customerMap = map(page, 'Map: your delivery location');
    await expect(customerMap).toHaveAttribute('data-map-ready', 'true');

    // Tapping the middle of the map (it opens on the shop) sets the pin: the minimum charge.
    await customerMap.click();
    await expect(page.getByText('Pin set on the map.')).toBeVisible();
    await expect(deliveryCard(page)).toContainText(/0 km by road from our shop · Delivery ₨70/);
    // It shows the delivery area (the circle); zooming goes a step at a time.
    const zoom = Number(await customerMap.getAttribute('data-zoom'));
    await customerMap.getByRole('button', { name: 'Zoom in' }).click();
    await expect(customerMap).toHaveAttribute('data-zoom', String(zoom + 1));

    // Full screen: bigger, every gesture to the map, and still interactive.
    const inlineHeight = (await customerMap.boundingBox())!.height;
    await page.getByRole('button', { name: 'Expand map' }).click();
    const dialog = page.getByRole('dialog', { name: 'Map: your delivery location' });
    await expect(dialog).toBeVisible();
    await expect(customerMap).toHaveAttribute('data-expanded', 'true');
    const big = (await customerMap.boundingBox())!;
    expect(big.height).toBeGreaterThan(inlineHeight + 100);
    // Inline, one finger scrolls the page; full screen, every gesture moves the map.
    await expect(customerMap).toHaveAttribute('data-gesture-handling', 'greedy');
    const pin = customerMap.locator('[data-pin-label="Delivery pin"]');
    const before = await pin.getAttribute('data-position');
    const at = (await pin.boundingBox())!;
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.mouse.down();
    await page.mouse.move(at.x + at.width / 2, at.y - 150, { steps: 5 });
    await page.mouse.up();
    await expect(pin).not.toHaveAttribute('data-position', before!);
    await expect(dialog).toContainText(/km by road from our shop · Delivery ₨\d+/);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(customerMap).not.toHaveAttribute('data-expanded', 'true');
    expect((await customerMap.boundingBox())!.height).toBeLessThan(inlineHeight + 1);
    await expect(customerMap).toHaveAttribute('data-gesture-handling', 'cooperative');
    // Back to normal size and still working.
    await customerMap.click({ position: { x: 40, y: 40 } });
    await expect(page.getByText('Pin set on the map.')).toBeVisible();

    // Typed or pasted: coordinates and Google Maps links; short links and words are explained.
    const typed = page.getByLabel('Or enter coordinates or paste a Google Maps link');
    await typed.fill('https://maps.app.goo.gl/AbC123');
    await page.getByRole('button', { name: 'Use this location' }).click();
    await expect(deliveryCard(page)).toContainText("Short links (maps.app.goo.gl) can't be read here.");
    await typed.fill('Jahaz Ground');
    await page.getByRole('button', { name: 'Use this location' }).click();
    await expect(deliveryCard(page)).toContainText('Enter the location as "latitude, longitude"');
    await typed.fill(`https://www.google.com/maps/@${NEAR.lat},${NEAR.lng},17z`);
    await page.getByRole('button', { name: 'Use this location' }).click();
    await expect(page.getByText('3.9 km by road from our shop · Delivery ₨97.50')).toBeVisible();

    // A reload keeps the cart and the pin (remembered on this device), priced again by the server.
    await page.reload();
    await expect(page.getByText('Using your last delivery location on this device.', { exact: false })).toBeVisible();
    await expect(page.getByText('3.9 km by road from our shop · Delivery ₨97.50')).toBeVisible();
  });

  test('blocked location permission and a rough GPS fix leave the customer to place the pin', async ({ page, context }) => {
    await page.addInitScript(() => {
      navigator.geolocation.getCurrentPosition = (_success, failure) =>
        failure?.({ code: 1, message: 'denied', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError);
    });
    await checkoutAsGuest(page);
    await deliveryCard(page).getByRole('button', { name: 'Use my current location' }).click();
    await expect(page.getByText('Location permission is off.', { exact: false })).toBeVisible();
    await expect(page.locator('aside')).toContainText('Set your location');

    const rough = await context.newPage();
    await stubGoogleMaps(rough);
    await context.setGeolocation({ latitude: NEAR.lat, longitude: NEAR.lng, accuracy: 3000 });
    await rough.goto('/checkout');
    await deliveryCard(rough).getByRole('button', { name: 'Use my current location' }).click();
    await expect(rough.getByText("Your device gave only a rough location (about 3 km), so we didn't use it.", { exact: false })).toBeVisible();
    await expect(rough.locator('aside')).toContainText('Set your location');
    await expect(placeOrder(rough)).toBeDisabled();
  });

  test('outside the area the shop confirms the charge; a road distance that fails is priced by the straight line', async ({ page, request }) => {
    await checkoutAsGuest(page);
    const typed = page.getByLabel('Or enter coordinates or paste a Google Maps link');
    const use = async (point: { lat: number; lng: number }) => {
      await typed.fill(`${point.lat}, ${point.lng}`);
      await page.getByRole('button', { name: 'Use this location' }).click();
    };
    // Beyond the circle: the order goes on, cash on delivery, with the charge to be confirmed.
    await use(FAR);
    await expect(deliveryCard(page)).toContainText('Delivery charges will be discussed. The shopkeeper will tell you.');
    await expect(page.locator('aside')).toContainText('To be confirmed');
    await expect(page.locator('aside')).toContainText('+ delivery');
    await expect(placeOrder(page)).toBeEnabled();
    // Inside the circle in a straight line, longer by road: priced by road.
    await use(ROAD_FAR);
    await expect(deliveryCard(page)).toContainText('11.4 km by road from our shop · Delivery ₨285');
    // No road found, or the road service failing: the straight line, said so.
    for (const point of [NO_ROAD, ROUTE_FAILS]) {
      await use(point);
      await expect(deliveryCard(page)).toContainText(/\d+(\.\d)? km from our shop · Delivery ₨\d+/);
      await expect(placeOrder(page)).toBeEnabled();
    }

    // The server: a pin it can price, a charge to confirm outside, or a refusal that says why.
    const errors = async (overrides: Record<string, unknown>) => {
      const response = await guestOrder(request, overrides);
      expect(response.status()).toBe(422);
      return (await response.json()).errors;
    };
    expect(await errors({})).toEqual(['Please set your delivery location on the map so we can work out the delivery charge.']);
    expect(await errors({ deliveryLocation: { lat: 'north', lng: 200 } })).toEqual(['The delivery location is not valid. Please set it again on the map.']);
    expect(await errors({ deliveryLocation: NEAR, deliveryCharges: 70 })).toEqual([
      'The delivery charge for your location is now ₨97.50. Please check your order and place it again.',
    ]);
    // Without a charge from the browser, the server's is used.
    expect(await placedCharge(request, await guestOrder(request, { deliveryLocation: NEAR }))).toBe('97.5');
    // (Each its own phone number: guests may place 5 orders a day per number.)
    const from = (phone: string) => ({ shippingAddress: { name: 'Api Guest', phone, address: 'House 1, Street 2, Model Town' } });
    expect(await placedCharge(request, await guestOrder(request, { deliveryLocation: ROAD_FAR, ...from('0311 4445556') }))).toBe('285.0');
    // Outside the circle, or without a map: placed, the charge left to the shop.
    for (const [index, where] of [{ deliveryLocation: FAR }, { noDeliveryPin: true }].entries()) {
      const placed = await guestOrder(request, { ...where, ...from(`0311 444556${index}`) });
      expect(placed.status(), await placed.text()).toBe(201);
      const { orderId, guestToken } = await placed.json();
      const order = await (await request.post(`/api/orders/${orderId}/guest`, { data: { token: guestToken } })).json();
      expect(order).toMatchObject({ deliveryCharges: '0.0', total: 100, deliveryChargePending: true });
    }

    // The quote: priced at the pin, free from the threshold (never combined with the fixed charge).
    const quote = async (deliveryLocation: { lat: number; lng: number } = NEAR) =>
      (await request.post('/api/cart/quote', { data: { items: [{ id: 3, quantity: 1 }], deliveryLocation } })).json();
    expect(await quote()).toMatchObject({
      deliveryCharges: 97.5,
      roundingAdjustment: 0.5,
      total: 198,
      delivery: { status: 'priced', distanceKm: 3.9, distanceSource: 'road', maxKm: 9 },
    });
    expect(await quote(ROUTE_FAILS)).toMatchObject({ delivery: { status: 'priced', distanceSource: 'straight' } });
    expect(await quote(FAR)).toMatchObject({
      deliveryCharges: 0,
      total: 100,
      delivery: { status: 'to_confirm', message: 'Delivery charges will be discussed. The shopkeeper will tell you.' },
    });
    await putSettings(request, { freeDeliveryThreshold: 100 });
    expect(await quote()).toMatchObject({ deliveryCharges: 0, total: 100, delivery: { status: 'priced', distanceKm: 3.9 } });
    await putSettings(request, { freeDeliveryThreshold: 4000 });
  });

  test("the map can't load (blocked, or the key refused): checkout says so, and the order goes through for the shop to price", async ({ page, request }) => {
    await blockGoogleMaps(page);
    await checkoutAsGuest(page);
    await page.getByLabel('Phone number *').fill('0300 7778801');
    await expect(deliveryCard(page).getByRole('status').filter({ hasText: "The map couldn't load." })).toBeVisible();
    await expect(page.locator('aside')).toContainText('To be confirmed');
    await expect(placeOrder(page)).toBeEnabled();
    await placeOrder(page).click();
    await expect(page).toHaveURL(/\/order-confirmation\/\d+#t=/);
    await expect(page.locator('main')).toContainText('Delivery charges will be discussed. The shopkeeper will tell you.');
    const orderId = new URL(page.url()).pathname.split('/').pop()!;
    const details = await (await request.get(`/api/admin/orders/${orderId}`, { headers: { Authorization: `Bearer ${await adminToken(request)}` } })).json();
    expect(details).toMatchObject({ deliveryChargePending: true, deliveryCharges: 0 });

    // A key Google refuses after loading takes the map away too; the GPS button still prices.
    const refused = await page.context().newPage();
    await stubGoogleMaps(refused, { authFailure: true });
    await checkoutAsGuest(refused);
    await expect(deliveryCard(refused).getByRole('status').filter({ hasText: "The map couldn't load." })).toBeVisible();
    // Nothing to expand or drag without the map.
    await expect(deliveryCard(refused).getByRole('button', { name: 'Expand map' })).toHaveCount(0);
    await expect(deliveryCard(refused).getByText('Drag the pin')).toHaveCount(0);
    await deliveryCard(refused).getByRole('button', { name: 'Use my current location' }).click();
    await expect(refused.getByText('3.9 km by road from our shop · Delivery ₨97.50')).toBeVisible();
    // Typed coordinates work too, and the note doesn't send the customer to a map that isn't there.
    await deliveryCard(refused).getByLabel('Or enter coordinates or paste a Google Maps link').fill(`${NEAR.lat}, ${NEAR.lng}`);
    await deliveryCard(refused).getByRole('button', { name: 'Use this location' }).click();
    await expect(deliveryCard(refused).getByText('Location set from what you entered.', { exact: true })).toBeVisible();
    await refused.close();
  });

  test('a key Google refuses after the map has loaded leaves the settings page up: the shop is typed and saved', async ({ page, request }) => {
    const refused = await page.context().newPage();
    await stubGoogleMaps(refused, { authFailure: true });
    await loginAdmin(refused, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
    await refused.goto('/admin/settings');
    await expect(refused.getByRole('status').filter({ hasText: "The map couldn't load." })).toBeVisible();
    // The pin moves while the map's markers are already refused: nothing touches them.
    const coordinates = refused.getByLabel('Coordinates (latitude, longitude) or a Google Maps link');
    await coordinates.fill(`${NEAR.lat}, ${NEAR.lng}`);
    await coordinates.fill(`${SHOP.lat}, ${SHOP.lng}`);
    await expect(refused.getByText('Something went wrong')).toHaveCount(0);
    await refused.getByRole('button', { name: 'Save settings' }).click();
    await expect(refused.getByText(/^Saved\. Delivery by distance/)).toBeVisible();
    expect((await (await request.get('/api/settings')).json()).storeLocation).toEqual(SHOP);
    await refused.close();
  });

  test("the admin drags the delivery area's edge on the map, and the radius field follows", async ({ page }) => {
    await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
    await page.goto('/admin/settings');
    const shopMap = map(page, "Map: the shop's location");
    await expect(shopMap).toHaveAttribute('data-map-ready', 'true');
    const radius = page.getByLabel('Delivery radius (km)');
    await expect(radius).toHaveValue('9');
    await shopMap.scrollIntoViewIfNeeded();
    const edge = (await shopMap.locator('[data-circle-handle]').boundingBox())!;
    const centre = (await shopMap.boundingBox())!;
    // Halfway to the centre: about half the radius.
    await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
    await page.mouse.down();
    await page.mouse.move((edge.x + edge.width / 2 + centre.x + centre.width / 2) / 2, edge.y + edge.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => Number(await radius.inputValue())).toBeLessThan(5.5);
    expect(Number(await radius.inputValue())).toBeGreaterThan(3.5);
    // Typing the radius moves the circle back; nothing is saved until "Save settings".
    await radius.fill('9');
    expect((await (await page.request.get('/api/settings')).json()).deliveryMaxKm).toBe(9);
  });

  test('moving the shop pin (the admin at the shop, by GPS) gives the same customer pin a new distance', async ({ page }) => {
    await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
    await page.goto('/admin/settings');
    await page.getByRole('button', { name: 'Use my current location' }).click();
    await expect(page.getByLabel('Coordinates (latitude, longitude) or a Google Maps link')).toHaveValue(`${NEAR.lat.toFixed(6)}, ${NEAR.lng.toFixed(6)}`);
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(SAVED(page)).toBeVisible();

    await checkoutAsGuest(page);
    await deliveryCard(page).getByRole('button', { name: 'Use my current location' }).click();
    await expect(page.getByText('0 km by road from our shop · Delivery ₨70')).toBeVisible();
  });

  test('an admin phone order takes a pin too', async ({ page, request }) => {
    await priceByDistance(request);
    await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
    await page.goto('/admin/orders/new');
    await page.locator('#name').fill('Walk-in Distance');
    await page.locator('#phone').fill('03449991111');
    await page.locator('#address').fill('9 Counter Street, Sahiwal');
    await page.getByPlaceholder('Search products...').fill('Geometry');
    await page.getByRole('button', { name: 'Add Geometry Box' }).click();
    await page
      .getByRole('button', { name: /Today|Tomorrow/ })
      .first()
      .click();
    await page.getByRole('button', { name: 'Use my current location' }).click();
    await expect(page.getByText('3.9 km by road from the shop · Delivery ₨97.50')).toBeVisible();
    const created = page.waitForResponse((r) => r.url().endsWith('/api/orders') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Create order' }).click();
    const { orderId } = await (await created).json();

    const details = await request.get(`/api/admin/orders/${orderId}`, { headers: { Authorization: `Bearer ${await adminToken(request)}` } });
    expect(await details.json()).toMatchObject({
      deliveryCharges: 97.5,
      roundingAdjustment: 0.5,
      total: 198,
      deliveryLocation: { latitude: NEAR.lat, longitude: NEAR.lng, distanceKm: 3.9 },
    });
  });

  test('on a phone: the settings and checkout fit the screen, and the map expands to fill it', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
    await page.goto('/admin/settings');
    await expect(map(page, "Map: the shop's location")).toHaveAttribute('data-map-ready', 'true');
    expect(await fitsWidth(page)).toBe(true);
    await page.getByRole('button', { name: 'Expand map' }).click();
    const expanded = (await map(page, "Map: the shop's location").boundingBox())!;
    expect(expanded.width).toBeGreaterThan(340);
    expect(expanded.height).toBeGreaterThan(500);
    await page.getByRole('button', { name: 'Exit full map' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await checkoutAsGuest(page);
    await deliveryCard(page).getByRole('button', { name: 'Use my current location' }).click();
    await expect(page.getByText('3.9 km by road from our shop · Delivery ₨97.50')).toBeVisible();
    expect(await fitsWidth(page)).toBe(true);
  });

  test('back to the fixed charge: no map, the fixed amount, the distance settings kept', async ({ page, request }) => {
    await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
    await page.goto('/admin/settings');
    await page.getByLabel(/^Fixed delivery charges/).click();
    await expect(page.getByLabel('Fixed delivery charge (₨)')).toHaveValue('150');
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(SAVED(page)).toHaveText('Saved. Delivery is a fixed ₨150. Delivery is free on orders of ₨4,000 or more.');
    expect(await (await request.get('/api/settings')).json()).toMatchObject({
      deliveryPricing: 'flat',
      storeLocation: SHOP,
      deliveryRatePerKm: 25,
      deliveryMaxKm: 9,
    });

    await checkoutAsGuest(page);
    await expect(page.getByText('Delivery location')).toHaveCount(0);
    await expect(page.locator('aside')).toContainText('₨150');
    await expect(placeOrder(page)).toBeEnabled();
  });
});

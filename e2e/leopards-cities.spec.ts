import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, chooseCity, clearTestCities, loginAdmin, loginCustomer, resetData, TEST_CITIES, giveTestCities } from './support';

// The shop's city list is the courier's own (docs/COURIER.md, "Cities"): checkout, saved addresses, the
// manual order page and GET /cities offer only the cities saved from Leopards' answer, never a list of our
// own. On the test stack the courier is the mock (never Leopards), and the cities are this suite's stub
// (e2e/support.ts TEST_CITIES, or lists made here), removed again by the next reset.
test.describe.configure({ mode: 'serial' });
test.beforeEach(resetData);
test.afterAll(resetData);

const GEOMETRY_BOX = 3;
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const UNAVAILABLE = 'Delivery is not available right now, please choose Pickup.';

async function addGeometryBox(page: Page): Promise<void> {
  await page.goto('/products/geometry-box');
  await page.locator('main').getByRole('button', { name: 'Add to Cart' }).first().click();
}

async function guestCheckout(page: Page): Promise<void> {
  await addGeometryBox(page);
  await page.goto('/checkout');
  await page.getByLabel('Full name *').fill('City Guest');
  await page.getByLabel('Phone number *').fill('0300 7778888');
}

/** What the City field offers for a search: the option names, or the empty message. */
async function citySearch(page: Page, typed: string): Promise<string> {
  await page.locator('#city').click();
  const search = page.getByRole('combobox', { name: 'Search cities' });
  await search.fill(typed);
  const listbox = page.getByRole('listbox');
  const text = (await listbox.innerText()).trim();
  await page.keyboard.press('Escape');
  return text;
}

test('checkout offers only the courier cities that take deliveries, by their own names', async ({ page, request }) => {
  const cities = await request.get('/api/cities');
  expect(cities.headers()['cache-control']).toBe('public, max-age=300');
  // Chiniot is on the courier's list, but not for delivery.
  expect(await cities.json()).toEqual({ cities: [{ name: 'Lahore' }, { name: 'Okara' }, { name: 'Sahiwal' }] });

  await guestCheckout(page);
  expect(await citySearch(page, 'oka')).toBe('Okara');
  expect(await citySearch(page, 'Chiniot')).toContain('No city found');
  // A city of our old static list that the courier doesn't list.
  expect(await citySearch(page, 'Kasur')).toContain('No city found');
  await chooseCity(page, 'Okara');
  await expect(page.locator('aside')).not.toContainText('Choose your city');

  // The server holds to the same list.
  const refused = await request.post('/api/orders', {
    data: {
      guest: true,
      items: [{ id: GEOMETRY_BOX, quantity: 1 }],
      shippingAddress: { name: 'Api Guest', phone: '0311 4445555', address: 'House 1, Street 2, Model Town', city: 'Kasur' },
      paymentMethod: 'cod',
      deliveryType: 'delivery',
    },
  });
  expect(refused.status()).toBe(422);
  expect((await refused.json()).errors).toContain('Please choose your city from the list.');
});

test('no cities saved: Delivery is not available and says so, Pickup still works', async ({ page, request }) => {
  await clearTestCities();
  const cities = await request.get('/api/cities');
  expect(await cities.json()).toEqual({ cities: [] });
  expect(cities.headers()['cache-control']).toBe('no-store');

  await guestCheckout(page);
  await expect(page.getByRole('radio', { name: /^Delivery/ })).toBeDisabled();
  await expect(page.getByTestId('delivery-unavailable')).toHaveText(UNAVAILABLE);
  await expect(page.getByRole('radio', { name: /Pickup from shop/ })).toBeChecked();
  await expect(page.locator('#city')).toHaveCount(0);
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page).toHaveURL(/\/order-confirmation\/\d+#t=/);
  await expect(page.locator('main')).toContainText('Pickup from shop');

  // An app or an older page asking for a delivery is told the same.
  const quote = await request.post('/api/cart/quote', { data: { items: [{ id: GEOMETRY_BOX, quantity: 1 }], deliveryType: 'delivery', city: 'Sahiwal' } });
  expect((await quote.json()).delivery).toMatchObject({ status: 'unavailable', message: UNAVAILABLE });
  const delivery = await request.post('/api/orders', {
    data: {
      guest: true,
      items: [{ id: GEOMETRY_BOX, quantity: 1 }],
      shippingAddress: { name: 'Api Guest', phone: '0311 4445555', address: 'House 1, Street 2, Model Town', city: 'Sahiwal' },
      paymentMethod: 'cod',
      deliveryType: 'delivery',
    },
  });
  expect(delivery.status()).toBe(422);
  expect((await delivery.json()).errors).toContain(UNAVAILABLE);
});

test('the admin sees an empty list, and Update Leopards cities fetches it again', async ({ page }) => {
  await clearTestCities();
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/delivery-charges');
  await expect(page.getByTestId('no-cities-warning')).toBeVisible();
  await expect(page.getByTestId('courier-cities-status')).toContainText('Never');
  // The test stack's courier is the mock: never the live account, so no warning about real parcels.
  await expect(page.getByTestId('live-leopards-warning')).toHaveCount(0);

  await page.getByRole('button', { name: 'Update Leopards cities' }).click();
  await expect(page.locator('main')).toContainText(/Updated: \d+ cities customers can choose/);
  await expect(page.getByTestId('no-cities-warning')).toHaveCount(0);
  await expect(page.getByTestId('courier-cities-status')).not.toContainText('Never');
});

test('a refresh that would gut the list is refused and the saved list kept', async ({ page, request }) => {
  // Far more cities saved than the mock courier lists: its answer is under half, so it is refused.
  const many = Array.from({ length: 20 }, (_, index) => ({ id: String(100 + index), name: `Testtown ${String.fromCharCode(65 + index)}` }));
  await giveTestCities([...TEST_CITIES, ...many]);
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/delivery-charges');
  await page.getByRole('button', { name: 'Update Leopards cities' }).click();
  await expect(page.locator('main')).toContainText('The saved list was kept.');
  await expect(page.getByTestId('courier-cities-status')).toContainText('Last try failed');
  expect(((await (await request.get('/api/cities')).json()) as { cities: unknown[] }).cities).toHaveLength(23);
});

test('a saved address whose city is no longer listed asks for the city again; the origin city warns too', async ({ page }) => {
  await loginCustomer(page, ACCOUNTS.ali.email, ACCOUNTS.ali.password, '/');
  const login = await page.request.post('/api/auth/user-login', { data: { emailOrPhone: ACCOUNTS.ali.email, password: ACCOUNTS.ali.password } });
  const token = ((await login.json()) as { token: string }).token;
  const saved = await page.request.post('/api/addresses', {
    headers: bearer(token),
    data: { label: 'Okara home', address: 'House 9, Street 3, Okara', city: 'Okara' },
  });
  expect(saved.status(), await saved.text()).toBe(201);
  // The courier stops listing Okara (and the shop's own Sahiwal).
  await giveTestCities([{ id: '2', name: 'Lahore' }]);

  await addGeometryBox(page);
  await page.goto('/checkout');
  await page
    .getByRole('list', { name: 'Saved addresses' })
    .getByRole('button', { name: /^Okara home/ })
    .click();
  await expect(page.locator('main')).toContainText(
    "Okara isn't on our delivery list any more: please choose your city again and we will save it with your address.",
  );
  await chooseCity(page, 'Lahore');
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page).toHaveURL(/\/order-confirmation\/\d+$/);
  const addresses = await (await page.request.get('/api/addresses', { headers: bearer(token) })).json();
  expect(addresses).toEqual([expect.objectContaining({ label: 'Okara home', city: 'Lahore' })]);

  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/delivery-charges');
  await expect(page.getByTestId('origin-not-listed')).toBeVisible();
});

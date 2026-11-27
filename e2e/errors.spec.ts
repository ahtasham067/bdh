import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, chooseCity, loginAdmin, loginCustomer, resetData } from './support';

// User-facing errors: what the API answers ("Unauthorized", status names, JSON) never reaches the
// page; a message saying what to do appears where the user acted, scrolled into view.
test.beforeAll(resetData);

const RAW = /Unauthorized|Forbidden|Internal Server Error|Bad Request|status \d{3}|\{"/;

function alertIn(page: Page) {
  return page.locator('main').getByRole('alert');
}

test('placing an order after the session ended asks to log in, next to the button, and comes back', async ({ page }) => {
  await page.goto('/products/geometry-box');
  await page.locator('main').getByRole('button', { name: 'Add to Cart' }).first().click();
  await loginCustomer(page, ACCOUNTS.ali.email, ACCOUNTS.ali.password, '/checkout');
  await page.getByLabel('Address *').fill('12 Test Street, Sahiwal');
  await chooseCity(page, 'Sahiwal');

  // Logged out in another tab meanwhile.
  await page.evaluate(() => localStorage.removeItem('userAuth'));
  await page.getByRole('button', { name: 'Place Order' }).click();

  const alert = alertIn(page);
  await expect(alert).toHaveText('Please log in to place your order. Log in');
  await expect(alert).toBeInViewport();
  await expect(page.locator('main')).not.toContainText(RAW);
  // Right above the button it is about.
  const [notice, button] = await Promise.all([alert.boundingBox(), page.getByRole('button', { name: 'Place Order' }).boundingBox()]);
  expect(button!.y - (notice!.y + notice!.height)).toBeLessThan(40);

  await alert.getByRole('link', { name: 'Log in' }).click();
  await expect(page.locator('main').getByRole('status')).toHaveText('Please log in to place your order.');
  await page.getByPlaceholder('your@email.com or 0300xxxxxxx').fill(ACCOUNTS.ali.email);
  await page.getByPlaceholder('••••••••').fill(ACCOUNTS.ali.password);
  await page.locator('form').getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL('/checkout');
  await expect(page.locator('main')).toContainText('Geometry Box');
});

test('products that fail to load say so, and Try again recovers', async ({ page }) => {
  let failing = true;
  await page.route(
    (url) => url.pathname === '/api/products',
    (route) =>
      failing
        ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'Backend responded with status 500' }) })
        : route.continue(),
  );
  // The first page (a linked search's too) comes with the HTML; typing a search loads in the browser.
  await page.goto('/products');
  await page.getByRole('searchbox', { name: 'Filter products by name' }).fill('Geometry');

  const alert = alertIn(page);
  await expect(alert).toHaveText('Something went wrong on our end while trying to load the products. Please try again in a moment. Try again');
  await expect(page.locator('main')).not.toContainText('No products found');
  await expect(page.locator('main')).not.toContainText(RAW);

  failing = false;
  await alert.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Geometry Box' })).toBeVisible();
  await expect(alert).toHaveCount(0);
});

test('a message that cannot be sent (offline) says to check the connection', async ({ page }) => {
  await page.route('**/api/contact', (route) => route.abort('internetdisconnected'));
  await page.goto('/contact');
  await page.getByPlaceholder('Your name').fill('E2E Visitor');
  await page.getByPlaceholder('your.email@example.com').fill('visitor@example.com');
  await page.getByPlaceholder('What is this regarding?').fill('Bulk order');
  await page.getByPlaceholder('Your message...').fill('Hello');
  await page.getByRole('button', { name: 'Send Message' }).click();

  await expect(alertIn(page)).toHaveText("We couldn't send your message. Please check your internet connection and try again.");
});

test('a failed save shows its message by the save button, scrolled into view', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 560 });
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products/1');
  await page.route(
    (url) => url.pathname === '/api/products/1',
    (route) => (route.request().method() === 'PUT' ? route.fulfill({ status: 500, body: '' }) : route.continue()),
  );

  // Saved with Enter in the name field at the top: the message appears above the save button, far
  // below, and scrolls itself into view.
  await expect(page.locator('#name')).not.toHaveValue('');
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.locator('#name').press('Enter');

  const alert = alertIn(page);
  await expect(alert).toHaveText('Something went wrong on our end while trying to save this product. Please try again in a moment.');
  await expect(alert).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
});

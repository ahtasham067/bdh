import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, chooseCity, loginCustomer, resetData } from './support';

// Inventory C1–C8, C10, O1–O4: browsing, the cart and checkout as a customer.
test.beforeAll(resetData);

// The autocomplete dropdown under the header search box (it has no ARIA role).
function suggestions(page: Page) {
  return page.locator('div.absolute.top-full').first();
}

function card(page: Page, name: string) {
  return page
    .locator('div')
    .filter({ has: page.getByRole('heading', { name, exact: true }) })
    .filter({ has: page.getByRole('button') })
    .last();
}

test('home lists products with prices and categories', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Pen 100% Recycled' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stationery', exact: true })).toBeVisible();
  await expect(card(page, 'Geometry Box')).toContainText('₨');
});

test('home: a product with sizes opens the options dialog and adds the chosen size', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose size for Marker Set' }).click();
  const dialog = page.getByRole('dialog', { name: 'Marker Set' });
  // No size is chosen for the customer; Medium is out of stock.
  await expect(dialog.getByRole('button', { name: /^Small/ })).toHaveAttribute('aria-pressed', 'false');
  await expect(dialog.getByRole('button', { name: /^Medium/ })).toBeDisabled();
  await dialog.getByRole('button', { name: /^Small/ }).click();
  await dialog.getByRole('button', { name: 'One more' }).click();
  await expect(dialog).toContainText('₨400');
  await dialog.getByRole('button', { name: 'Add to cart' }).click();

  await expect(dialog).toHaveCount(0);
  // The count is of units: two of the small set.
  await expect(page.getByRole('link', { name: 'Cart, 2 items' })).toBeVisible();
  const cart = await page.evaluate(() => JSON.parse(localStorage.getItem('cart') ?? '[]'));
  expect(cart).toEqual([expect.objectContaining({ name: 'Marker Set', sizeName: 'Small', price: 200, quantity: 2, sizeId: 1 })]);
});

test('category filter narrows the grid', async ({ page }) => {
  await page.goto('/products');
  // Each category is a page of its own.
  await page.getByRole('navigation', { name: 'Filter by category' }).getByRole('link', { name: 'Stationery', exact: true }).click();
  await expect(page).toHaveURL('/categories/stationery');
  await expect(page.getByRole('heading', { name: 'Blue Ball Pen' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Stapler' })).toHaveCount(0);
});

test('search autocomplete suggests products, and Enter goes to the product list', async ({ page }) => {
  await page.goto('/');
  const search = page.getByPlaceholder('Search pens, paper, files').first();
  await search.fill('Geometry');
  // Enter only submits once suggestions are showing (the autocomplete's existing behaviour).
  await expect(suggestions(page)).toContainText('Geometry Box');
  await search.press('Enter');
  // The list reads `search` from the URL (it didn't in Rails' time, plan D-15), so the grid is filtered.
  await expect(page).toHaveURL(/\/products\?search=Geometry/);
  await expect(page.getByRole('heading', { level: 1, name: 'Stationery & School Supplies in Sahiwal' })).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Filter products by name' })).toHaveValue('Geometry');
  await expect(page.getByRole('heading', { name: 'Geometry Box' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Blue Ball Pen' })).toHaveCount(0);
});

test('the product list search box filters by name', async ({ page }) => {
  await page.goto('/products');
  await page.getByRole('searchbox', { name: 'Filter products by name' }).fill('Geometry');
  await expect(page.getByRole('heading', { name: 'Blue Ball Pen' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Geometry Box' })).toBeVisible();
});

test('clicking a suggestion opens the product', async ({ page }) => {
  await page.goto('/');
  await page.getByPlaceholder('Search pens, paper, files').first().fill('Marker');
  await suggestions(page).getByText('Marker Set').click();
  await expect(page).toHaveURL('/products/marker-set');
  await expect(page.getByRole('heading', { level: 1, name: 'Marker Set' })).toBeVisible();
});

test('product page by slug and by id, with discount and related products', async ({ page }) => {
  await page.goto('/products/geometry-box');
  await expect(page.getByRole('heading', { level: 1, name: 'Geometry Box' })).toBeVisible();
  await expect(page.locator('main')).toContainText('₨100');
  await expect(page.locator('main')).toContainText('₨150');
  await expect(page.getByRole('heading', { name: 'Related Products' })).toBeVisible();
  await expect(page).toHaveTitle(/Geometry Box/);

  await page.goto('/products/3');
  await expect(page.getByRole('heading', { level: 1, name: 'Geometry Box' })).toBeVisible();
});

test('sized product shows active sizes only, and the customer picks one', async ({ page }) => {
  await page.goto('/products/marker-set');
  await expect(page.getByRole('heading', { name: 'Choose a size' })).toBeVisible();
  // Nothing is chosen yet: the price is the lowest, and Add to cart asks for a size.
  await expect(page.getByRole('button', { name: /^Small/ })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('main')).toContainText('From');
  await page.locator('main').getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.locator('main').getByRole('alert')).toHaveText('Please select a size before adding this product to your cart.');
  await page.getByRole('button', { name: /^Small/ }).click();
  await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Choose a size: Small' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Medium/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Extra Large|^XL/ })).toHaveCount(0);
});

test('checkout: cart → order confirmation → my orders', async ({ page }) => {
  await page.goto('/products/geometry-box');
  await page.locator('main').getByRole('button', { name: 'Add to Cart' }).first().click();
  await page.goto('/products/marker-set');
  await page.getByRole('button', { name: /^Small/ }).click();
  await page.locator('main').getByRole('button', { name: 'Add to Cart' }).first().click();

  await page.goto('/cart');
  await expect(page.getByText('Geometry Box')).toBeVisible();
  await expect(page.getByText(/Marker Set/)).toBeVisible();

  // Checkout works without an account (guest checkout); its Log in link comes back afterwards.
  await page.goto('/checkout');
  await expect(page).toHaveURL('/checkout');
  await expect(page.getByText('No account needed.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Have one? Log in' })).toHaveAttribute('href', '/login?redirect=/checkout');
  await loginCustomer(page, ACCOUNTS.ali.email, ACCOUNTS.ali.password, '/checkout');

  await expect(page.getByRole('heading', { name: 'Checkout' })).toBeVisible();
  await page.getByLabel('Address *').fill('12 Test Street, Sahiwal');
  await chooseCity(page, 'Sahiwal');
  await page.getByRole('button', { name: 'Place Order' }).click();

  await expect(page).toHaveURL(/\/order-confirmation\/\d+/);
  const orderId = page.url().split('/').pop()!;
  await expect(page.locator('main')).toContainText('Geometry Box');

  await page.goto('/orders');
  await expect(page.getByRole('heading', { name: 'My Orders' })).toBeVisible();
  await expect(page.locator('main')).toContainText(orderId);
});

test('another customer cannot open that order', async ({ page }) => {
  await loginCustomer(page, ACCOUNTS.sara.email, ACCOUNTS.sara.password);
  await page.goto('/order-confirmation/1');
  await expect(page.locator('main')).not.toContainText('12 Test Street');
});

test('cart: change the quantity, then remove the item', async ({ page }) => {
  await page.goto('/products/geometry-box');
  await page.locator('main').getByRole('button', { name: 'Add to Cart' }).first().click();

  await page.goto('/cart');
  const quantity = page.locator('main').getByRole('spinbutton');
  await expect(quantity).toHaveValue('1');
  await quantity.locator('xpath=following-sibling::button[1]').click();
  await expect(quantity).toHaveValue('2');
  await expect(page.locator('main')).toContainText('₨200');
  await quantity.locator('xpath=preceding-sibling::button[1]').click();
  await expect(quantity).toHaveValue('1');

  await page.locator('main').getByRole('button', { name: 'Remove Geometry Box' }).click();
  await expect(page.getByText('Your cart is empty')).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('cart') ?? '[]'))).toEqual([]);
});

test('cart: two sizes of one product change and leave the cart separately', async ({ page }) => {
  // Lines as earlier versions of the pages saved them: both share id 5, with the size in the name
  // (and, from the product page, `size_id` / `size_name`). The cart reads them in the current shape.
  await page.goto('/cart');
  await page.evaluate(() =>
    localStorage.setItem(
      'cart',
      JSON.stringify([
        { id: 5, product_id: 5, name: 'Marker Set - Small', price: 200, quantity: 1, sizeId: 1, sizeName: 'Small' },
        { id: '5-2', product_id: 5, name: 'Marker Set', price: 250, quantity: 1, size_id: 2, size_name: 'Medium' },
      ]),
    ),
  );
  await page.reload();

  const main = page.locator('main');
  await expect(page.locator('header').getByRole('link', { name: 'Cart, 2 items' })).toBeVisible();
  await main.getByRole('button', { name: 'One more Marker Set (Small)' }).click();
  await expect(main.getByRole('spinbutton', { name: 'Quantity of Marker Set (Small)' })).toHaveValue('2');
  await expect(main.getByRole('spinbutton', { name: 'Quantity of Marker Set (Medium)' })).toHaveValue('1');
  await expect(page.locator('header').getByRole('link', { name: 'Cart, 3 items' })).toBeVisible();

  await main.getByRole('button', { name: 'Remove Marker Set (Small)' }).click();
  await expect(main.getByRole('button', { name: 'Remove Marker Set (Small)' })).toHaveCount(0);
  await expect(main.getByRole('button', { name: 'Remove Marker Set (Medium)' })).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('cart') ?? '[]'))).toEqual([expect.objectContaining({ sizeId: 2, quantity: 1 })]);
});

test('home: the featured row shows the products the admin features', async ({ page }) => {
  await page.goto('/');
  const rail = page.getByRole('region', { name: 'Featured products' });
  await expect(rail.locator('article')).toHaveCount(2);
  await expect(rail.getByRole('heading', { name: 'Blue Ball Pen', exact: true })).toBeVisible();
  await expect(rail.getByRole('heading', { name: 'Geometry Box', exact: true })).toBeVisible();
  await rail.getByRole('link', { name: 'View all' }).click();
  await expect(page).toHaveURL('/products');
});

test('the header search can look in one category, on that category page', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Search in' }).selectOption('Stationery');
  await page.getByPlaceholder('Search pens, paper, files').first().fill('Pen');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page).toHaveURL('/categories/stationery?search=Pen');
  await expect(page.getByRole('heading', { level: 1, name: 'Stationery' })).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Filter products by name' })).toHaveValue('Pen');
  await expect(page.getByRole('heading', { name: 'Blue Ball Pen' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Red Notebook' })).toHaveCount(0);
});

test('the utility bar links to the contact page', async ({ page }) => {
  await page.goto('/');
  const store = page.locator('[data-announcement]').getByRole('navigation', { name: 'Store' });
  await store.getByRole('link', { name: 'Contact' }).click();
  await expect(page).toHaveURL('/contact');
});

test('"Track your order" is linked from the utility bar, the footer and the phone menu; the old address leads to it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const store = page.locator('[data-announcement]').getByRole('navigation', { name: 'Store' });
  await expect(store.getByRole('link', { name: 'Track order' })).toHaveAttribute('href', '/track');
  await expect(page.getByRole('navigation', { name: 'Help' }).getByRole('link', { name: 'Track your order' })).toHaveAttribute('href', '/track');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Toggle menu' }).click();
  await page.getByRole('navigation', { name: 'Mobile' }).getByRole('link', { name: 'Track your order' }).click();
  await expect(page).toHaveURL('/track');
  await expect(page.getByRole('heading', { name: 'Track your order' })).toBeVisible();

  await page.goto('/track-order');
  await expect(page).toHaveURL('/track');
});

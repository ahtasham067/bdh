import { expect, test, type Browser, type Page } from '@playwright/test';
import { chooseUrgent, fitsWidth, overflowing, putSettings, resetData, URGENT } from './support';

// The storefront from a 320px phone to a 1920px screen, and on phones held sideways (DESIGN.md §9):
// nothing scrolls sideways or sticks out, the header stays one row above the search, touch targets
// are 44px, inputs are big enough that iOS doesn't zoom, and nothing is out of reach in landscape.
test.beforeAll(resetData);

/** Seeded products (supabase/seed.sql): two plain ones and Marker Set's Small size. */
const CART = [
  { id: 1, product_id: 1, name: 'Blue Ball Pen', price: 50, quantity: 2 },
  { id: 2, product_id: 2, name: 'Red Notebook', price: 90, quantity: 3 },
  { id: 5, product_id: 5, name: 'Marker Set', price: 200, sizeId: 1, sizeName: 'Small', sizeCode: 'S', quantity: 1 },
];

const PAGES = [
  '/',
  '/products',
  '/categories/stationery',
  '/products/marker-set',
  '/products/blue-ball-pen',
  '/cart',
  '/checkout',
  '/login',
  '/register',
  '/forgot-password',
  '/contact',
  '/how-to-order',
  '/shipping-policy',
  '/return-policy',
  '/privacy-policy',
  '/terms',
  '/account/delete',
  '/no-such-page',
];

const VIEWPORTS = [
  { width: 320, height: 640 },
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
  // Phones held sideways.
  { width: 568, height: 320 },
  { width: 844, height: 390 },
];

/** A page in a browser sized like the device: phones and tablets as touch screens, with a cart to show. */
async function devicePage(browser: Browser, viewport: { width: number; height: number }, withCart = true): Promise<Page> {
  const touch = viewport.width < 1024 || viewport.height < 500;
  const context = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    storageState: test.info().project.use.storageState,
    viewport,
    isMobile: touch,
    hasTouch: touch,
  });
  if (withCart) await context.addInitScript((cart) => localStorage.setItem('cart', JSON.stringify(cart)), CART);
  return context.newPage();
}

for (const viewport of VIEWPORTS) {
  test(`every storefront page fits ${viewport.width}×${viewport.height}`, async ({ browser }) => {
    test.setTimeout(150_000);
    const page = await devicePage(browser, viewport);
    for (const path of PAGES) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      expect(await overflowing(page), `${path} at ${viewport.width}×${viewport.height}`).toEqual([]);
      expect(await fitsWidth(page), `${path} at ${viewport.width}×${viewport.height}`).toBe(true);
    }
    await page.context().close();
  });
}

test('on phones the logo, cart and menu button share one row, above the search', async ({ browser }) => {
  for (const width of [320, 360, 375, 390, 414]) {
    const page = await devicePage(browser, { width, height: 800 }, false);
    await page.goto('/login');
    const header = (await page.locator('header').boundingBox())!;
    const logo = (await page
      .locator('header')
      .getByRole('link', { name: /Bharawan Di Hatti/ })
      .boundingBox())!;
    const cart = (await page
      .locator('header')
      .getByRole('link', { name: /^Cart, / })
      .boundingBox())!;
    const menu = (await page.getByRole('button', { name: 'Toggle menu' }).boundingBox())!;
    expect(header.height, `${width}px`).toBeLessThanOrEqual(130);
    expect(Math.abs(cart.y - menu.y), `${width}px`).toBeLessThan(2);
    expect(cart.y, `${width}px`).toBeLessThan(logo.y + logo.height);
    expect(menu.x + menu.width, `${width}px`).toBeLessThanOrEqual(width - 16);
    // The N mark only where there is room for it.
    await expect(page.locator('header a[href="/"] > span').first()).toBeVisible({ visible: width >= 360 });
    await page.context().close();
  }
});

test('a cart line keeps its quantity and total apart on a 320px phone', async ({ browser }) => {
  const page = await devicePage(browser, { width: 320, height: 640 });
  await page.goto('/cart');
  const line = page.locator('main li').filter({ hasText: 'Red Notebook' });
  const stepper = (await line.getByRole('spinbutton', { name: 'Quantity of Red Notebook' }).locator('..').boundingBox())!;
  const total = (await line.getByText('₨270', { exact: true }).boundingBox())!;
  const box = (await line.boundingBox())!;
  const overlap =
    stepper.x < total.x + total.width && total.x < stepper.x + stepper.width && stepper.y < total.y + total.height && total.y < stepper.y + stepper.height;
  expect(overlap).toBe(false);
  expect(total.x + total.width).toBeLessThanOrEqual(box.x + box.width);
  for (const name of ['One less Red Notebook', 'One more Red Notebook']) {
    const button = (await line.getByRole('button', { name }).boundingBox())!;
    expect(button.width, name).toBeGreaterThanOrEqual(44);
  }
  await page.context().close();
});

test('on a phone held sideways the header scrolls away, the menu reaches its last item, and dialogs scroll', async ({ browser }) => {
  for (const viewport of [
    { width: 568, height: 320 },
    { width: 844, height: 390 },
  ]) {
    const page = await devicePage(browser, viewport, false);
    await page.goto('/products');
    await expect(page.locator('header')).toHaveCSS('position', 'static');

    await page.getByRole('button', { name: 'Toggle menu' }).click();
    const logIn = page.getByRole('navigation', { name: 'Mobile' }).getByRole('link', { name: 'Log in' });
    await logIn.scrollIntoViewIfNeeded();
    await expect(logIn).toBeInViewport();
    await page.getByRole('button', { name: 'Toggle menu' }).click();

    await page.getByRole('button', { name: 'Choose size for Marker Set' }).click();
    const dialog = page.getByRole('dialog', { name: 'Marker Set' });
    const box = (await dialog.boundingBox())!;
    expect(box.y, `${viewport.width}×${viewport.height}`).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height, `${viewport.width}×${viewport.height}`).toBeLessThanOrEqual(viewport.height);
    await expect(dialog.getByRole('button', { name: 'Add to cart' })).toBeInViewport();
    await page.context().close();
  }
});

test('on phones inputs use 16px text (no zoom on focus); from 640px, 15px', async ({ browser }) => {
  for (const [width, size] of [
    [390, '16px'],
    [1280, '15px'],
  ] as const) {
    const page = await devicePage(browser, { width, height: 844 });
    await page.goto('/checkout');
    for (const label of ['Full name *', 'Phone number *', 'Address *']) await expect(page.getByLabel(label)).toHaveCSS('font-size', size);
    await expect(page.getByLabel('Order instructions (optional)')).toHaveCSS('font-size', size);
    await expect(page.getByRole('combobox', { name: 'Search products' }).or(page.getByLabel('Search products')).first()).toHaveCSS('font-size', size);
    // Autofill and the phone keypad.
    await expect(page.getByLabel('Full name *')).toHaveAttribute('autocomplete', 'name');
    await expect(page.getByLabel('Phone number *')).toHaveAttribute('type', 'tel');
    await expect(page.getByLabel('Address *')).toHaveAttribute('autocomplete', 'street-address');
    await page.context().close();
  }
});

test('touch targets on a phone are 44px', async ({ browser }) => {
  const page = await devicePage(browser, { width: 390, height: 844 }, false);
  const tall = async (where: string, locator: ReturnType<Page['locator']>, height = 44) => {
    const count = await locator.count();
    expect(count, where).toBeGreaterThan(0);
    for (let index = 0; index < count; index += 1) {
      const box = (await locator.nth(index).boundingBox())!;
      expect(box.height, `${where} #${index + 1}`).toBeGreaterThanOrEqual(height);
    }
  };

  await page.goto('/');
  await tall('footer links', page.locator('footer').getByRole('link').filter({ hasNotText: 'Bharawan Di Hatti' }));
  await tall('visit card links', page.locator('main').getByRole('link', { name: /^(Get directions to .+|Chat on WhatsApp)$/ }));
  await tall('Browse all products', page.getByRole('link', { name: 'Browse all products' }));
  await page.getByRole('button', { name: 'Toggle menu' }).click();
  await tall('phone menu', page.getByRole('navigation', { name: 'Mobile' }).getByRole('link'));

  await page.goto('/categories/stationery');
  await tall('breadcrumbs', page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link'));

  // The stepper is 44px with its 1.5px border; its buttons fill it, and are 44px wide.
  await page.goto('/products/blue-ball-pen');
  const steps = page.locator('main').getByRole('button', { name: /^One (less|more)$/ });
  await tall('quantity buttons', steps, 40);
  for (const box of await steps.evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().width))) expect(box).toBeGreaterThanOrEqual(44);

  await page.goto('/login');
  await tall('forgot password', page.getByRole('link', { name: 'Forgot password?' }));
  await page.context().close();

  // A tablet held sideways is 1024px wide but still a touch screen: the footer keeps its 44px rows.
  const tablet = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    storageState: test.info().project.use.storageState,
    viewport: { width: 1024, height: 768 },
    hasTouch: true,
    isMobile: true,
  });
  const onTablet = await tablet.newPage();
  await onTablet.goto('/');
  expect(await onTablet.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
  await tall('footer links on a tablet', onTablet.locator('footer').getByRole('link').filter({ hasNotText: 'Bharawan Di Hatti' }));
  await tablet.close();
});

test('the product list keeps its count beside the search and view toggle, from 640px', async ({ browser }) => {
  for (const width of [640, 768, 900, 1024, 1280]) {
    const page = await devicePage(browser, { width, height: 900 }, false);
    await page.goto('/products');
    const search = (await page.getByRole('searchbox', { name: 'Filter products by name' }).boundingBox())!;
    const count = page.locator('main').getByText(/^Showing \d+ products?$/);
    const box = (await count.boundingBox())!;
    const toggle = (await page.getByRole('group', { name: 'Show products as' }).boundingBox())!;
    expect(search.x + search.width, `${width}px`).toBeLessThanOrEqual(box.x);
    expect(box.x + box.width, `${width}px`).toBeLessThanOrEqual(toggle.x);
    // The whole line shows: nothing cut off.
    expect(await count.evaluate((element) => element.scrollWidth <= element.clientWidth), `${width}px`).toBe(true);
    await page.context().close();
  }
});

test('products are 2 across on phones, 3 on tablets, 4 on wide screens; delivery slots stack only when narrow', async ({ browser }) => {
  for (const [width, columns] of [
    [390, 2],
    [768, 3],
    [1024, 3],
    [1280, 4],
  ] as const) {
    const page = await devicePage(browser, { width, height: 900 }, false);
    await page.goto('/products');
    const lefts = await page
      .locator('[data-view] article')
      .evaluateAll((cards) => new Set(cards.map((card) => Math.round(card.getBoundingClientRect().left))).size);
    expect(lefts, `${width}px`).toBe(columns);
    await page.context().close();
  }

  for (const [width, across] of [
    [320, 1],
    [390, 2],
  ] as const) {
    const page = await devicePage(browser, { width, height: 844 });
    await putSettings(page.request, URGENT);
    await page.goto('/checkout');
    await chooseUrgent(page);
    const slots = page.locator('button[aria-pressed]').filter({ hasText: /Delivery/ });
    await expect(slots.first()).toBeVisible();
    // Late in the day there may be a single slot left to show.
    if ((await slots.count()) >= 2) {
      const first = (await slots.nth(0).boundingBox())!;
      const second = (await slots.nth(1).boundingBox())!;
      expect(Math.abs(first.y - second.y) < 2 ? 2 : 1, `${width}px`).toBe(across);
    }
    // Urgent delivery off again, as in the seed data.
    await putSettings(page.request, { urgentEnabled: false });
    await page.context().close();
  }
});

import { expect, test, type Page } from '@playwright/test';
import { ORDER_TUTORIAL_SEEN_KEY, orderTutorialVideoId, youtubeEmbedUrl } from '../lib/order-tutorial';
import { contrastProblems, fitsWidth, resetData } from './support';

// The "How to Place an Order" page and the popup that points first-time visitors to it. Every test
// here starts as a first-time visitor (the other files start with the popup already shown, see
// playwright.config.ts). The player and the popup need a tutorial video (lib/order-tutorial.ts);
// while none is set, the page's fallback is checked instead.
test.beforeAll(resetData);
test.use({ storageState: { cookies: [], origins: [] } });

const VIDEO_ID = orderTutorialVideoId();
const POPUP_TITLE = 'New Here? Learn How to Place an Order!';
/** Longer than the popup's one-second delay. */
const PAST_OPEN_DELAY = 2_000;

const popup = (page: Page) => page.getByRole('dialog', { name: POPUP_TITLE });
const player = (page: Page) => page.locator('main iframe');
const shownFlag = (page: Page) => page.evaluate((key) => localStorage.getItem(key), ORDER_TUTORIAL_SEEN_KEY);
const markShown = (page: Page) => page.addInitScript((key) => localStorage.setItem(key, '1'), ORDER_TUTORIAL_SEEN_KEY);

/** No popup, after waiting longer than it takes to open. */
async function expectNoPopup(page: Page) {
  await page.waitForTimeout(PAST_OPEN_DELAY);
  await expect(popup(page)).toHaveCount(0);
}

/** The popup, opened and done animating. */
async function openedPopup(page: Page) {
  await expect(popup(page)).toBeVisible();
  await expect(popup(page)).toHaveAttribute('data-state', 'open');
  await page.waitForTimeout(300);
  return popup(page);
}

let playerRequests = 0;
test.beforeEach(async ({ page }) => {
  // YouTube's player, answered locally so tests never reach the network.
  playerRequests = 0;
  await page.route('https://www.youtube-nocookie.com/**', (route) => {
    playerRequests += 1;
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Player</title>' });
  });
});

test('the page explains ordering in four steps, at desktop and phone widths', async ({ page }) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/how-to-order');
    await expect(page.getByRole('heading', { level: 1, name: 'How to Place an Order' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Ordering in four steps' })).toBeVisible();
    await expect(page.getByRole('list').filter({ hasText: 'Find your products' }).getByRole('listitem')).toHaveCount(4);
    await expect(page.locator('main').getByRole('link', { name: 'Start shopping' })).toHaveAttribute('href', '/products');
    expect(await fitsWidth(page), `${width}px`).toBe(true);
  }
  await expect(page).toHaveTitle(/^How to Place an Order/);
});

test('the utility bar, the footer and the phone menu link to it', async ({ page }) => {
  await markShown(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/products');
  await page.getByRole('navigation', { name: 'Store' }).getByRole('link', { name: 'How to order' }).click();
  await expect(page).toHaveURL('/how-to-order');

  await page.goto('/products');
  await page.getByRole('navigation', { name: 'Help' }).getByRole('link', { name: 'How to order' }).click();
  await expect(page).toHaveURL('/how-to-order');

  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/products');
  await page.getByRole('button', { name: 'Toggle menu' }).click();
  await page.getByRole('navigation', { name: 'Mobile' }).getByRole('link', { name: 'How to order' }).click();
  await expect(page).toHaveURL('/how-to-order');
});

test('dark mode: the page is readable', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/how-to-order');
    await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(true);
    expect(await contrastProblems(page), `${width}px`).toEqual([]);
    await page.screenshot({ path: test.info().outputPath(`how-to-order-dark-${width}.png`), fullPage: true });
  }
});

test.describe('with no tutorial video set', () => {
  test.skip(VIDEO_ID !== null, 'a tutorial video is set');

  test('the page says the video is coming soon, and no popup points to it', async ({ page }) => {
    await page.goto('/how-to-order');
    await expect(page.getByText('The video is coming soon')).toBeVisible();
    await expect(player(page)).toHaveCount(0);

    await page.goto('/');
    await expectNoPopup(page);
    expect(await shownFlag(page)).toBeNull();
  });
});

test.describe('with a tutorial video set', () => {
  test.skip(VIDEO_ID === null, 'no tutorial video set in lib/order-tutorial.ts');

  test("the page plays it in YouTube's privacy-enhanced player, 16:9, never on its own", async ({ page }) => {
    for (const width of [1280, 768, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/how-to-order');
      await expect(player(page)).toHaveAttribute('src', youtubeEmbedUrl(VIDEO_ID!));
      await expect(player(page)).toHaveAttribute('title', /How to place an order/);
      expect(await player(page).getAttribute('allow')).not.toContain('autoplay');
      const box = (await player(page).boundingBox())!;
      expect(Math.abs(box.width / box.height - 16 / 9), `${width}px`).toBeLessThan(0.02);
      expect(await fitsWidth(page), `${width}px`).toBe(true);
    }
    // The page's Content-Security-Policy lets the player load.
    await expect.poll(() => playerRequests).toBeGreaterThan(0);
    await expect(page.getByText('The video is coming soon')).toHaveCount(0);
  });

  test('a first-time visitor sees the popup once; its X closes it for good, and shopping carries on', async ({ page }) => {
    await page.goto('/');
    const dialog = await openedPopup(page);
    await expect(dialog).toContainText('browse products, add items to your cart, select your delivery location and place your order');
    expect(await shownFlag(page)).toBe('1');
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(popup(page)).toHaveCount(0);

    await page.getByRole('button', { name: 'Add Blue Ball Pen to cart' }).first().click();
    await expect(page.getByRole('link', { name: /^Cart, 1 item/ })).toBeVisible();

    await page.reload();
    await expectNoPopup(page);
    await page.goto('/products');
    await expectNoPopup(page);
  });

  test('a click outside, Escape or Not now close it too', async ({ page }) => {
    const forget = () => page.evaluate((key) => localStorage.removeItem(key), ORDER_TUTORIAL_SEEN_KEY);

    await page.goto('/products');
    await openedPopup(page);
    await page.mouse.click(8, 8);
    await expect(popup(page)).toHaveCount(0);

    await forget();
    await page.goto('/contact');
    await openedPopup(page);
    await page.keyboard.press('Escape');
    await expect(popup(page)).toHaveCount(0);

    await forget();
    await page.goto('/');
    await (await openedPopup(page)).getByRole('button', { name: 'Not now' }).click();
    await expect(popup(page)).toHaveCount(0);
    await expectNoPopup(page);
  });

  test('Watch Tutorial opens the tutorial page, and the popup does not come back', async ({ page }) => {
    await page.goto('/categories/stationery');
    await (await openedPopup(page)).getByRole('link', { name: 'Watch Tutorial' }).click();
    await expect(page).toHaveURL('/how-to-order');
    await expect(popup(page)).toHaveCount(0);
    await expect(player(page)).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL('/categories/stationery');
    await expectNoPopup(page);
    await page.goto('/products/blue-ball-pen');
    await expectNoPopup(page);
  });

  test('never over the cart, checkout, login, registration or the tutorial page', async ({ page }) => {
    for (const path of ['/cart', '/checkout', '/login', '/register', '/how-to-order']) {
      await page.goto(path);
      await expectNoPopup(page);
    }
    expect(await shownFlag(page)).toBeNull();
    // The first browsing page still gets it.
    await page.goto('/');
    await openedPopup(page);
  });

  test('a browser that refuses storage never sees it', async ({ page }) => {
    await page.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      };
    });
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Add Blue Ball Pen to cart' }).first()).toBeVisible();
    await expectNoPopup(page);
    await page.goto('/products');
    await expectNoPopup(page);
  });

  test('a browser with storage switched off never sees it', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('Access is denied for this document.', 'SecurityError');
        },
      });
    });
    await page.goto('/how-to-order');
    await expect(page.getByRole('heading', { level: 1, name: 'How to Place an Order' })).toBeVisible();
    await page.goto('/');
    await expectNoPopup(page);
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`the popup fits a phone and reads well (${colorScheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        await page.evaluate((key) => localStorage.removeItem(key), ORDER_TUTORIAL_SEEN_KEY).catch(() => {});
        await page.goto('/');
        const dialog = await openedPopup(page);
        const box = (await dialog.boundingBox())!;
        expect(box.x, `${width}px`).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, `${width}px`).toBeLessThanOrEqual(width);
        expect(box.y + box.height, `${width}px`).toBeLessThanOrEqual(800);
        await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeInViewport();
        await expect(dialog.getByRole('link', { name: 'Watch Tutorial' })).toBeInViewport();
        expect(await contrastProblems(page), `${colorScheme} ${width}px`).toEqual([]);
        await page.screenshot({ path: test.info().outputPath(`popup-${colorScheme}-${width}.png`) });
      }
    });
  }
});

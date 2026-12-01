import { crc32, deflateSync } from 'node:zlib';
import { expect, type APIRequestContext, type Page } from '@playwright/test';

// Talks to the control server of scripts/parity/serve.ts and holds the seeded accounts
// (supabase/seed.sql; passwords in scripts/dev/accounts.ts).
const CONTROL_URL = process.env.E2E_CONTROL_URL ?? 'http://127.0.0.1:4012';

export const ACCOUNTS = {
  ali: { email: 'ali@example.com', phone: '03001234567', password: 'password123', name: 'Ali Customer' },
  sara: { email: 'sara@example.com', phone: '03007654321', password: 'password456', name: 'Sara Customer' },
  admin: { username: 'superadmin', password: 'superadmin123' },
  stockManager: { username: 'stockmanager', password: 'stockmanager123' },
  superAdmin: { username: 'owner', password: 'owner12345' },
} as const;

/**
 * The test stack's courier city list: this file's own stub, never in the seed or the app. The app's
 * cities come only from Leopards' answer; on the test stack the mock courier (COURIER_PROVIDER=mock) is
 * given these by the control server (as "Update Leopards cities" would save them), and they go again at
 * the next reset, after the run (e2e/global-teardown.ts) and when the stack stops. Sahiwal (the shop's
 * origin) and Lahore match the mock courier's own ids; Okara is a city it refuses when booked; Chiniot is
 * listed by the courier but not for delivery.
 */
export const TEST_CITIES = [
  { id: '1', name: 'Sahiwal' },
  { id: '2', name: 'Lahore' },
  { id: '7', name: 'Okara' },
  { id: '8', name: 'Chiniot', allowAsDestination: false },
] as const;

/** Gives the test stack's courier exactly `cities` (TEST_CITIES by default). */
export async function giveTestCities(cities: readonly { id: string; name: string; allowAsDestination?: boolean }[] = TEST_CITIES): Promise<void> {
  const response = await fetch(`${CONTROL_URL}/courier-cities`, { method: 'POST', body: JSON.stringify({ cities }) });
  expect(response.ok, `setting the test cities failed: ${await response.text()}`).toBe(true);
}

/** No courier cities at all: checkout offers pickup only. */
export async function clearTestCities(): Promise<void> {
  const response = await fetch(`${CONTROL_URL}/courier-cities/clear`, { method: 'POST' });
  expect(response.ok, `clearing the test cities failed: ${await response.text()}`).toBe(true);
}

/** Back to the seed data with the test cities (TEST_CITIES), and forget captured emails. */
export async function resetData(): Promise<void> {
  const response = await fetch(`${CONTROL_URL}/reset`, { method: 'POST' });
  expect(response.ok, `reset failed: ${await response.text()}`).toBe(true);
  await giveTestCities();
}

/** Saves an address for customer `userId` as addresses were saved before cities: "Old home", without a city. */
export async function addressWithoutCity(userId: number): Promise<void> {
  const response = await fetch(`${CONTROL_URL}/addresses/without-city`, { method: 'POST', body: JSON.stringify({ userId }) });
  expect(response.ok, `adding the address failed: ${await response.text()}`).toBe(true);
}

/** Makes `names` the shop's only live categories, in that order, until the next resetData(). */
export async function showOnlyCategories(names: string[]): Promise<void> {
  const response = await fetch(`${CONTROL_URL}/categories`, { method: 'POST', body: JSON.stringify({ names }) });
  expect(response.ok, `setting the categories failed: ${await response.text()}`).toBe(true);
}

/** Makes the shop sell exactly `count` brands, "Brand 001" (the most products) on, until the next resetData(). */
export async function showBrands(count: number): Promise<void> {
  const response = await fetch(`${CONTROL_URL}/brands`, { method: 'POST', body: JSON.stringify({ count }) });
  expect(response.ok, `setting the brands failed: ${await response.text()}`).toBe(true);
}

export async function capturedEmails(): Promise<{ to: string[] | string; subject?: string; replyTo?: string; html?: string }[]> {
  const response = await fetch(`${CONTROL_URL}/emails`);
  return response.json();
}

/** Every image the Cloudinary mock stored and deleted since the stack started. */
export async function cloudinaryCalls(): Promise<{ action: 'upload' | 'destroy'; publicId: string; source?: string }[]> {
  const response = await fetch(`${CONTROL_URL}/cloudinary`);
  return response.json();
}

/** Makes the Cloudinary mock refuse to delete images (until turned off, or the next reset). */
export async function failCloudinaryDestroy(on: boolean): Promise<void> {
  const response = await fetch(`${CONTROL_URL}/cloudinary/fail`, { method: 'POST', body: JSON.stringify({ destroy: on }) });
  expect(response.ok, `cloudinary switch failed: ${await response.text()}`).toBe(true);
}

export async function loginCustomer(page: Page, login: string, password: string, redirect?: string): Promise<void> {
  await page.goto(redirect ? `/login?redirect=${encodeURIComponent(redirect)}` : '/login');
  await page.getByPlaceholder('your@email.com or 0300xxxxxxx').fill(login);
  await page.getByPlaceholder('••••••••').fill(password);
  await page.locator('form').getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(redirect ?? '/products');
}

export async function loginAdmin(page: Page, username: string, password: string): Promise<void> {
  await page.goto('/admin/login');
  await page.getByPlaceholder('admin').fill(username);
  await page.getByPlaceholder('••••••••').fill(password);
  await page.locator('form').getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL('/admin/dashboard');
}

/** axe-core's color-contrast check on the page as it is now: one line per failing element. */
export async function contrastProblems(page: Page): Promise<string[]> {
  await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });
  const violations = await page.evaluate(async () => {
    const axe = (
      window as unknown as {
        axe: { run: (context: Document, options: object) => Promise<{ violations: { nodes: { target: string[]; failureSummary?: string }[] }[] }> };
      }
    ).axe;
    const result = await axe.run(document, { runOnly: { type: 'rule', values: ['color-contrast'] } });
    return result.violations.flatMap((violation) => violation.nodes.map((node) => `${node.target.join(' ')}: ${node.failureSummary ?? ''}`));
  });
  return violations;
}

/**
 * Whether the page fits the viewport's width (no sideways scrolling). Against the layout width
 * (`clientWidth`): on an emulated phone, `innerWidth` grows with content that sticks out.
 */
export async function fitsWidth(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
}

/** Visible elements that stick out of the page sideways, outside any box that scrolls or clips them (at most 5). */
export async function overflowing(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const clipped = (element: Element) => {
      for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
        if (getComputedStyle(parent).overflowX !== 'visible') return true;
      }
      return false;
    };
    return [...document.querySelectorAll('body *')]
      .filter((element) => {
        const box = element.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && (box.right > width + 1 || box.left < -1) && !clipped(element);
      })
      .slice(0, 5)
      .map((element) => `${element.tagName.toLowerCase()}.${(element.getAttribute('class') ?? '').split(' ').slice(0, 4).join('.')}`);
  });
}

/**
 * Picks a category in a searchable category picker (components/admin/category-picker.tsx): opens it,
 * types the name and clicks the match. The product form's closes; the export's stays open, so Esc.
 */
export async function chooseCategory(page: Page, name: string, picker = '#category'): Promise<void> {
  await page.locator(picker).click();
  await page.getByRole('combobox', { name: 'Search categories' }).fill(name);
  await page.getByRole('option', { name, exact: true }).click();
  if (await page.getByRole('combobox', { name: 'Search categories' }).isVisible()) await page.keyboard.press('Escape');
}

export async function adminToken(request: APIRequestContext): Promise<string> {
  const response = await request.post('/api/admin/login', { data: { username: ACCOUNTS.admin.username, password: ACCOUNTS.admin.password } });
  expect(response.ok()).toBe(true);
  return ((await response.json()) as { token: string }).token;
}

/** PUT /api/settings as an admin (the free-delivery amount and the minimum order). */
export async function putSettings(request: APIRequestContext, settings: Record<string, unknown>): Promise<void> {
  const response = await request.put('/api/settings', { headers: { Authorization: `Bearer ${await adminToken(request)}` }, data: settings });
  expect(response.ok(), await response.text()).toBe(true);
}

/** The courier's rate card (lib/courier-rate-card.ts), as GET /api/admin/delivery-charges answers it. */
export type RateCard = Record<'express' | 'economy' | 'overland', Record<string, unknown> & { slabs: { upToGrams: number; local: number; other: number }[] }>;

/** The contract's rate card (Appendix B), as the seed data has it (20261125000002). */
export const CONTRACT_RATES: RateCard = {
  express: {
    zoned: true,
    slabs: [
      { upToGrams: 250, local: 100, other: 150 },
      { upToGrams: 500, local: 100, other: 160 },
      { upToGrams: 1000, local: 120, other: 180 },
    ],
    extraStepGrams: 1000,
    extraLocal: 60,
    extraOther: 100,
    fuelPercent: 15,
    gstPercent: 16,
  },
  economy: {
    zoned: false,
    slabs: [{ upToGrams: 5000, local: 400, other: 400 }],
    extraStepGrams: 1000,
    extraLocal: 80,
    extraOther: 80,
    fuelPercent: 15,
    gstPercent: 16,
  },
  overland: {
    zoned: false,
    slabs: [{ upToGrams: 10000, local: 500, other: 500 }],
    extraStepGrams: 1000,
    extraLocal: 50,
    extraOther: 50,
    fuelPercent: 15,
    gstPercent: 16,
  },
};

/** PUT /api/admin/delivery-charges as an admin: the rate card, origin city, default weight and free-delivery amount. */
export async function putDeliveryCharges(
  request: APIRequestContext,
  {
    rateCard = CONTRACT_RATES,
    originCity = 'Sahiwal',
    defaultWeightGrams = 500,
    freeDeliveryThreshold = 4000,
  }: Partial<{
    rateCard: RateCard;
    originCity: string;
    defaultWeightGrams: number;
    freeDeliveryThreshold: number;
  }> = {},
): Promise<void> {
  const response = await request.put('/api/admin/delivery-charges', {
    headers: { Authorization: `Bearer ${await adminToken(request)}` },
    data: { rateCard, originCity, defaultWeightGrams, freeDeliveryThreshold },
  });
  expect(response.ok(), await response.text()).toBe(true);
}

/**
 * Every delivery costs `charge`, whatever its weight and city (the control server writes a one-slab rate
 * card, no fuel, no GST), until the next resetData(). For the tests written around a fixed charge (₨89
 * before courier delivery). Free delivery from ₨4,000 stays as seeded.
 */
export async function flatRateCard(charge = 89): Promise<void> {
  const response = await fetch(`${CONTROL_URL}/delivery/flat`, { method: 'POST', body: JSON.stringify({ charge }) });
  expect(response.ok, `the flat rate card failed: ${await response.text()}`).toBe(true);
}

/** A shipping address for an order sent to /api/orders: a delivery to Sahiwal (or `city`). */
export const deliveryTo = (address: Record<string, unknown>, city = 'Sahiwal') => ({ ...address, city });

/**
 * Picks a city in the City field (components/ink/city-picker.tsx): opens it, types the name and clicks
 * the match. `picker`: the field's id (#city at checkout and on the manual order page).
 */
export async function chooseCity(page: Page, name: string, picker = '#city'): Promise<void> {
  await page.locator(picker).click();
  await page.getByRole('combobox', { name: 'Search cities' }).fill(name);
  await page
    .getByRole('option', { name: new RegExp(`^${name}\\b`) })
    .first()
    .click();
}

/** PUT /api/admin/schedule as an admin: delivery times, the order cutoff, days off (any part). */
export async function putSchedule(request: APIRequestContext, schedule: Record<string, unknown>): Promise<void> {
  const response = await request.put('/api/admin/schedule', { headers: { Authorization: `Bearer ${await adminToken(request)}` }, data: schedule });
  expect(response.ok(), await response.text()).toBe(true);
}

/** The shop's today ("YYYY-MM-DD", Sahiwal time) and what customers are offered now (GET /api/ordering). */
export async function ordering(
  request: APIRequestContext,
): Promise<{ open: boolean; today: string; message: string | null; options: { id: string; dateLabel: string; label: string }[] }> {
  const response = await request.get('/api/ordering');
  expect(response.ok()).toBe(true);
  return response.json();
}

const SEED_PHOTOS = /^https:\/\/(res\.cloudinary\.com\/parity\/|cdn\.example\.com\/)/;

/**
 * Collects the page's console errors and warnings and its uncaught exceptions (hydration mismatches
 * among them), as "<path>: <message>". Leaves out the seed data's made-up photo URLs, a not-found
 * page's own 404, and other sites' frames.
 */
export function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() !== 'error' && message.type() !== 'warning') return;
    const source = message.location().url;
    if (message.text().startsWith('Failed to load resource') && (SEED_PHOTOS.test(source) || source === page.url())) return;
    // Other sites' frames (the tutorial's YouTube player) log their own, and headless Chrome, with no
    // GPU, reports the player's WebGPU request: neither is the site's.
    if (source && new URL(source).origin !== new URL(page.url()).origin) return;
    if (message.text() === 'Failed to create WebGPU Context Provider') return;
    // Playwright's own note where it blocks the service worker (playwright.config.ts), not the site's.
    if (message.text() === 'Service Worker registration blocked by Playwright') return;
    problems.push(`${new URL(page.url()).pathname}: ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`${new URL(page.url()).pathname}: ${error.message}`));
  return problems;
}

/**
 * A plain grey PNG of a photo's size, to answer for product photos (the seed's Cloudinary account
 * doesn't exist). Not 1×1: a photo picked from a srcset (`… 320w`) at that size has a natural width
 * under one pixel, which reads as 0, and ProductImage takes it for a broken photo.
 */
export function photoPng(size = 640): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(4);
    head.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([head, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 0, 0, 0, 0], 8); // 8-bit greyscale
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size, 0xcc)]);
  const pixels = deflateSync(Buffer.concat(Array.from({ length: size }, () => row)));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', pixels),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

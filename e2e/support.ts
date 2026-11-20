import { readFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import path from 'node:path';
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

/** Back to the seed data, and forget captured emails. */
export async function resetData(): Promise<void> {
  const response = await fetch(`${CONTROL_URL}/reset`, { method: 'POST' });
  expect(response.ok, `reset failed: ${await response.text()}`).toBe(true);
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

const FAKE_GOOGLE_MAPS = readFileSync(path.join(__dirname, 'fake-google-maps.js'), 'utf8');

/**
 * Answers the Google Maps JavaScript API with a stand-in (e2e/fake-google-maps.js), so map tests run
 * offline: zoom buttons, taps, a draggable pin and the delivery area behave as on Google's map. With
 * `authFailure`, the stand-in then reports the key refused (gm_authFailure), as Google does.
 */
export async function stubGoogleMaps(page: Page, { authFailure = false }: { authFailure?: boolean } = {}): Promise<void> {
  if (authFailure) await page.addInitScript(() => Object.assign(window, { __fakeGoogleMapsAuthFailure: true }));
  await page.route('https://maps.googleapis.com/maps/api/js**', (route) => route.fulfill({ contentType: 'text/javascript', body: FAKE_GOOGLE_MAPS }));
}

/** The Google Maps script can't be reached (offline, blocked by an extension or a network). */
export async function blockGoogleMaps(page: Page): Promise<void> {
  await page.route('https://maps.googleapis.com/**', (route) => route.abort('blockedbyclient'));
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

// The test stack's road distances (scripts/parity/lib/mock-routes.ts, standing in for Google Routes)
// are the straight line × 1.3.
/** The shop's map pin (lib/store-contact.ts) as the server stores it (6 decimals). */
export const SHOP = { lat: 30.651159, lng: 73.1114 } as const;
/** 3.0 km north of the shop in a straight line: 3.9 km by road, ₨98 at ₨25/km. */
export const NEAR = { lat: 30.67814, lng: 73.1114 } as const;
/** 8.8 km in a straight line but 11.4 km by road: outside a 9 km area by road only. */
export const ROAD_FAR = { lat: 30.73, lng: 73.1114 } as const;
/** 13.3 km in a straight line: outside a 9 km area without asking for a road distance. */
export const FAR = { lat: 30.771159, lng: 73.1114 } as const;
/** The mock routes answer 500 for this pin. */
export const ROUTE_FAILS = { lat: 30.7, lng: 73.1114 } as const;
/** The mock routes find no route to this pin. */
export const NO_ROAD = { lat: 30.69, lng: 73.1114 } as const;
export const DISTANCE_RULE = { deliveryRatePerKm: 25, deliveryMinCharge: 70, deliveryMaxKm: 9 } as const;

/** PUT /api/settings as an admin (any subset of the delivery settings). */
export async function putSettings(request: APIRequestContext, settings: Record<string, unknown>): Promise<void> {
  const response = await request.put('/api/settings', { headers: { Authorization: `Bearer ${await adminToken(request)}` }, data: settings });
  expect(response.ok(), await response.text()).toBe(true);
}

export async function priceByDistance(request: APIRequestContext, storeLocation: { lat: number; lng: number } = SHOP): Promise<void> {
  await putSettings(request, { deliveryPricing: 'distance', storeLocation, ...DISTANCE_RULE });
}

/** Urgent delivery offered, at ₨250 (it is off in the seed data). */
export const URGENT = { urgentEnabled: true, urgentCharge: 250 } as const;

/** At checkout: urgent delivery, which shows the delivery time slots. */
export async function chooseUrgent(page: Page): Promise<void> {
  await page.getByRole('radio', { name: /Urgent delivery/ }).check();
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

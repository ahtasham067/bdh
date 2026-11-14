import { expect, test } from '@playwright/test';
import { ACCOUNTS, adminToken, contrastProblems, fitsWidth, loginAdmin, resetData } from './support';

// Store → Store hours: the admin sets when the shop is open (one timetable for all outlets), and the
// visit cards, the product page, the contact page, the FAQ and the structured data show it. Stock
// managers can't change it; bad hours are refused with every problem listed.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);
test.afterAll(resetData);

const week = (ranges: (day: number) => { open: string; close: string }[]) => [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, ranges: ranges(day) }));

test('the admin closes Sunday and opens later on weekdays; every page shows it', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/store-hours');
  await expect(page.getByRole('heading', { name: 'Store hours' })).toBeVisible();
  // The defaults: Friday has a break.
  await expect(page.getByLabel('Opens (after the break)').first()).toHaveValue('15:00');

  await page.getByRole('checkbox', { name: /^Sunday/ }).uncheck();
  for (const day of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Saturday']) {
    await page.locator(`#hours-${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].indexOf(day)}-0-open`).fill('10:00');
  }
  await page.getByRole('button', { name: 'Remove the break on Friday' }).click();
  await page.locator('#hours-5-0-open').fill('10:00');
  await expect(page.getByRole('region', { name: 'What customers see' })).toContainText('Monday to Saturday');
  await page.getByRole('button', { name: 'Save store hours' }).click();
  await expect(page.getByText('Saved. The website shows these hours now.')).toBeVisible();
  expect(await fitsWidth(page)).toBe(true);

  await page.goto('/');
  const hours = page.locator('main').getByRole('heading', { name: 'Store hours' }).locator('..');
  await expect(hours).toContainText('Monday to Saturday');
  await expect(hours).toContainText('10:00 AM – 9:00 PM');
  await expect(hours).toContainText('Sunday');
  await expect(hours).toContainText('Closed');
  await expect(hours).not.toContainText('Closed on Friday');

  await page.goto('/contact');
  await expect(page.locator('main')).toContainText('Monday to Saturday');
  const schema = await page.locator('script[type="application/ld+json"]').allTextContents();
  const store = schema.map((text) => JSON.parse(text)).flat().find((entry) => entry['@type'] === 'Store');
  expect(store.openingHoursSpecification).toEqual([
    { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], opens: '10:00', closes: '21:00' },
  ]);

  await page.goto('/products/marker-set');
  await expect(page.locator('main')).toContainText('Monday to Saturday');

  await page.goto('/faq');
  await expect(page.locator('main')).toContainText('Monday to Saturday, 10:00 AM – 9:00 PM. Sunday, Closed.');
});

test('bad hours are refused with every problem; stock managers may not change them', async ({ request }) => {
  const admin = { Authorization: `Bearer ${await adminToken(request)}` };
  const bad = week((day) => (day === 1 ? [{ open: '12:00', close: '09:00' }] : day === 2 ? [{ open: '', close: '' }] : [{ open: '08:00', close: '20:00' }]));
  const refused = await request.put('/api/store-hours', { headers: admin, data: { storeHours: bad } });
  expect(refused.status()).toBe(422);
  expect((await refused.json()).errors).toEqual([
    'Monday: the closing time must be after the opening time.',
    'Tuesday: enter the opening and closing time.',
  ]);

  const login = await request.post('/api/admin/login', { data: { username: ACCOUNTS.stockManager.username, password: ACCOUNTS.stockManager.password } });
  const token = ((await login.json()) as { token: string }).token;
  const forbidden = await request.put('/api/store-hours', { headers: { Authorization: `Bearer ${token}` }, data: { storeHours: week(() => []) } });
  expect(forbidden.status()).toBe(403);
  const anonymous = await request.put('/api/store-hours', { data: { storeHours: week(() => []) } });
  expect(anonymous.status()).toBe(401);
  // Anyone may read them.
  expect((await (await request.get('/api/store-hours')).json()).storeHours).toHaveLength(7);
});

test('the store hours page is readable on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/store-hours');
  await expect(page.getByRole('button', { name: 'Save store hours' })).toBeVisible();
  expect(await fitsWidth(page)).toBe(true);
  expect(await contrastProblems(page)).toEqual([]);
});

import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, capturedEmails, loginCustomer, resetData } from './support';

// Inventory A7 (sessions: refresh before expiry, a rejected session sends the user to log in again)
// and P1 (the contact form, which emails the shop through Resend).
test.beforeAll(resetData);

type StoredSession = { token: string; refreshToken: string; expiresAt: number };

const readSession = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('userAuth') ?? 'null') as StoredSession | null);

async function patchSession(page: Page, patch: Partial<StoredSession>): Promise<void> {
  await page.evaluate((changes) => {
    const session = JSON.parse(localStorage.getItem('userAuth') ?? '{}');
    localStorage.setItem('userAuth', JSON.stringify({ ...session, ...changes }));
  }, patch);
}

test('an access token about to expire is refreshed without logging the customer out', async ({ page }) => {
  await loginCustomer(page, ACCOUNTS.ali.email, ACCOUNTS.ali.password);
  const before = await readSession(page);
  expect(before?.refreshToken, 'login stores a refresh token').toBeTruthy();

  // As if the hour were up: the next logged-in request refreshes the token first.
  await patchSession(page, { expiresAt: Math.floor(Date.now() / 1000) - 10 });
  const refresh = page.waitForResponse((response) => response.url().endsWith('/api/auth/refresh'));
  await page.goto('/orders');
  expect((await refresh).status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'My Orders' })).toBeVisible();
  await expect(page.locator('main')).toContainText('Order #12');

  const after = await readSession(page);
  expect(after?.refreshToken).not.toBe(before?.refreshToken);
  expect(after?.expiresAt).toBeGreaterThan(Date.now() / 1000 + 3000);
});

test('a rejected session is cleared and the customer sent to log in, then back', async ({ page }) => {
  await loginCustomer(page, ACCOUNTS.sara.email, ACCOUNTS.sara.password);
  await patchSession(page, { token: 'not-a-valid-token' });

  await page.goto('/orders');
  await expect(page).toHaveURL('/login?redirect=%2Forders');
  expect(await readSession(page)).toBeNull();

  await loginCustomer(page, ACCOUNTS.sara.email, ACCOUNTS.sara.password, '/orders');
  await expect(page.getByRole('heading', { name: 'My Orders' })).toBeVisible();
});

test('the contact form emails the message to the shop', async ({ page }) => {
  await page.goto('/contact');
  await page.getByPlaceholder('Your name').fill('E2E Visitor');
  await page.getByPlaceholder('your.email@example.com').fill('visitor@example.com');
  await page.getByPlaceholder('What is this regarding?').fill('Bulk order');
  await page.getByPlaceholder('Your message...').fill('Do you deliver <b>100</b> notebooks?');
  await page.getByRole('button', { name: 'Send Message' }).click();
  await expect(page.getByText('Your message has been sent successfully!')).toBeVisible();

  const email = (await capturedEmails()).find((sent) => sent.subject === 'Contact Form: Bulk order');
  expect(email, 'email sent to Resend').toBeTruthy();
  // CONTACT_EMAIL_TO of the test stack (scripts/parity/lib/stack.ts).
  expect(email?.to).toBe('shop@example.com');
  expect(email?.replyTo).toBe('visitor@example.com');
  expect(email?.html).toContain('Do you deliver &lt;b&gt;100&lt;/b&gt; notebooks?');
});

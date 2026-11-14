import { expect, test } from '@playwright/test';
import { ACCOUNTS, capturedEmails, loginCustomer, resetData } from './support';

// Inventory A1–A7: registration, login by email and phone, logout, and passwords.
test.beforeAll(resetData);

test('register, then log out from the header', async ({ page }) => {
  await page.goto('/register');
  await page.getByPlaceholder('Your Name').fill('E2E Customer');
  await page.getByPlaceholder('your@email.com').fill('e2e.customer@example.com');
  await page.getByPlaceholder('0300xxxxxxx').fill('03335550000');
  await page.getByPlaceholder('Your delivery address').fill('1 E2E Road');
  await page.getByPlaceholder('••••••••').nth(0).fill('secret123');
  await page.getByPlaceholder('••••••••').nth(1).fill('secret123');
  await page.getByRole('button', { name: 'Create Account' }).click();
  await expect(page).toHaveURL('/products');

  await page.getByRole('button', { name: 'Account' }).click();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('link', { name: 'Log in' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('userAuth'))).toBeNull();
});

test('duplicate registration shows the validation message', async ({ page }) => {
  await page.goto('/register');
  await page.getByPlaceholder('Your Name').fill('Ali Again');
  await page.getByPlaceholder('your@email.com').fill(ACCOUNTS.ali.email);
  await page.getByPlaceholder('0300xxxxxxx').fill('03335550001');
  await page.getByPlaceholder('Your delivery address').fill('Somewhere');
  await page.getByPlaceholder('••••••••').nth(0).fill('secret123');
  await page.getByPlaceholder('••••••••').nth(1).fill('secret123');
  await page.getByRole('button', { name: 'Create Account' }).click();
  await expect(page.getByText(/Email has already been taken/)).toBeVisible();
});

test('login by phone number; wrong password is rejected', async ({ page }) => {
  await page.goto('/login');
  await page.getByPlaceholder('your@email.com or 0300xxxxxxx').fill(ACCOUNTS.sara.phone);
  await page.getByPlaceholder('••••••••').fill('wrong-password');
  await page.locator('form').getByRole('button', { name: 'Log in' }).click();
  await expect(page.locator('form').locator('..')).toContainText(/invalid/i);

  await loginCustomer(page, ACCOUNTS.sara.phone, ACCOUNTS.sara.password);
  await expect(page.getByRole('button', { name: 'Account' })).toBeVisible();
});

test('change password, then log in with the new one', async ({ page }) => {
  await loginCustomer(page, ACCOUNTS.ali.email, ACCOUNTS.ali.password);
  await page.goto('/change-password');
  await page.getByPlaceholder('Current password').fill(ACCOUNTS.ali.password);
  await page.getByPlaceholder('New password', { exact: true }).fill('newpass123');
  await page.getByPlaceholder('Confirm new password').fill('newpass123');
  await page.getByRole('button', { name: 'Change Password' }).click();
  await expect(page.getByText('Password updated successfully')).toBeVisible();

  // The session that changed the password keeps working.
  await page.goto('/orders');
  await expect(page.getByRole('heading', { name: 'My Orders' })).toBeVisible();

  await page.evaluate(() => localStorage.clear());
  await loginCustomer(page, ACCOUNTS.ali.email, 'newpass123');
});

test('forgot password email resets the password once', async ({ page }) => {
  await page.goto('/forgot-password');
  await page.getByPlaceholder('you@example.com').fill(ACCOUNTS.sara.email);
  await page.getByRole('button', { name: 'Send Reset Instructions' }).click();
  await expect(page.getByText(/a reset link has been sent/)).toBeVisible();

  const email = (await capturedEmails()).find((e) => JSON.stringify(e.to).includes(ACCOUNTS.sara.email));
  const token = email?.html?.match(/reset-password\?token=([^"&<\s]+)/)?.[1];
  expect(token, 'reset link in the email').toBeTruthy();

  await page.goto(`/reset-password?token=${token}`);
  await page.getByPlaceholder('••••••••').nth(0).fill('resetpass1');
  await page.getByPlaceholder('••••••••').nth(1).fill('resetpass1');
  await page.getByRole('button', { name: 'Reset Password' }).click();
  await expect(page).toHaveURL('/login');
  await loginCustomer(page, ACCOUNTS.sara.email, 'resetpass1');

  // The link is single use.
  await page.goto(`/reset-password?token=${token}`);
  await page.getByPlaceholder('••••••••').nth(0).fill('another123');
  await page.getByPlaceholder('••••••••').nth(1).fill('another123');
  await page.getByRole('button', { name: 'Reset Password' }).click();
  await expect(page.getByText('This password reset link is invalid or has expired. Please request a new one.')).toBeVisible();
});

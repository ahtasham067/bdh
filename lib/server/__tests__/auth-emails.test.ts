import { adminAuthEmail, closedCustomerEmail, customerFallbackEmail } from '../auth-emails';

// The synthetic Supabase Auth addresses: admins', customers' fallbacks and closed accounts' placeholders
// (milestone M0c), all on the internal domain.
const saved = process.env.AUTH_INTERNAL_EMAIL_DOMAIN;
afterEach(() => {
  if (saved === undefined) delete process.env.AUTH_INTERNAL_EMAIL_DOMAIN;
  else process.env.AUTH_INTERNAL_EMAIL_DOMAIN = saved;
});

test('every synthetic address is on the internal domain, accounts.example.com unless set', () => {
  delete process.env.AUTH_INTERNAL_EMAIL_DOMAIN;
  expect(adminAuthEmail(3)).toBe('admin-3@accounts.example.com');
  expect(customerFallbackEmail(12)).toBe('customer-12@accounts.example.com');
  process.env.AUTH_INTERNAL_EMAIL_DOMAIN = 'auth.shop.test';
  expect(customerFallbackEmail(12)).toBe('customer-12@auth.shop.test');
});

test("a closed account's placeholder names the account and carries the random part, in the shape the database checks", () => {
  delete process.env.AUTH_INTERNAL_EMAIL_DOMAIN;
  const email = closedCustomerEmail(42, '0a1b2c3d4e5f');
  expect(email).toBe('disabled-42-0a1b2c3d4e5f@accounts.example.com');
  // close_customer_account refuses anything not like 'disabled-<id>-%@%'.
  expect(email.startsWith('disabled-42-')).toBe(true);
  expect(email).toMatch(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
});

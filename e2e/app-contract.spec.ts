import { expect, test, type APIRequestContext } from '@playwright/test';
import { ACCOUNTS, adminToken, resetData } from './support';

// The mobile app's contract groundwork (milestone M0a): GET /api/me, GET /api/app/config, the page-size
// cap of 100 without an admin token (lib/server/page-size.ts), and the X-App-* headers, which the proxy
// only logs. The test stack sets the iOS app variables and leaves Android's unset
// (scripts/parity/lib/stack.ts).
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function customerLogin(request: APIRequestContext) {
  const response = await request.post('/api/auth/user-login', { data: { emailOrPhone: ACCOUNTS.ali.email, password: ACCOUNTS.ali.password } });
  expect(response.status()).toBe(200);
  return (await response.json()) as { user: Record<string, unknown>; token: string };
}

const perPageOf = async (response: Awaited<ReturnType<APIRequestContext['get']>>) => {
  expect(response.status()).toBe(200);
  return ((await response.json()) as { pagination: { perPage: number } }).pagination.perPage;
};

test.describe('GET /api/me', () => {
  test("a customer's token answers the profile exactly as the login does", async ({ request }) => {
    const login = await customerLogin(request);
    const response = await request.get('/api/me', { headers: bearer(login.token) });
    expect(response.status()).toBe(200);
    const body = (await response.json()) as { user: Record<string, unknown> };
    expect(body).toEqual({ user: login.user });
    expect(Object.keys(body.user).sort()).toEqual(['address', 'email', 'id', 'name', 'phone_number']);
  });

  test("no token, a bad token or an admin's token: 401", async ({ request }) => {
    for (const headers of [{}, bearer('not-a-token'), bearer(await adminToken(request))]) {
      const response = await request.get('/api/me', { headers });
      expect(response.status()).toBe(401);
      expect(await response.json()).toEqual({ error: 'Unauthorized' });
    }
  });
});

test.describe('GET /api/app/config', () => {
  test("iOS: the versions, store page and message from the server's settings; push on (the stack's Expo mock)", async ({ request }) => {
    const response = await request.get('/api/app/config?platform=ios&version=1.0.0');
    expect(response.status()).toBe(200);
    const config = await response.json();
    expect(config).toMatchObject({
      minimumVersion: '1.0.0',
      latestVersion: '1.3.0',
      message: 'Please update the app to place an order.',
      storeUrl: 'https://apps.apple.com/app/id0000000000',
      flags: { push: true, onlinePayments: true, courierTracking: expect.any(Boolean) },
      contact: { phone: '0324 7888 628', whatsapp: 'https://wa.me/923247888628' },
    });
    const pages = {
      faq: '/faq',
      howToOrder: '/how-to-order',
      returnPolicy: '/return-policy',
      privacyPolicy: '/privacy-policy',
      accountDeletion: '/account/delete',
    };
    for (const [key, path] of Object.entries(pages)) {
      expect(config.pages[key]).toMatch(new RegExp(`^https?://[^/]+${path}$`));
    }
  });

  test('Android, with nothing set: no prompt and no store page', async ({ request }) => {
    const config = await (await request.get('/api/app/config?platform=android&version=2.0.1')).json();
    expect(config).not.toHaveProperty('minimumVersion');
    expect(config).not.toHaveProperty('latestVersion');
    expect(config).not.toHaveProperty('storeUrl');
    expect(config.flags.push).toBe(true);
  });

  test('a platform or version the app never sends: 422 with a message', async ({ request }) => {
    for (const query of ['', '?platform=windows&version=1.0.0', '?platform=ios', '?platform=ios&version=latest']) {
      const response = await request.get(`/api/app/config${query}`);
      expect(response.status()).toBe(422);
      expect(typeof (await response.json()).message).toBe('string');
    }
  });
});

test.describe('page size cap', () => {
  test('without an admin token, products and orders answer at most 100 per page', async ({ request }) => {
    expect(await perPageOf(await request.get('/api/products?perPage=1000'))).toBe(100);
    expect(await perPageOf(await request.get('/api/products?perPage=50'))).toBe(50);
    expect(await perPageOf(await request.get('/api/products?perPage=100&ids=1,2,3'))).toBe(100);
    const { token } = await customerLogin(request);
    expect(await perPageOf(await request.get('/api/products?perPage=1000', { headers: bearer(token) }))).toBe(100);
    expect(await perPageOf(await request.get('/api/orders?perPage=1000', { headers: bearer(token) }))).toBe(100);
    expect(await perPageOf(await request.get('/api/orders?perPage=10', { headers: bearer(token) }))).toBe(10);
  });

  test("an admin's token keeps the sizes the admin pages ask for", async ({ request }) => {
    const headers = bearer(await adminToken(request));
    expect(await perPageOf(await request.get('/api/products?perPage=1000&include_sizes=true&status=published', { headers }))).toBe(1000);
    expect(await perPageOf(await request.get('/api/orders?perPage=10000', { headers }))).toBe(10000);
  });
});

test("the app's headers change nothing in the answer", async ({ request }) => {
  const plain = await request.get('/api/products?perPage=5&sort=name');
  const fromApp = await request.get('/api/products?perPage=5&sort=name', { headers: { 'X-App-Platform': 'ios', 'X-App-Version': '1.0.0' } });
  expect(fromApp.status()).toBe(plain.status());
  expect(await fromApp.json()).toEqual(await plain.json());
  const odd = await request.get('/api/settings', { headers: { 'X-App-Platform': 'something else', 'X-App-Version': 'x' } });
  expect(odd.status()).toBe(200);
});

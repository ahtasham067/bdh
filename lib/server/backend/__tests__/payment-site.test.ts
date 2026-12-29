import { paymentSite } from '../controllers/payments';

// Where PayFast sends the customer and its notice back. No database here: only the address is worked out.
jest.mock('../data', () => ({
  db: () => {
    throw new Error('not used');
  },
  check: (result: { data: unknown }) => result.data,
}));

const ctx = (origin?: string) => ({ request: new Request('http://in-process/payments/start', { headers: origin ? { 'x-bdh-site-origin': origin } : {} }) });

describe('the PayFast return address', () => {
  const site = process.env.NEXT_PUBLIC_SITE_URL;
  beforeAll(() => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://www.shop.test';
  });
  afterAll(() => {
    process.env.NEXT_PUBLIC_SITE_URL = site;
  });

  test('is the site in production and locally, whatever the browser sends', () => {
    expect(paymentSite(ctx('https://evil.vercel.app'), { VERCEL_ENV: 'production' })).toBe('https://www.shop.test');
    expect(paymentSite(ctx('https://evil.vercel.app'), {})).toBe('https://www.shop.test');
  });

  test('on a Vercel Preview (the sandbox), the deployment the customer is on', () => {
    expect(paymentSite(ctx('https://bdh-git-fix-x-team.vercel.app'), { VERCEL_ENV: 'preview' })).toBe('https://bdh-git-fix-x-team.vercel.app');
    // Not a Vercel address: the deployment's own branch address, else its unique one.
    expect(paymentSite(ctx('https://attacker.example'), { VERCEL_ENV: 'preview', VERCEL_BRANCH_URL: 'bdh-git-b.vercel.app' })).toBe(
      'https://bdh-git-b.vercel.app',
    );
    expect(paymentSite(ctx('http://bdh.vercel.app'), { VERCEL_ENV: 'preview', VERCEL_URL: 'bdh-abc123.vercel.app' })).toBe('https://bdh-abc123.vercel.app');
    expect(paymentSite(ctx('https://x.vercel.app.attacker.example'), { VERCEL_ENV: 'preview' })).toBe('https://www.shop.test');
  });
});

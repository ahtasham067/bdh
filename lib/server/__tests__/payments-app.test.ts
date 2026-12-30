import { PayfastProvider, type PayfastConfig } from '../payments/payfast';
import {
  appPaymentLink,
  expiredLinkPage,
  FROM_APP,
  isAppOrder,
  LINK_MINUTES,
  openForm,
  openingPage,
  recordAppOrder,
  returnPage,
  sealForm,
} from '../payments/app';
import { supabaseAdmin } from '@/lib/server/supabase';

jest.mock('@/lib/server/supabase', () => ({ supabaseAdmin: jest.fn() }));

// Test values only: never a real merchant's.
const config = (overrides: Partial<PayfastConfig> = {}): PayfastConfig => ({
  mode: 'sandbox',
  merchantId: '102',
  securedKey: 'test-secured-key',
  merchantName: 'Test Shop',
  apiBase: 'https://ipguat.apps.net.pk',
  statusBase: 'https://ipguat.apps.net.pk:8443',
  ...overrides,
});
const provider = new PayfastProvider(config());
const FORM = {
  action: 'https://ipguat.apps.net.pk/Ecommerce/api/Transaction/PostTransaction',
  fields: { TOKEN: 'one-time-token', BASKET_ID: 'BDH-12-0A1B2C3D4E', CUSTOMER_EMAIL_ADDRESS: 'ali@example.com', TXNDESC: 'Tom & "Jerry" <b>' },
};

afterEach(() => jest.restoreAllMocks());

describe("the app's payment link", () => {
  it('carries the form encrypted: nothing of the customer or the token can be read in it', () => {
    const sealed = sealForm(FORM, provider);
    expect(sealed).toMatch(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    const readable = sealed
      .split('.')
      .map((part) => Buffer.from(part, 'base64url').toString('latin1'))
      .join(' ');
    for (const secret of ['one-time-token', 'ali@example.com', 'BDH-12', 'test-secured-key']) expect(`${sealed} ${readable}`).not.toContain(secret);
    expect(openForm(sealed, provider)).toEqual(FORM);
    // A new one each time, for the same form.
    expect(sealForm(FORM, provider)).not.toBe(sealed);
  });

  it('opens for a few minutes only', () => {
    const start = Date.parse('2026-12-30T10:00:00Z');
    const sealed = sealForm(FORM, provider, start);
    expect(openForm(sealed, provider, start + LINK_MINUTES * 60_000 - 1)).toEqual(FORM);
    expect(openForm(sealed, provider, start + LINK_MINUTES * 60_000)).toBeNull();
  });

  it('opens nothing once altered, or with another key', () => {
    const sealed = sealForm(FORM, provider);
    const parts = sealed.split('.');
    for (const index of [1, 2, 3]) {
      const changed = [...parts];
      changed[index] = `${changed[index][0] === 'A' ? 'B' : 'A'}${changed[index].slice(1)}`;
      expect(openForm(changed.join('.'), provider)).toBeNull();
    }
    expect(openForm(sealed, new PayfastProvider(config({ securedKey: 'another-key' })))).toBeNull();
    for (const odd of [null, '', 'v1', 'v1...', `${sealed}.x`, sealed.replace('v1', 'v2'), 'v1.a.b.c']) expect(openForm(odd, provider)).toBeNull();
  });

  it("posts to the provider's own page only", () => {
    const elsewhere = sealForm({ ...FORM, action: 'https://ipguat.apps.net.pk.attacker.example/pay' }, provider);
    expect(openForm(elsewhere, provider)).toBeNull();
  });

  it("has a key of its own, which doesn't show the secured key", () => {
    expect(provider.linkKey()).toHaveLength(32);
    expect(provider.linkKey()).toEqual(new PayfastProvider(config()).linkKey());
    expect(provider.linkKey().toString('latin1')).not.toContain('test-secured-key');
    expect(new PayfastProvider(config({ securedKey: 'another-key' })).linkKey()).not.toEqual(provider.linkKey());
  });
});

describe('the pages between the app and PayFast', () => {
  const read = async (response: Response) => {
    // Never kept, never indexed.
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    const html = await response.text();
    // Plain pages: nothing is loaded from anywhere, Meta's Pixel included.
    expect(html).not.toMatch(/<script[^>]+src|<link|<img|<iframe|facebook/i);
    return html;
  };

  it('post the form to PayFast by themselves, with a button if they can’t', async () => {
    const response = openingPage(FORM);
    expect(response.status).toBe(200);
    const html = await read(response);
    expect(html).toContain(`<form method="post" action="${FORM.action}">`);
    expect(html).toContain('<input type="hidden" name="BASKET_ID" value="BDH-12-0A1B2C3D4E">');
    expect(html).toContain('value="Tom &amp; &quot;Jerry&quot; &lt;b&gt;"');
    expect(html).toContain('<button class="button" type="submit">Continue to PayFast</button>');
    expect(html).toContain('document.forms[0].submit()');
  });

  it("open the app again at the order's payment", async () => {
    const html = await read(returnPage('12'));
    expect(html).toContain('<a class="button" href="bdh://payment/12">Back to the BDH app</a>');
    expect(html).toContain('location.replace("bdh://payment/12")');
    // Nothing is claimed about the payment.
    expect(html).not.toMatch(/\bpaid\b|received|successful/i);
  });

  it('link to the app without an order when there is none, or an odd one', async () => {
    expect(appPaymentLink('12')).toBe('bdh://payment/12');
    for (const odd of [null, '', '12"><script>', '../orders', '1'.repeat(19)]) expect(appPaymentLink(odd)).toBe('bdh://payment');
    expect(await read(returnPage(null))).toContain('href="bdh://payment"');
  });

  it('say that an old link has expired', async () => {
    const response = expiredLinkPage();
    expect(response.status).toBe(410);
    const html = await read(response);
    expect(html).toContain('This payment link has expired');
    expect(html).toContain('href="bdh://payment"');
  });
});

describe("the app's orders", () => {
  const events = (result: { data?: unknown[]; error: { message: string } | null }) => {
    const insert = jest.fn(async () => ({ error: result.error }));
    const eq = jest.fn();
    // The query builder: every step gives itself back, `limit` the answer.
    const query: Record<string, unknown> = { select: () => query, limit: async () => ({ data: result.data ?? null, error: result.error }) };
    query.eq = eq.mockReturnValue(query);
    const from = jest.fn(() => ({ insert, ...query }));
    jest.mocked(supabaseAdmin).mockReturnValue({ from } as never);
    return { from, insert, eq };
  };

  it('are marked in the payment log when they are placed', async () => {
    const { from, insert } = events({ error: null });
    await recordAppOrder('12');
    expect(from).toHaveBeenCalledWith('payment_events');
    expect(insert).toHaveBeenCalledWith({ order_id: 12, source: 'start', outcome: 'placed', detail: FROM_APP });
  });

  it('stay placed when they could not be marked', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    events({ error: { message: 'no connection' } });
    await expect(recordAppOrder('12')).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledTimes(1);
  });

  it('are told from the website’s by that mark', async () => {
    const { eq } = events({ data: [{ id: 1 }], error: null });
    expect(await isAppOrder('12')).toBe(true);
    expect(eq.mock.calls).toEqual([
      ['order_id', 12],
      ['detail', FROM_APP],
    ]);
    events({ data: [], error: null });
    expect(await isAppOrder('12')).toBe(false);
    events({ error: { message: 'no connection' } });
    await expect(isAppOrder('12')).rejects.toThrow('origin could not be read');
  });
});

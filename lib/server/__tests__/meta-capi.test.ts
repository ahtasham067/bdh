import { createHash } from 'node:crypto';
import { NextRequest } from 'next/server';
import { browserContext, conversionsApiEnabled, purchaseEvent, sendPurchaseEvent } from '../meta-capi';

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

const order = {
  id: '42',
  total: '739.0',
  items: [
    { id: 3, price: '50.0', quantity: 4 },
    { id: 9, price: '120.0', quantity: 2 },
  ],
  email: ' Ali@Example.com ',
  phone: '0300-1234567',
};

const context = {
  ip: '203.0.113.7',
  userAgent: 'Mozilla/5.0',
  fbp: 'fb.1.1700000000000.123456789',
  fbc: 'fb.1.1700000000000.AbCdEf',
  sourceUrl: 'https://www.shop.test/checkout',
};

describe('purchaseEvent', () => {
  test("the browser Purchase's id and values, with who ordered hashed", () => {
    const event = purchaseEvent(order, context, 1_760_000_000_123);
    expect(event).toEqual({
      event_name: 'Purchase',
      event_time: 1_760_000_000,
      event_id: 'order-42',
      action_source: 'website',
      event_source_url: 'https://www.shop.test/checkout',
      user_data: {
        em: [sha256('ali@example.com')],
        ph: [sha256('923001234567')],
        country: [sha256('pk')],
        client_ip_address: '203.0.113.7',
        client_user_agent: 'Mozilla/5.0',
        fbp: 'fb.1.1700000000000.123456789',
        fbc: 'fb.1.1700000000000.AbCdEf',
      },
      custom_data: {
        value: 739,
        currency: 'PKR',
        content_type: 'product',
        content_ids: ['3', '9'],
        contents: [
          { id: '3', quantity: 4, item_price: 50 },
          { id: '9', quantity: 2, item_price: 120 },
        ],
        num_items: 6,
        order_id: '42',
      },
    });
    // The email and phone number never leave as they are.
    expect(JSON.stringify(event)).not.toMatch(/example\.com|3001234567/i);
  });

  test('what the order or the browser lacks is left out', () => {
    const event = purchaseEvent({ ...order, email: null, phone: 'not a phone' }, { ip: null, userAgent: null, fbp: null, fbc: null, sourceUrl: null });
    expect(event.user_data).toEqual({ country: [sha256('pk')] });
    expect(event.event_source_url).toMatch(/\/checkout$/);
  });
});

test("browserContext: the address, browser and Meta's cookies of the order request", () => {
  const request = new NextRequest('https://www.shop.test/api/orders', {
    method: 'POST',
    headers: {
      'x-real-ip': '203.0.113.7',
      'user-agent': 'Mozilla/5.0',
      cookie: '_fbp=fb.1.1.2; _fbc=fb.1.1.click; other=1',
      referer: 'https://www.shop.test/checkout',
    },
  });
  expect(browserContext(request)).toEqual({
    ip: '203.0.113.7',
    userAgent: 'Mozilla/5.0',
    fbp: 'fb.1.1.2',
    fbc: 'fb.1.1.click',
    sourceUrl: 'https://www.shop.test/checkout',
  });
  expect(browserContext(new NextRequest('https://www.shop.test/api/orders'))).toEqual({
    ip: null,
    userAgent: null,
    fbp: null,
    fbc: null,
    sourceUrl: null,
  });
});

test('without a Pixel ID and a token nothing is sent', async () => {
  const fetchSpy = jest.spyOn(globalThis, 'fetch');
  process.env.META_CAPI_TOKEN = 'token';
  // The Pixel ID is unset in tests.
  expect(conversionsApiEnabled()).toBe(false);
  await sendPurchaseEvent('42', context);
  expect(fetchSpy).not.toHaveBeenCalled();
  delete process.env.META_CAPI_TOKEN;
  fetchSpy.mockRestore();
});

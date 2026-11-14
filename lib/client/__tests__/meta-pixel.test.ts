import { addToCartParams, checkoutParams, searchEventParams, trackPixel, viewContentParams } from '../meta-pixel';

beforeEach(() => {
  (globalThis as any).window = { location: { pathname: '/', hash: '' } };
});

afterAll(() => {
  delete (globalThis as any).window;
});

test('without a Pixel ID nothing is set up or sent', () => {
  trackPixel('PageView');
  expect((globalThis as any).window.fbq).toBeUndefined();
});

describe('with a Pixel ID', () => {
  const loadPixel = () => {
    // The Pixel ID is read when the module loads: a fresh copy of it, with one set.
    let loaded: typeof import('../meta-pixel') | undefined;
    jest.isolateModules(() => {
      process.env.NEXT_PUBLIC_META_PIXEL_ID = '123456789012345';
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      loaded = require('../meta-pixel');
    });
    delete process.env.NEXT_PUBLIC_META_PIXEL_ID;
    return loaded!;
  };

  test("fbq is set up as Meta's base code does, initialised once, and queues the events for its script", () => {
    const { trackPixel: track } = loadPixel();
    track('PageView');
    track('Purchase', { value: 739, currency: 'PKR' }, 'order-42');
    const fbq = (globalThis as any).window.fbq;
    expect(fbq.disablePushState).toBe(true);
    expect(fbq.allowDuplicatePageViews).toBe(true);
    expect(fbq.queue).toEqual([
      ['init', '123456789012345'],
      ['track', 'PageView'],
      ['track', 'Purchase', { value: 739, currency: 'PKR' }, { eventID: 'order-42' }],
    ]);
    // Once Meta's script has loaded, calls go straight to it.
    const calls: unknown[][] = [];
    fbq.callMethod = (...args: unknown[]) => calls.push(args);
    track('Lead', { content_name: 'Contact form' });
    expect(calls).toEqual([['track', 'Lead', { content_name: 'Contact form' }]]);
  });

  test('admin pages send nothing', () => {
    (globalThis as any).window.location.pathname = '/admin/orders/new';
    loadPixel().trackPixel('AddToCart', { value: 50 });
    expect((globalThis as any).window.fbq).toBeUndefined();
  });

  test("a guest's order link sends nothing: Meta would record its token with the page address", () => {
    (globalThis as any).window.location = { pathname: '/order-confirmation/42', hash: '#t=AbC-123_xyz' };
    loadPixel().trackPixel('PageView');
    expect((globalThis as any).window.fbq).toBeUndefined();
  });

  test("Purchase: the order as the server's final quote priced it, with the server copy's event id", () => {
    const quote = {
      lines: [
        { productId: 15, unitPrice: 55, quantity: 2 },
        { productId: 1, unitPrice: 50, quantity: 1 },
      ],
      subtotal: 160,
      deliveryCharges: 89,
      total: 249,
    };
    loadPixel().trackPurchase('34', quote);
    expect((globalThis as any).window.fbq.queue[1]).toEqual([
      'track',
      'Purchase',
      {
        value: 249,
        currency: 'PKR',
        content_type: 'product',
        content_ids: ['15', '1'],
        contents: [
          { id: '15', quantity: 2, item_price: 55 },
          { id: '1', quantity: 1, item_price: 50 },
        ],
        num_items: 3,
      },
      { eventID: 'order-34' },
    ]);
  });
});

test('ViewContent: the product at the price it is listed at', () => {
  // The API's price is the price after the discount; sellingPrice is the one before it.
  const product = { id: 5, name: 'Marker Set', category: 'Art', price: '400.0', sellingPrice: '450.0', hasDiscount: true };
  expect(viewContentParams(product)).toEqual({
    content_ids: ['5'],
    content_name: 'Marker Set',
    content_type: 'product',
    content_category: 'Art',
    value: 400,
    currency: 'PKR',
  });
  expect(viewContentParams({ id: 6, name: 'Eraser', price: 20 })).not.toHaveProperty('content_category');
});

test('AddToCart: the units added at the price of one', () => {
  const pack = { id: 3, product_id: 3, name: 'Blue Ball Pen', price: 450, purchase: 'pack' as const, packSize: 10 };
  expect(addToCartParams(pack, 2)).toEqual({
    content_ids: ['3'],
    content_name: 'Blue Ball Pen',
    content_type: 'product',
    contents: [{ id: '3', quantity: 2, item_price: 450 }],
    value: 900,
    currency: 'PKR',
    quantity: 2,
  });
  // Lines saved by earlier pages: a string price, an id like "5-12".
  expect(addToCartParams({ id: '5-12', price: '50.0' }, 1)).toMatchObject({ content_ids: ['5'], value: 50 });
});

test("InitiateCheckout: the cart's lines, units and value", () => {
  const lines = [
    { id: 3, product_id: 3, price: 50, quantity: 4 },
    { id: 3, product_id: 3, price: 450, quantity: 1, purchase: 'pack' as const },
    { id: 9, product_id: 9, price: '120.0', quantity: 1 },
  ];
  expect(checkoutParams(lines, 770)).toEqual({
    content_ids: ['3', '9'],
    contents: [
      { id: '3', quantity: 4, item_price: 50 },
      { id: '3', quantity: 1, item_price: 450 },
      { id: '9', quantity: 1, item_price: 120 },
    ],
    content_type: 'product',
    num_items: 6,
    value: 770,
    currency: 'PKR',
  });
});

test('Search: the term, and the category of a category page', () => {
  expect(searchEventParams('pencil')).toEqual({ search_string: 'pencil' });
  expect(searchEventParams('pencil', 'Art')).toEqual({ search_string: 'pencil', content_category: 'Art' });
});

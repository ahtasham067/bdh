import {
  contactMethod,
  hasPrivateFragment,
  hasPrivateQuery,
  isAdminPath,
  META_PIXEL_ID,
  pixelIdFrom,
  pixelMoney,
  purchaseEventId,
  purchaseParams,
} from '../meta-pixel';

test('without NEXT_PUBLIC_META_PIXEL_ID the Pixel is off', () => {
  expect(META_PIXEL_ID).toBe('');
});

test('a Pixel ID is digits only, so a template placeholder never switches it on', () => {
  expect(pixelIdFrom(' 123456789012345 ')).toBe('123456789012345');
  expect(pixelIdFrom('YOUR_PIXEL_ID')).toBe('');
  expect(pixelIdFrom('')).toBe('');
  expect(pixelIdFrom(undefined)).toBe('');
});

test('admin pages are left out, pages that only start alike are not', () => {
  expect(isAdminPath('/admin')).toBe(true);
  expect(isAdminPath('/admin/orders/5')).toBe(true);
  expect(isAdminPath('/administration')).toBe(false);
  expect(isAdminPath('/products/admin-pen')).toBe(false);
});

test("a guest's order link holds a secret; other fragments don't", () => {
  expect(hasPrivateFragment('#t=AbC-123_xyz')).toBe(true);
  expect(hasPrivateFragment('#x=1&t=AbC')).toBe(true);
  expect(hasPrivateFragment('')).toBe(false);
  expect(hasPrivateFragment('#reviews')).toBe(false);
  expect(hasPrivateFragment('#tab=2')).toBe(false);
});

test('WhatsApp and phone links are contacts; other links are not', () => {
  expect(contactMethod('https://wa.me/923000000000')).toBe('whatsapp');
  expect(contactMethod('https://wa.me/923000000000?text=Hello')).toBe('whatsapp');
  expect(contactMethod('https://api.whatsapp.com/send?phone=923000000000')).toBe('whatsapp');
  expect(contactMethod('tel:+923000000000')).toBe('phone');
  expect(contactMethod('/contact')).toBeNull();
  expect(contactMethod('https://example.com/wa.me/1')).toBeNull();
  expect(contactMethod(null)).toBeNull();
});

test('money from the API: numbers and decimal strings', () => {
  expect(pixelMoney(150)).toBe(150);
  expect(pixelMoney('150.0')).toBe(150);
  expect(pixelMoney(null)).toBe(0);
  expect(pixelMoney('abc')).toBe(0);
});

describe('purchaseParams', () => {
  test("the order's total, products and units, in PKR", () => {
    const order = {
      id: '42',
      total: 739,
      items: [
        { id: 3, name: 'Blue Ball Pen', price: 50, quantity: 4 },
        { id: 3, name: 'Blue Ball Pen', price: 450, quantity: 1 },
        { id: 9, name: 'Geometry Box', price: '0.0', quantity: 2 },
      ],
    };
    expect(purchaseParams(order)).toEqual({
      value: 739,
      currency: 'PKR',
      content_type: 'product',
      content_ids: ['3', '9'],
      contents: [
        { id: '3', quantity: 4, item_price: 50 },
        { id: '3', quantity: 1, item_price: 450 },
        { id: '9', quantity: 2, item_price: 0 },
      ],
      num_items: 7,
    });
  });

  test('items of products deleted since are left out of the contents, not of the total', () => {
    const params = purchaseParams({ id: 7, total: '300.0', items: [{ id: null, price: 100, quantity: 3 }] });
    expect(params.value).toBe(300);
    expect(params.contents).toEqual([]);
    expect(params.num_items).toBe(0);
  });
});

test('the Purchase event id is the same on both sides', () => {
  expect(purchaseEventId('42')).toBe('order-42');
  expect(purchaseEventId(42)).toBe('order-42');
});

test('a payment return address is private', () => {
  expect(hasPrivateQuery('?basket_id=BDH-1-AB&err_code=000&validation_hash=abc')).toBe(true);
  expect(hasPrivateQuery('?transaction_id=1')).toBe(true);
  expect(hasPrivateQuery('')).toBe(false);
  expect(hasPrivateQuery('?sort=price_asc&min=10')).toBe(false);
});

import { locationLink, riderMessage, whatsappShareUrl, type RiderOrder } from '../rider-message';

const SHOP = { lat: 30.651159, lng: 73.1114 };

const order: RiderOrder = {
  id: 42,
  total: 290,
  paymentMethod: 'cod',
  deliverySlot: 'Tomorrow, 3:00 – 4:00 PM',
  shippingAddress: { name: 'Ali Customer', phone: '03001234567', address: 'House 4, Street 9, Farid Town', city: 'Sahiwal', zipCode: null },
  deliveryLocation: { latitude: 30.67814, longitude: 73.1114, distanceKm: 3.46 },
  items: [
    { name: 'Geometry Box', quantity: 2, purchase: 'single', packSize: null, color: 'Blue' },
    { name: 'Marker Set (Small)', quantity: 1, purchase: 'pack', packSize: 10, color: null },
  ],
};

test("the rider's message: who, where (with the map link), when, what, and what to collect", () => {
  expect(riderMessage(order, SHOP)).toBe(
    [
      '*Delivery: order #42*',
      'Customer: Ali Customer',
      'Phone: 03001234567',
      'Address: House 4, Street 9, Farid Town, Sahiwal',
      'Location: https://www.google.com/maps/search/?api=1&query=30.67814,73.1114',
      'Directions from the shop: https://www.google.com/maps/dir/?api=1&origin=30.651159,73.1114&destination=30.67814,73.1114&travelmode=two-wheeler',
      'Distance: 3.5 km by road',
      'Delivery time: Tomorrow, 3:00 – 4:00 PM',
      '',
      'Items:',
      '- 2 × Geometry Box, Blue',
      '- 1 × Marker Set (Small) (pack of 10)',
      '',
      'Collect: ₨290 (cash on delivery)',
    ].join('\n'),
  );
});

test('without a pin, the location is a Google Maps search for the address', () => {
  const plain = { ...order, deliveryLocation: null };
  expect(locationLink(plain)).toBe('https://www.google.com/maps/search/?api=1&query=House%204%2C%20Street%209%2C%20Farid%20Town%2C%20Sahiwal');
  const text = riderMessage(plain, SHOP);
  expect(text).toContain('Location: https://www.google.com/maps/search/?api=1&query=House%204');
  expect(text).not.toContain('Directions');
  expect(text).not.toContain('Distance');
  expect(riderMessage({ ...plain, shippingAddress: null }, SHOP)).not.toContain('Location:');
});

test('WhatsApp opens with the message, links intact', () => {
  const url = whatsappShareUrl(riderMessage(order, SHOP));
  expect(url.startsWith('https://wa.me/?text=')).toBe(true);
  expect(decodeURIComponent(url.slice('https://wa.me/?text='.length))).toBe(riderMessage(order, SHOP));
});

test("the customer's instructions go to the rider, after the delivery time; none, no line", () => {
  const lines = riderMessage({ ...order, instructions: 'Call before coming. Gate 2.' }, SHOP).split('\n');
  expect(lines.slice(7, 10)).toEqual(['Delivery time: Tomorrow, 3:00 – 4:00 PM', 'Instructions: Call before coming. Gate 2.', '']);
  expect(riderMessage({ ...order, instructions: null }, SHOP)).not.toContain('Instructions:');
});

test('an order paid online: nothing to collect, and never delivered before it is paid', () => {
  const base = { id: 9, total: 500, paymentMethod: 'payfast_easypaisa', deliverySlot: 'Normal delivery', shippingAddress: null, items: [] };
  expect(riderMessage({ ...base, payment: { status: 'paid' } }, SHOP)).toContain('Total: ₨500 (paid online)');
  expect(riderMessage({ ...base, payment: { status: 'pending_payment' } }, SHOP)).toContain('NOT PAID YET: do not deliver');
  expect(riderMessage({ ...base, paymentMethod: 'cod' }, SHOP)).toContain('Collect: ₨500 (cash on delivery)');
});

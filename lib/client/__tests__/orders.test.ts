import { formatOrderDay, formatOrderTime, normalizeOrderStatus, paymentMethodLabel } from '../orders';

describe('order labels', () => {
  test('statuses as the select knows them', () => {
    expect(normalizeOrderStatus('on_the_way')).toBe('on-the-way');
    expect(normalizeOrderStatus('Delivered')).toBe('delivered');
    expect(normalizeOrderStatus(null)).toBe('pending');
  });

  test('payment methods', () => {
    expect(paymentMethodLabel('cod')).toBe('Cash on delivery');
    expect(paymentMethodLabel('card')).toBe('Card');
    expect(paymentMethodLabel('')).toBe('Not specified');
  });

  test('times in Pakistan time (UTC+5)', () => {
    expect(formatOrderTime('2026-01-05T10:00:00Z')).toBe('5 Jan 2026, 3:00 pm');
    expect(formatOrderDay('2026-01-05T21:30:00Z')).toBe('6 Jan 2026');
    expect(formatOrderTime('not a date')).toBe('not a date');
  });
});

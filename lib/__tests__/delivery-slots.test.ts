import { formatDeliverySlot } from '../delivery-slots';

describe('formatDeliverySlot', () => {
  test('a checkout slot, relative to the day of the order', () => {
    expect(formatDeliverySlot('today-11:00-AM')).toBe('Same day, 11:00 AM - 12:00 PM');
    expect(formatDeliverySlot('tomorrow-3:00-PM')).toBe('Next day, 3:00 - 4:00 PM');
  });

  test('a manual order stores the slot alone', () => {
    expect(formatDeliverySlot('11:00-AM')).toBe('11:00 AM - 12:00 PM');
    expect(formatDeliverySlot('3:00-PM')).toBe('3:00 - 4:00 PM');
  });

  test('anything else is shown as stored, and nothing as not specified', () => {
    expect(formatDeliverySlot('evening')).toBe('evening');
    expect(formatDeliverySlot('')).toBe('Not specified');
    expect(formatDeliverySlot(null)).toBe('Not specified');
  });
});

describe('formatDeliverySlot with the slots the admin sets', () => {
  test('a dated slot reads with its day, whatever the slots become later', () => {
    expect(formatDeliverySlot('2026-10-22 11:00-12:00')).toBe('Thu 22 Oct, 11:00 AM - 12:00 PM');
    expect(formatDeliverySlot('2026-10-22 18:30-20:00')).toBe('Thu 22 Oct, 6:30 - 8:00 PM');
  });
});

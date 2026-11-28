import { bookingProblem, codAmountFor, COURIER_MESSAGES, parseBookingFields } from '../courier-rules';

const order = (overrides = {}) => ({ status: 'approved', payment_status: null, delivery_charge_pending: false, total: '1250.00', ...overrides });

describe('bookingProblem', () => {
  test('a cash on delivery order with its charge set can be booked', () => {
    expect(bookingProblem(order())).toBeNull();
    expect(bookingProblem(order({ payment_status: 'paid' }))).toBeNull();
  });
  test('not delivered or cancelled orders, not a charge still to set, not an unpaid online order', () => {
    expect(bookingProblem(order({ status: 'delivered' }))).toBe(COURIER_MESSAGES.closed);
    expect(bookingProblem(order({ status: 'cancelled' }))).toBe(COURIER_MESSAGES.closed);
    expect(bookingProblem(order({ delivery_charge_pending: true }))).toBe(COURIER_MESSAGES.chargePending);
    expect(bookingProblem(order({ payment_status: 'pending_payment' }))).toBe(COURIER_MESSAGES.unpaid);
  });
});

test('the cash to collect is the total, or nothing once paid online', () => {
  expect(codAmountFor(order())).toBe(1250);
  expect(codAmountFor(order({ payment_status: 'paid' }))).toBe(0);
});

describe('parseBookingFields', () => {
  test('city, weight in kg, parcels and instructions', () => {
    expect(parseBookingFields({ cityId: '2', weightKg: '1.25', pieces: 2, instructions: ' Fragile ' })).toEqual({
      fields: { cityId: '2', weightGrams: 1250, pieces: 2, instructions: 'Fragile' },
      problems: [],
    });
    expect(parseBookingFields({ cityId: 7, weightKg: 0.5 }).fields).toEqual({ cityId: '7', weightGrams: 500, pieces: 1, instructions: null });
  });
  test('each problem in words', () => {
    expect(parseBookingFields({ cityId: '', weightKg: 'heavy', pieces: 0, instructions: 'x'.repeat(251) }).problems).toEqual([
      COURIER_MESSAGES.city,
      COURIER_MESSAGES.weight,
      COURIER_MESSAGES.pieces,
      COURIER_MESSAGES.instructions,
    ]);
    expect(parseBookingFields({ cityId: '1', weightKg: 101 }).problems).toEqual([COURIER_MESSAGES.weight]);
  });

  test('the service staff choose (absent: the one the order was charged for)', () => {
    expect(parseBookingFields({ cityId: '1', weightKg: 1, service: 'economy' }).fields?.service).toBe('economy');
    expect(parseBookingFields({ cityId: '1', weightKg: 1, service: '' }).fields).not.toHaveProperty('service');
    expect(parseBookingFields({ cityId: '1', weightKg: 1, service: 'rush' }).problems).toEqual([COURIER_MESSAGES.service]);
  });
});

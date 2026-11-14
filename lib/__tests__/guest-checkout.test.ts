import { GUEST_MESSAGES, validateGuestContact } from '../guest-checkout';

const valid = { name: '  Walk   In ', phone: '+92 300 1234567', email: '', address: 'House 4, Street 9, Farid Town' };

test('a complete guest is cleaned up: spaces, a normalized phone, no email', () => {
  expect(validateGuestContact(valid)).toEqual({
    contact: { name: 'Walk In', phone: '03001234567', email: null, address: 'House 4, Street 9, Farid Town' },
    errors: [],
  });
  expect(validateGuestContact({ ...valid, email: ' guest@example.com ' }).contact?.email).toBe('guest@example.com');
});

test('each missing or invalid field has its message, in form order', () => {
  expect(validateGuestContact({}).errors).toEqual([GUEST_MESSAGES.name, GUEST_MESSAGES.phone, GUEST_MESSAGES.address]);
  expect(validateGuestContact(null).contact).toBeNull();
  expect(validateGuestContact({ ...valid, name: 'A' }).errors).toEqual([GUEST_MESSAGES.name]);
  expect(validateGuestContact({ ...valid, phone: '040 4221234' }).errors).toEqual([GUEST_MESSAGES.phone]);
  expect(validateGuestContact({ ...valid, email: 'not-an-email' }).errors).toEqual([GUEST_MESSAGES.email]);
  expect(validateGuestContact({ ...valid, address: 'Sahiwal' }).errors).toEqual([GUEST_MESSAGES.address]);
  expect(validateGuestContact({ ...valid, address: 'x'.repeat(501) }).errors).toEqual([GUEST_MESSAGES.address]);
  expect(validateGuestContact({ ...valid, name: 'x'.repeat(101) }).errors).toEqual([GUEST_MESSAGES.name]);
});

test('values that are not text count as missing', () => {
  expect(validateGuestContact({ name: 42, phone: ['03001234567'], address: { street: 'x' } }).errors).toEqual([
    GUEST_MESSAGES.name,
    GUEST_MESSAGES.phone,
    GUEST_MESSAGES.address,
  ]);
});

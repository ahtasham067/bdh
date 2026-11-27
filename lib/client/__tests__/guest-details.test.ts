import { forgetGuestDetails, GUEST_DETAILS_KEY, readGuestDetails, saveGuestDetails } from '../guest-details';

afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

test("a guest's details are kept on this device, read back and forgotten", () => {
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  };
  expect(readGuestDetails()).toBeNull();
  const details = { name: 'Walk In', phone: '0300 1234567', email: '', address: 'House 4, Street 9, Farid Town', city: 'Sahiwal' };
  saveGuestDetails(details);
  expect(readGuestDetails()).toEqual(details);
  store.set(GUEST_DETAILS_KEY, '{"name": 5, "phone": "0300"}');
  expect(readGuestDetails()).toEqual({ name: '', phone: '0300', email: '', address: '', city: '' });
  store.set(GUEST_DETAILS_KEY, '{not json');
  expect(readGuestDetails()).toBeNull();
  forgetGuestDetails();
  expect(store.has(GUEST_DETAILS_KEY)).toBe(false);
});

test('blocked storage is no error', () => {
  const throwing = () => {
    throw new Error('blocked');
  };
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: throwing, setItem: throwing, removeItem: throwing };
  expect(readGuestDetails()).toBeNull();
  expect(() => saveGuestDetails({ name: 'a', phone: 'b', email: '', address: 'c', city: '' })).not.toThrow();
  expect(() => forgetGuestDetails()).not.toThrow();
});

import { passwordProblems, sectionsFor, STAFF_MESSAGES, staffProblems } from '../staff-accounts';

const NEW = { username: 'counter.1', name: 'Counter', email: 'counter@example.com', password: 'longenough', role: 'staff', permissions: ['orders'] };

describe('staffProblems', () => {
  test('a complete new account is fine', () => {
    expect(staffProblems(NEW, { creating: true })).toEqual([]);
    expect(staffProblems({ ...NEW, role: 'admin', permissions: [] }, { creating: true })).toEqual([]);
  });

  test('every field of a new account is checked', () => {
    expect(staffProblems({}, { creating: true })).toEqual([STAFF_MESSAGES.username, STAFF_MESSAGES.email, STAFF_MESSAGES.passwordShort, STAFF_MESSAGES.role]);
  });

  test('usernames: lower case, 3 to 50 of letters, digits, dots, dashes, underscores', () => {
    for (const username of ['ab', 'Upper', 'has space', 'a'.repeat(51), 'emoji😀']) {
      expect(staffProblems({ ...NEW, username }, { creating: true })).toEqual([STAFF_MESSAGES.username]);
    }
    expect(staffProblems({ ...NEW, username: 'shop_staff-2.b' }, { creating: true })).toEqual([]);
  });

  test('a custom account needs a known section', () => {
    expect(staffProblems({ ...NEW, permissions: [] }, { creating: true })).toEqual([STAFF_MESSAGES.sections]);
    expect(staffProblems({ ...NEW, permissions: ['everything'] }, { creating: true })).toEqual([STAFF_MESSAGES.sections]);
  });

  test('a change checks only what it gives', () => {
    expect(staffProblems({ name: 'New name' }, { creating: false })).toEqual([]);
    expect(staffProblems({ email: 'nope' }, { creating: false })).toEqual([STAFF_MESSAGES.email]);
    expect(staffProblems({ name: 'x'.repeat(101) }, { creating: false })).toEqual([STAFF_MESSAGES.name]);
  });
});

test('passwords: at least 8 characters, at most 72 bytes', () => {
  expect(passwordProblems('short')).toEqual([STAFF_MESSAGES.passwordShort]);
  expect(passwordProblems('ü'.repeat(37))).toEqual([STAFF_MESSAGES.passwordLong]);
  expect(passwordProblems('a'.repeat(72))).toEqual([]);
});

test('sections are kept for custom accounts only, known ones once each, in menu order', () => {
  expect(sectionsFor('staff', ['settings', 'orders', 'orders', 'bogus'])).toEqual(['orders', 'settings']);
  expect(sectionsFor('admin', ['orders'])).toBeNull();
});

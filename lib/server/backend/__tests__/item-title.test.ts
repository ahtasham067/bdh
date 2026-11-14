import { baseItemName, titleDetails } from '../item-title';

describe('titleDetails', () => {
  test('lists the size, the pack and the color in that order', () => {
    expect(titleDetails({ sizeName: 'Small', packSize: 10, color: 'Blue' })).toBe(' (Small, Pack of 10, Blue)');
    expect(titleDetails({ sizeName: null, packSize: null, color: 'Red' })).toBe(' (Red)');
    expect(titleDetails({ sizeName: null, packSize: null, color: null })).toBe('');
  });
});

describe('baseItemName', () => {
  test('takes the recorded choices off the stored name', () => {
    expect(baseItemName('Pencil (Small, Pack of 10, Blue)', { sizeName: 'Small', packSize: 10, color: 'Blue' })).toBe('Pencil');
  });

  test('keeps a name that does not end with exactly those choices', () => {
    // Older items stored the size apart from the name.
    expect(baseItemName('Marker Set', { sizeName: 'Small', packSize: null, color: null })).toBe('Marker Set');
    // A product whose own name ends in brackets.
    expect(baseItemName('Glue (Large)', { sizeName: null, packSize: null, color: null })).toBe('Glue (Large)');
    expect(baseItemName('Pen (Red)', { sizeName: null, packSize: null, color: 'Blue' })).toBe('Pen (Red)');
  });

  test('never leaves an empty name', () => {
    expect(baseItemName(' (Red)', { sizeName: null, packSize: null, color: 'Red' })).toBe(' (Red)');
  });
});

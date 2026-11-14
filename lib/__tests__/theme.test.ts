import { isThemeLocked } from '../theme';

describe('isThemeLocked', () => {
  test('the admin stays light', () => {
    expect(isThemeLocked('/admin')).toBe(true);
    expect(isThemeLocked('/admin/orders/5')).toBe(true);
  });

  test('the storefront follows the choice', () => {
    expect(isThemeLocked('/')).toBe(false);
    expect(isThemeLocked('/products')).toBe(false);
    expect(isThemeLocked('/administration-tips')).toBe(false);
    expect(isThemeLocked(null)).toBe(false);
  });
});

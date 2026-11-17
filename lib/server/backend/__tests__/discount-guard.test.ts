import { discountChanged, sizeDiscountsChanged } from '../discount-guard';

describe('discountChanged', () => {
  test('a new product or size changes a discount only when it has one', () => {
    expect(discountChanged(null, { discounted_price: null, discount_percent: null })).toBe(false);
    expect(discountChanged(null, { discounted_price: '0' })).toBe(false);
    expect(discountChanged(null, { discounted_price: '90' })).toBe(true);
    expect(discountChanged(null, { discount_percent: 10 })).toBe(true);
    expect(discountChanged(null, { pack_discounted_price: 450 })).toBe(true);
  });

  test('the same discount written differently is no change', () => {
    expect(discountChanged({ discounted_price: '90.0' }, { discounted_price: 90 })).toBe(false);
    expect(discountChanged({ discounted_price: null }, { discounted_price: '' })).toBe(false);
    expect(discountChanged({ discounted_price: '0' }, { discounted_price: null })).toBe(false);
  });

  test('a price edit under an unchanged percentage is no change, though its discounted price moves', () => {
    expect(discountChanged({ discounted_price: '90', discount_percent: 10 }, { discounted_price: '180', discount_percent: 10 })).toBe(false);
  });

  test('a flat discount changed, added or removed is a change', () => {
    expect(discountChanged({ discounted_price: '90' }, { discounted_price: '80' })).toBe(true);
    expect(discountChanged({ discounted_price: null }, { discounted_price: '80' })).toBe(true);
    expect(discountChanged({ discounted_price: '90' }, { discounted_price: null })).toBe(true);
  });

  test('a percentage changed, added or removed is a change', () => {
    expect(discountChanged({ discount_percent: 10, discounted_price: '90' }, { discount_percent: 15, discounted_price: '85' })).toBe(true);
    expect(discountChanged({ discounted_price: '90' }, { discount_percent: 10, discounted_price: '90' })).toBe(true);
    expect(discountChanged({ discount_percent: 10, discounted_price: '90' }, { discount_percent: null, discounted_price: '90' })).toBe(true);
  });

  test('the pack discount counts too', () => {
    expect(discountChanged({ pack_discounted_price: '450' }, { pack_discounted_price: '400' })).toBe(true);
    expect(discountChanged({ pack_discount_percent: 5, pack_discounted_price: '475' }, { pack_discount_percent: 5, pack_discounted_price: '950' })).toBe(false);
  });
});

describe('sizeDiscountsChanged', () => {
  const stored = new Map([[7, { discounted_price: '90', discount_percent: null }]]);

  test('stored sizes are compared with their own discount', () => {
    expect(sizeDiscountsChanged(stored, [{ id: 7, discounted_price: '90.00' }])).toBe(false);
    expect(sizeDiscountsChanged(stored, [{ id: 7, discounted_price: '85' }])).toBe(true);
  });

  test('a new size with a discount is a change, without one it is not', () => {
    expect(
      sizeDiscountsChanged(stored, [
        { id: 7, discounted_price: '90' },
        { id: null, discounted_price: null },
      ]),
    ).toBe(false);
    expect(sizeDiscountsChanged(stored, [{ id: null, discount_percent: 20 }])).toBe(true);
  });
});

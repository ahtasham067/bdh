import { assignProduct, castColors, changedAttributes, NEW_PRODUCT, productOptionErrors } from '../product';

const messages = (permitted: Record<string, string>, current = NEW_PRODUCT) =>
  productOptionErrors(assignProduct(current, permitted)).fullMessages();

describe('castColors', () => {
  test('reads the JSON list the admin form sends, trimmed, hex in upper case', () => {
    expect(castColors('[{"name":" Red ","hex":"#d32f2f"},{"name":"Blue","hex":"#1565C0"}]')).toEqual([
      { name: 'Red', hex: '#D32F2F' },
      { name: 'Blue', hex: '#1565C0' },
    ]);
    expect(castColors('')).toEqual([]);
  });

  test('anything else cannot be read', () => {
    for (const value of ['not json', '{"name":"Red"}', '[{"name":"Red"}]', '["Red"]', '[null]']) expect(castColors(value)).toBeNull();
    expect(castColors(undefined)).toBeNull();
  });
});

describe('productOptionErrors', () => {
  test('a product without options has none to report', () => {
    expect(messages({})).toEqual([]);
  });

  test('colors need a name, a color, and different names', () => {
    expect(messages({ colors: 'oops' })).toEqual(['Colors must each have a name and a color']);
    expect(messages({ colors: '[{"name":"","hex":"#D32F2F"}]' })).toEqual(['Colors must each have a name (up to 30 characters) and a color']);
    expect(messages({ colors: '[{"name":"Red","hex":"red"}]' })).toEqual(['Colors must each have a name (up to 30 characters) and a color']);
    expect(messages({ colors: '[{"name":"Red","hex":"#D32F2F"},{"name":"red","hex":"#FF0000"}]' })).toEqual(['Colors must have different names']);
    const many = JSON.stringify(Array.from({ length: 21 }, (_, i) => ({ name: `Color ${i}`, hex: '#000000' })));
    expect(messages({ colors: many })).toEqual(["Colors can't be more than 20"]);
  });

  test('packs need a whole pack size above 1 and a price', () => {
    expect(messages({ sell_pack: 'true', pack_size: '10', pack_price: '180' })).toEqual([]);
    expect(messages({ sell_pack: 'true' })).toEqual(["Pack size can't be blank", "Pack price can't be blank"]);
    expect(messages({ sell_pack: 'true', pack_size: '1', pack_price: '0' })).toEqual([
      'Pack size must be greater than 1',
      'Pack price must be greater than 0',
    ]);
    expect(messages({ sell_pack: 'true', pack_size: '2.5', pack_price: '50' })).toEqual(['Pack size must be a whole number']);
    // Pack settings are ignored while packs are off.
    expect(messages({ sell_pack: 'false', pack_size: '1' })).toEqual([]);
  });

  test('a product is published or a draft', () => {
    expect(messages({ status: 'draft' })).toEqual([]);
    expect(messages({ status: 'published' })).toEqual([]);
    expect(messages({ status: 'hidden' })).toEqual(['Status is not included in the list']);
  });

  test('a product is sold at least one way', () => {
    expect(messages({ sell_single: 'false', sell_pack: 'false' })).toEqual([
      'Choose at least one way to sell this product: single pieces or packs',
    ]);
  });

  test('a discount lowers the price, a discount of 0 is none, and single and pack discounts are separate', () => {
    const priced = { ...NEW_PRODUCT, selling_price: '100' };
    expect(messages({ discounted_price: '80' }, priced)).toEqual([]);
    expect(messages({ discounted_price: '100' }, priced)).toEqual(['Discounted price must be less than the selling price']);
    expect(messages({ discounted_price: '0' }, priced)).toEqual([]);
    expect(assignProduct(priced, { discounted_price: '0' }).attributes.discounted_price).toBeNull();
    const pack = { sell_pack: 'true', pack_size: '10', pack_price: '900' };
    expect(messages({ ...pack, pack_discounted_price: '850' }, priced)).toEqual([]);
    expect(messages({ ...pack, pack_discounted_price: '950' }, priced)).toEqual(['Pack discounted price must be less than the pack price']);
    expect(assignProduct(priced, { ...pack, pack_discounted_price: '0' }).attributes.pack_discounted_price).toBeNull();
    // An older discount is not re-checked when only the stock changes.
    expect(messages({ stock: '5' }, { ...priced, discounted_price: '100' })).toEqual([]);
  });
});

describe('stock (optional when not tracked)', () => {
  test('left empty on a product that does not track stock, it keeps its count (0 when new)', () => {
    expect(assignProduct(NEW_PRODUCT, { track_stock_quantity: 'false', stock: '' }).attributes.stock).toBe(0);
    const stored = { ...NEW_PRODUCT, track_stock_quantity: false, stock: 25 };
    const draft = assignProduct(stored, { stock: '' });
    expect(draft.attributes.stock).toBe(25);
    expect(draft.raw).not.toHaveProperty('stock');
    expect(assignProduct(stored, { stock: '0' }).attributes.stock).toBe(0);
  });

  test('a product that tracks stock still needs one', () => {
    expect(assignProduct(NEW_PRODUCT, { stock: '' }).attributes.stock).toBeNull();
    expect(assignProduct({ ...NEW_PRODUCT, stock: 25 }, { track_stock_quantity: 'true', stock: '' }).attributes.stock).toBeNull();
  });
});

describe('cost per piece', () => {
  test('takes up to 2 decimal places', () => {
    for (const cost of ['4.66', '12.50', '99.99', '100', '100.00', '4.660', '0']) expect(messages({ purchasing_price: cost })).toEqual([]);
    expect(assignProduct(NEW_PRODUCT, { purchasing_price: '4.66' }).attributes.purchasing_price).toBe('4.66');
  });

  test('a third decimal place is refused, not rounded', () => {
    expect(messages({ purchasing_price: '4.666' })).toEqual(['Purchasing price must have at most 2 decimal places']);
    expect(productOptionErrors(assignProduct(NEW_PRODUCT, { purchasing_price: 0.125 } as never)).fullMessages()).toEqual([
      'Purchasing price must have at most 2 decimal places',
    ]);
    // Not a number at all is the numericality check's to report.
    expect(messages({ purchasing_price: 'abc' })).toEqual([]);
  });
});

test('the color disclaimer is off on a new product and set by its param', () => {
  expect(NEW_PRODUCT.color_disclaimer).toBe(false);
  const on = assignProduct(NEW_PRODUCT, { color_disclaimer: 'true' }).attributes;
  expect(on.color_disclaimer).toBe(true);
  expect(changedAttributes(on, assignProduct(on, { color_disclaimer: 'false' }).attributes)).toEqual({ color_disclaimer: false });
  // Not sent: kept as it is; sent empty: off.
  expect(assignProduct(on, { name: 'Chart paper' }).attributes.color_disclaimer).toBe(true);
  expect(assignProduct(on, { color_disclaimer: '' }).attributes.color_disclaimer).toBe(false);
});

test('rate changes frequently is off on a new product and set by its param', () => {
  expect(NEW_PRODUCT.rate_changes_frequently).toBe(false);
  const on = assignProduct(NEW_PRODUCT, { rate_changes_frequently: 'true' }).attributes;
  expect(on.rate_changes_frequently).toBe(true);
  expect(changedAttributes(on, assignProduct(on, { rate_changes_frequently: 'false' }).attributes)).toEqual({ rate_changes_frequently: false });
  // Not sent: kept as it is (prices untouched); sent empty: off.
  const kept = assignProduct(on, { name: 'Chart paper' }).attributes;
  expect(kept.rate_changes_frequently).toBe(true);
  expect(changedAttributes(on, kept)).toEqual({ name: 'Chart paper' });
  expect(assignProduct(on, { rate_changes_frequently: '' }).attributes.rate_changes_frequently).toBe(false);
  // Marking a product changes nothing else, its prices included.
  const priced = { ...NEW_PRODUCT, selling_price: '150.00', discounted_price: '140.00' };
  expect(changedAttributes(priced, assignProduct(priced, { rate_changes_frequently: '1' }).attributes)).toEqual({ rate_changes_frequently: true });
});

test('changedAttributes compares colors and the pack price by value', () => {
  const current = { ...NEW_PRODUCT, colors: [{ name: 'Red', hex: '#D32F2F' }], sell_pack: true, pack_size: 10, pack_price: '180.00' };
  const same = assignProduct(current, { colors: '[{"name":"Red","hex":"#d32f2f"}]', pack_price: '180' }).attributes;
  expect(changedAttributes(current, same)).toEqual({});
  const next = assignProduct(current, { colors: '[]', pack_price: '175' }).attributes;
  expect(changedAttributes(current, next)).toEqual({ colors: [], pack_price: '175' });
});

describe('percentage discounts (added after the port)', () => {
  const base = { name: 'Pen', category_id: '1', purchasing_price: '10', selling_price: '50', sell_single: 'true', sell_pack: 'false' };

  test('a percentage sets the discounted price to the paisa; an empty discounted price field is no problem', () => {
    const draft = assignProduct(NEW_PRODUCT, { ...base, discounted_price: '', discount_percent: '10' });
    expect(draft.attributes).toMatchObject({ discount_percent: 10, discounted_price: '45' });
    expect(draft.raw.discounted_price).toBe('45');
    expect(productOptionErrors(draft).fullMessages()).toEqual([]);
  });

  test('the pack too; bad percentages are refused', () => {
    const pack = assignProduct(NEW_PRODUCT, { ...base, sell_pack: 'true', pack_size: '10', pack_price: '900', pack_discount_percent: '12.5' });
    expect(pack.attributes.pack_discounted_price).toBe('787.5');
    expect(messages({ ...base, discount_percent: '100' })).toEqual(['Discount percent must be more than 0 and less than 100']);
    expect(messages({ ...base, discount_percent: 'abc' })).toEqual(['Discount percent must be a number']);
    // Less than a rupee off is a discount like any other (₨8 at 5% off: ₨7.60); only a few paisa can't be.
    expect(messages({ ...base, selling_price: '5', discount_percent: '5' })).toEqual([]);
    expect(assignProduct(NEW_PRODUCT, { ...base, selling_price: '8', discounted_price: '', discount_percent: '5' }).attributes.discounted_price).toBe('7.6');
    expect(messages({ ...base, purchasing_price: '0.1', selling_price: '0.5', discount_percent: '0.5' })).toEqual(['Discount percent is too small to lower the price']);
  });

  test('without a percentage the discounted price is as typed', () => {
    expect(assignProduct(NEW_PRODUCT, { ...base, discounted_price: '40', discount_percent: '' }).attributes).toMatchObject({ discount_percent: null, discounted_price: '40' });
  });
});

describe('bulk (added after the port)', () => {
  const base = { name: 'Notebook', category_id: '1', purchasing_price: '10', selling_price: '120', sell_single: 'true' };
  test('a bulk product: minimum quantity and price per piece, in their own words', () => {
    expect(messages({ ...base, sell_pack: 'true', pack_mode: 'bulk', pack_size: '12', pack_price: '100' })).toEqual([]);
    expect(messages({ ...base, sell_pack: 'true', pack_mode: 'bulk', pack_size: '1', pack_price: '' })).toEqual([
      'Bulk minimum quantity must be greater than 1',
      "Bulk price can't be blank",
    ]);
    expect(messages({ ...base, sell_pack: 'true', pack_mode: 'crate', pack_size: '12', pack_price: '100' })).toEqual(['Pack mode must be pack or bulk']);
    expect(assignProduct(NEW_PRODUCT, { ...base, pack_mode: '' }).attributes.pack_mode).toBe('pack');
  });
});

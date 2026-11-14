import { castSizes, sizeConfigErrors, syncPayload } from '../size-config';

const size = (fields: Record<string, unknown>) => ({
  size_name: 'Small',
  stock: '15',
  sell_single: true,
  selling_price: '100',
  sell_pack: false,
  ...fields,
});
const errors = (...sizes: Record<string, unknown>[]) => sizeConfigErrors(castSizes(JSON.stringify(sizes))!);

test('reads the form list: ids, defaults, the code from the name, a discount of 0 as none', () => {
  const [small, medium] = castSizes(
    JSON.stringify([
      size({ id: 7, discounted_price: '0', sku: ' MS-S ' }),
      size({ size_name: 'Medium', size_code: 'M', status: 'inactive', sell_pack: true, pack_size: '12', pack_price: '1300', pack_discounted_price: '1200' }),
    ]),
  )!;
  expect(small).toMatchObject({ id: 7, size_code: 'Small', sku: 'MS-S', status: 'active', stock: 15, discounted_price: null });
  expect(medium).toMatchObject({ id: null, size_code: 'M', status: 'inactive', sell_pack: true, pack_size: 12, pack_price: '1300', pack_discounted_price: '1200' });
  expect(castSizes('not json')).toBeNull();
  expect(castSizes('{"size_name":"x"}')).toBeNull();
  expect(castSizes('')).toEqual([]);
});

test('a valid set of sizes has no errors', () => {
  expect(
    errors(
      size({ discounted_price: '90' }),
      size({ size_name: 'Medium', stock: '30', sell_single: false, sell_pack: true, pack_size: '12', pack_price: '1300', pack_discounted_price: '1200' }),
    ),
  ).toEqual([]);
});

test('every problem is named with its size', () => {
  expect(
    errors(
      size({ stock: '-1', selling_price: '0' }),
      size({ size_name: 'small' }),
      size({ size_name: '', stock: '' }),
      size({ size_name: 'Large', sell_single: false, sell_pack: true, pack_size: '1', pack_price: '', discounted_price: '120' }),
      size({ size_name: 'XL', sell_single: false, sell_pack: false }),
      size({ size_name: 'XXL', sell_pack: true, pack_size: '10', pack_price: '500', pack_discounted_price: '600', purchasing_price: '-2' }),
    ),
  ).toEqual([
    'Size "Small": the stock must be a whole number of 0 or more pieces.',
    'Size "Small": the single piece price must be more than 0.',
    'Two sizes are called "small". Give each size a different name.',
    'Size 3: enter a name.',
    'Size 3: enter the stock (0 or more pieces).',
    'Size "Large": a pack must hold a whole number of at least 2 pieces.',
    'Size "Large": enter the pack price.',
    'Size "XL": choose at least one way to sell it: single pieces or packs.',
    'Size "XXL": the cost per piece can\'t be negative.',
    'Size "XXL": the pack discounted price must be less than the pack price.',
  ]);
});

test('duplicate SKUs are caught, and one size is always the default', () => {
  expect(errors(size({ sku: 'A1' }), size({ size_name: 'Medium', sku: 'a1' }))).toEqual(['Size "Medium": the SKU "a1" is used by another size.']);
  const sizes = castSizes(JSON.stringify([size({ status: 'inactive' }), size({ size_name: 'Medium' })]))!;
  expect(syncPayload(sizes).map((entry) => entry.is_default)).toEqual([false, true]);
  const marked = castSizes(JSON.stringify([size({}), size({ size_name: 'Medium', is_default: true })]))!;
  expect(syncPayload(marked).map((entry) => entry.is_default)).toEqual([false, true]);
  expect(syncPayload(marked)[0]).not.toHaveProperty('raw');
});

test('stock may be left empty when the product does not track it; the cost takes 2 decimal places', () => {
  const sizes = castSizes(JSON.stringify([size({ stock: '' }), size({ size_name: 'Medium', stock: '0', purchasing_price: '4.66' })]))!;
  expect(sizeConfigErrors(sizes, { trackStock: false })).toEqual([]);
  expect(sizeConfigErrors(sizes)).toEqual(['Size "Small": enter the stock (0 or more pieces).']);
  expect(sizes[0].stock).toBeNull();
  expect(errors(size({ purchasing_price: '12.50' }), size({ size_name: 'Medium', purchasing_price: '4.666' }))).toEqual([
    'Size "Medium": the cost per piece can have at most 2 decimal places (like 4.66).',
  ]);
});

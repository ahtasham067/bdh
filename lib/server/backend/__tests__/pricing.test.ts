import { quoteItems, type QuoteItemInput } from '../pricing';

// The catalog as the pricing views return it.
const tables: Record<string, Record<string, unknown>[]> = {
  products_api: [
    {
      id: 1,
      name: 'Pencil',
      status: 'published',
      sizes_active: false,
      track_stock_quantity: true,
      stock: 15,
      colors: [],
      image: null,
      image_file_url: null,
      sell_single: true,
      selling_price: '20.0',
      effective_price: '20.0',
      sell_pack: true,
      pack_size: 10,
      pack_price: '180.0',
      pack_effective_price: '170.0',
    },
    {
      id: 2,
      name: 'Marker',
      status: 'published',
      sizes_active: true,
      track_stock_quantity: true,
      stock: 0,
      colors: [{ name: 'Red', hex: '#D32F2F' }],
      image: null,
      image_file_url: null,
      sell_single: true,
      selling_price: '50.0',
      effective_price: '50.0',
      sell_pack: false,
    },
    {
      id: 3,
      name: 'Paper',
      status: 'published',
      sizes_active: false,
      track_stock_quantity: false,
      stock: 0,
      colors: [],
      image: null,
      image_file_url: null,
      sell_single: true,
      selling_price: '5.0',
      effective_price: '4.0',
      sell_pack: false,
    },
    {
      id: 4,
      name: 'Old Pen',
      status: 'draft',
      sizes_active: false,
      track_stock_quantity: true,
      stock: 9,
      colors: [],
      image: null,
      image_file_url: null,
      sell_single: true,
      selling_price: '10.0',
      effective_price: '10.0',
      sell_pack: false,
    },
    {
      id: 5,
      name: 'Chart Paper',
      status: 'published',
      sizes_active: false,
      track_stock_quantity: false,
      stock: 0,
      image: null,
      image_file_url: null,
      colors: [
        { name: 'Pink', hex: '#F48FB1' },
        { name: 'Blue', hex: '#1565C0' },
      ],
      sell_single: true,
      selling_price: '30.0',
      effective_price: '30.0',
      sell_pack: false,
    },
    // Bulk: pieces at 90 each (100 before its discount), 12 or more.
    {
      id: 6,
      name: 'Notebook',
      status: 'published',
      sizes_active: false,
      track_stock_quantity: true,
      stock: 20,
      colors: [],
      image: null,
      image_file_url: null,
      sell_single: true,
      selling_price: '120.0',
      effective_price: '120.0',
      sell_pack: true,
      pack_mode: 'bulk',
      pack_size: 12,
      pack_price: '100.0',
      pack_effective_price: '90.0',
    },
    // Paisa prices (a % off): 5% off ₨8 each in bulk is ₨7.60; 10% off ₨95 is ₨85.50; a ₨0.10 clip.
    {
      id: 7,
      name: 'Eraser',
      status: 'published',
      sizes_active: false,
      track_stock_quantity: false,
      stock: 0,
      colors: [],
      image: null,
      image_file_url: null,
      sell_single: true,
      selling_price: '95.0',
      effective_price: '85.5',
      sell_pack: true,
      pack_mode: 'bulk',
      pack_size: 12,
      pack_price: '8.0',
      pack_effective_price: '7.6',
    },
    {
      id: 8,
      name: 'Clip',
      status: 'published',
      sizes_active: false,
      track_stock_quantity: false,
      stock: 0,
      colors: [],
      image: null,
      image_file_url: null,
      sell_single: true,
      selling_price: '0.1',
      effective_price: '0.1',
      sell_pack: false,
    },
    // Weights (grams): a piece and its own pack weight; a piece only (its pack weighs its pieces).
    {
      id: 9,
      name: 'Crayons',
      status: 'published',
      sizes_active: false,
      track_stock_quantity: false,
      stock: 0,
      colors: [],
      image: null,
      image_file_url: null,
      sell_single: true,
      selling_price: '50.0',
      effective_price: '50.0',
      sell_pack: true,
      pack_size: 6,
      pack_price: '280.0',
      pack_effective_price: '280.0',
      weight_grams: 120,
      pack_weight_grams: 650,
    },
    {
      id: 11,
      name: 'Sketch Pad',
      status: 'published',
      sizes_active: true,
      track_stock_quantity: false,
      stock: 0,
      colors: [],
      image: null,
      image_file_url: null,
      sell_single: true,
      selling_price: '90.0',
      effective_price: '90.0',
      sell_pack: false,
      weight_grams: 999,
    },
    {
      id: 10,
      name: 'Ruler',
      status: 'published',
      sizes_active: false,
      track_stock_quantity: false,
      stock: 0,
      colors: [],
      image: null,
      image_file_url: null,
      sell_single: true,
      selling_price: '30.0',
      effective_price: '30.0',
      sell_pack: true,
      pack_mode: 'bulk',
      pack_size: 12,
      pack_price: '25.0',
      pack_effective_price: '25.0',
      weight_grams: 40,
      pack_weight_grams: null,
    },
  ],
  product_sizes_api: [
    {
      id: 21,
      product_id: 2,
      size_name: 'Small',
      status: 'active',
      stock: 4,
      sell_single: true,
      selling_price: '50.0',
      effective_price: '45.0',
      sell_pack: false,
    },
    {
      id: 22,
      product_id: 2,
      size_name: 'Medium',
      status: 'active',
      stock: 25,
      sell_single: false,
      selling_price: null,
      effective_price: null,
      sell_pack: true,
      pack_size: 12,
      pack_price: '700.0',
      pack_effective_price: '700.0',
    },
    {
      id: 23,
      product_id: 2,
      size_name: 'Large',
      status: 'inactive',
      stock: 9,
      sell_single: true,
      selling_price: '60.0',
      effective_price: '60.0',
      sell_pack: false,
    },
    {
      id: 24,
      product_id: 11,
      size_name: 'A4',
      status: 'active',
      stock: 0,
      sell_single: true,
      selling_price: '90.0',
      effective_price: '90.0',
      sell_pack: true,
      pack_size: 5,
      pack_price: '400.0',
      pack_effective_price: '400.0',
      weight_grams: 300,
      pack_weight_grams: null,
    },
  ],
};

jest.mock('../data', () => ({
  check: (result: { data: unknown }) => result.data,
  db: () => ({
    from: (table: string) => ({
      select: () => ({
        in: async (_column: string, ids: number[]) => ({ data: tables[table].filter((row) => ids.includes(row.id as number)), error: null }),
      }),
    }),
  }),
}));

const item = (fields: Partial<QuoteItemInput>): QuoteItemInput => ({
  productId: 1,
  sizeId: null,
  purchase: 'single',
  quantity: 1,
  color: null,
  price: null,
  ...fields,
});

test('prices single pieces and packs from the catalog, with the discount and the original price', async () => {
  const { lines, subtotal, ok } = await quoteItems([item({ quantity: 2 }), item({ purchase: 'pack' }), item({ productId: 3, quantity: 100 })]);
  expect(ok).toBe(true);
  expect(lines.map(({ title, unitPrice, originalPrice, pieces, available }) => ({ title, unitPrice, originalPrice, pieces, available }))).toEqual([
    { title: 'Pencil', unitPrice: 20, originalPrice: 20, pieces: 2, available: 5 },
    { title: 'Pencil (Pack of 10)', unitPrice: 170, originalPrice: 180, pieces: 10, available: 1 },
    { title: 'Paper', unitPrice: 4, originalPrice: 5, pieces: 100, available: null },
  ]);
  expect(subtotal).toBe(610);
});

test('15 pieces make 1 pack and 5 singles; a second pack is refused', async () => {
  expect((await quoteItems([item({ purchase: 'pack' }), item({ quantity: 5 })])).ok).toBe(true);
  const { lines, ok } = await quoteItems([item({ purchase: 'pack', quantity: 2 })]);
  expect(ok).toBe(false);
  expect(lines[0].available).toBe(1);
  expect(lines[0].problems).toEqual(['Only 1 pack of “Pencil (Pack of 10)” is available.']);
  const short = await quoteItems([item({ purchase: 'pack' }), item({ quantity: 6 })]);
  expect(short.lines.map((line) => line.problems)).toEqual([
    ['This pack of “Pencil (Pack of 10)” is unavailable because there are not enough pieces in stock.'],
    ['Only 5 pieces of “Pencil” are available.'],
  ]);
});

test('each size has its own stock, units and colors', async () => {
  const { lines, ok } = await quoteItems([
    item({ productId: 2, sizeId: 21, quantity: 4, color: 'Red' }),
    item({ productId: 2, sizeId: 22, purchase: 'pack', quantity: 2, color: 'Red' }),
  ]);
  expect(ok).toBe(true);
  expect(lines.map((line) => [line.title, line.unitPrice, line.pieces, line.available])).toEqual([
    ['Marker (Small, Red)', 45, 4, 4],
    ['Marker (Medium, Pack of 12, Red)', 700, 24, 2],
  ]);
});

test("a line without a color is bought in the product's color when it has only one", async () => {
  const { lines, ok } = await quoteItems([item({ productId: 2, sizeId: 21, quantity: 1 })]);
  expect(ok).toBe(true);
  expect(lines[0]).toMatchObject({ color: 'Red', title: 'Marker (Small, Red)', problems: [] });
});

test('a product with several colors needs one chosen', async () => {
  const missing = await quoteItems([item({ productId: 5 })]);
  expect(missing.ok).toBe(false);
  expect(missing.lines[0]).toMatchObject({ color: null, problems: ['Please select a color of “Chart Paper” before adding it to your cart.'] });

  const chosen = await quoteItems([item({ productId: 5, color: 'Blue', quantity: 2 })]);
  expect(chosen.ok).toBe(true);
  expect(chosen.lines[0]).toMatchObject({ color: 'Blue', title: 'Chart Paper (Blue)', unitPrice: 30, problems: [] });
});

test('refuses what the customer can no longer buy, and a changed price', async () => {
  const { lines, ok } = await quoteItems([
    item({ productId: 4 }),
    item({ productId: 2, color: 'Red' }),
    item({ productId: 2, sizeId: 23, color: 'Red' }),
    item({ productId: 2, sizeId: 22, color: 'Red' }),
    item({ productId: 2, sizeId: 21, color: 'Blue' }),
    item({ productId: 3, purchase: 'pack' }),
    item({ quantity: 0 }),
    item({ price: 15 }),
  ]);
  expect(ok).toBe(false);
  expect(lines.map((line) => line.problems)).toEqual([
    ['“Old Pen” is no longer available. Please remove it from your cart.'],
    ['Please select a size of “Marker” before adding it to your cart.'],
    ['This size of “Marker” is no longer available. Please choose another size.'],
    ['“Marker” is no longer sold as single pieces.'],
    ['The color “Blue” of “Marker” is no longer available.'],
    ['“Paper” is no longer sold in packs.'],
    ['Please choose a quantity of at least 1 for “Pencil”.'],
    ['The price of “Pencil” has changed to ₨20.'],
  ]);
  expect(lines[7].priceChanged).toBe(true);
});

describe('bulk (added after the port)', () => {
  test('pieces at the bulk price from the minimum up, with no maximum but the stock', async () => {
    const { lines, subtotal, ok } = await quoteItems([item({ productId: 6, purchase: 'bulk', quantity: 13 })]);
    expect(ok).toBe(true);
    expect(lines[0]).toMatchObject({ title: 'Notebook (Bulk)', unitPrice: 90, originalPrice: 100, packSize: null, pieces: 13, minQuantity: 12, available: 20 });
    expect(subtotal).toBe(1170);
  });

  test('below the minimum, above the stock, or as packs is refused; singles share the stock', async () => {
    expect((await quoteItems([item({ productId: 6, purchase: 'bulk', quantity: 11 })])).lines[0].problems).toEqual([
      'Bulk orders of “Notebook” start at 12 pieces.',
    ]);
    expect((await quoteItems([item({ productId: 6, purchase: 'bulk', quantity: 21 })])).lines[0].problems).toEqual([
      'Only 20 pieces of “Notebook (Bulk)” are available.',
    ]);
    expect((await quoteItems([item({ productId: 6, purchase: 'pack', quantity: 1 })])).lines[0].problems).toEqual(['“Notebook” is no longer sold in packs.']);
    expect((await quoteItems([item({ purchase: 'bulk', quantity: 12 })])).lines[0].problems).toContain('“Pencil” is no longer sold in bulk.');
    const shared = await quoteItems([item({ productId: 6, purchase: 'bulk', quantity: 12 }), item({ productId: 6, quantity: 8 })]);
    expect(shared.ok).toBe(true);
    expect((await quoteItems([item({ productId: 6, purchase: 'bulk', quantity: 12 }), item({ productId: 6, quantity: 9 })])).ok).toBe(false);
  });
});

describe('paisa prices (a % off)', () => {
  test('lines and the subtotal to the paisa, never rounded to whole rupees, without floating-point drift', async () => {
    const { lines, subtotal, ok } = await quoteItems([
      item({ productId: 7, purchase: 'bulk', quantity: 12 }),
      item({ productId: 7, quantity: 3 }),
      item({ productId: 8, quantity: 3 }),
    ]);
    expect(ok).toBe(true);
    expect(lines.map((line) => line.unitPrice)).toEqual([7.6, 85.5, 0.1]);
    expect(subtotal).toBe(348); // 91.20 + 256.50 + 0.30
    expect((await quoteItems([item({ productId: 8, quantity: 3 })])).subtotal).toBe(0.3); // not 0.30000000000000004
  });

  test('the price the customer saw is compared to the paisa', async () => {
    expect((await quoteItems([item({ productId: 7, quantity: 1, price: 85.5 })])).ok).toBe(true);
    const changed = await quoteItems([item({ productId: 7, quantity: 1, price: 86 })]);
    expect(changed.lines[0].problems).toEqual(['The price of “Eraser” has changed to ₨85.50.']);
  });
});

test("each unit's weight for delivery: a piece, a pack's own weight or its pieces', a size's own; none when unknown", async () => {
  const { lines } = await quoteItems([
    item({ productId: 9, quantity: 3 }),
    item({ productId: 9, purchase: 'pack', quantity: 2 }),
    item({ productId: 10, purchase: 'bulk', quantity: 12 }),
    item({ productId: 11, sizeId: 24, quantity: 1 }),
    item({ productId: 11, sizeId: 24, purchase: 'pack', quantity: 1 }),
    item({ productId: 3, quantity: 2 }),
  ]);
  expect(lines.map((line) => [line.title, line.weightGrams])).toEqual([
    ['Crayons', 120],
    ['Crayons (Pack of 6)', 650],
    ['Ruler (Bulk)', 40],
    ['Sketch Pad (A4)', 300],
    ['Sketch Pad (A4, Pack of 5)', 1500],
    ['Paper', null],
  ]);
});

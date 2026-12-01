import { COLUMNS, exportFileName, exportRows, planImport, RATES_LIST_INSTRUCTIONS, readTable, type ImportContext, type SheetRow } from '../product-sheet';
import type { ProductRow, SizeRow } from '../serializers';

const product = (fields: Partial<ProductRow>): ProductRow =>
  ({
    id: 1,
    name: 'Blue Ball Pen',
    slug: 'blue-ball-pen',
    category_id: 1,
    category_name: 'Stationery',
    description: 'A pen',
    status: 'published',
    featured: false,
    track_stock_quantity: true,
    colors: [],
    image: null,
    image_file_url: 'https://img.example/pen.jpg',
    purchasing_price: 30,
    selling_price: 50,
    discounted_price: null,
    has_discount: false,
    stock: 100,
    sell_single: true,
    sell_pack: false,
    pack_size: null,
    pack_price: null,
    pack_discounted_price: null,
    pack_has_discount: false,
    default_size_id: null,
    ...fields,
  }) as unknown as ProductRow;

const size = (fields: Partial<SizeRow>): SizeRow =>
  ({
    id: 11,
    product_id: 5,
    size_name: 'Small',
    size_code: 'S',
    sku: 'MS-S',
    status: 'active',
    stock: 15,
    selling_price: 200,
    discounted_price: null,
    has_discount: false,
    purchasing_price: 150,
    sell_single: true,
    sell_pack: true,
    pack_size: 10,
    pack_price: 1800,
    pack_discounted_price: 1700,
    pack_has_discount: true,
    ...fields,
  }) as unknown as SizeRow;

const pen = product({});
const markers = product({ id: 5, name: 'Marker Set', slug: 'marker-set', default_size_id: 12, stock: 0, selling_price: 220 });
const small = size({});
const medium = size({
  id: 12,
  size_name: 'Medium',
  size_code: 'M',
  sku: 'MS-M',
  stock: 30,
  selling_price: 250,
  sell_pack: false,
  pack_size: null,
  pack_price: null,
  pack_discounted_price: null,
  pack_has_discount: false,
});

const context = (): ImportContext => ({
  categories: [
    { id: 1, name: 'Stationery' },
    { id: 2, name: 'General Store' },
  ],
  products: new Map([
    [1, pen],
    [5, markers],
  ]),
  sizes: new Map([[5, [small, medium]]]),
  slugs: new Set(['blue-ball-pen', 'marker-set']),
  skus: new Map([
    ['ms-s', 5],
    ['ms-m', 5],
  ]),
});

const exported = () => exportRows([pen, markers], new Map([[5, [small, medium]]]));
const asTable = (rows: SheetRow[]) => [COLUMNS.map((column) => column.header), ...rows.map((row) => COLUMNS.map((column) => row[column.key] ?? null))];
const plan = (rows: SheetRow[]) => planImport(readTable(asTable(rows)).rows, context());

test('exports a product without sizes as one row and a product with sizes as a row per size', () => {
  const rows = exported();
  expect(rows).toHaveLength(3);
  expect(rows[0]).toMatchObject({
    product_id: 1,
    name: 'Blue Ball Pen',
    category: 'Stationery',
    stock: 100,
    single: 'Yes',
    single_price: 50,
    pack: 'No',
    image: 'https://img.example/pen.jpg',
  });
  expect(rows[1]).toMatchObject({
    product_id: 5,
    size_id: 11,
    size_name: 'Small',
    sku: 'MS-S',
    stock: 15,
    pack: 'Yes',
    pack_size: 10,
    pack_price: 1800,
    pack_discount: 1700,
    default_size: 'No',
  });
  expect(rows[2]).toMatchObject({ size_id: 12, size_name: 'Medium', stock: 30, default_size: 'Yes', pack: 'No' });
});

test('an unedited export imports as unchanged', () => {
  expect(plan(exported())).toMatchObject({ created: 0, updated: 0, unchanged: 2, errors: [], changes: [] });
});

test('a product with colors imports as unchanged, whatever order its stored colors keep their keys in', () => {
  // jsonb returns an object's keys shortest first ({hex, name}); the sheet reads {name, hex}.
  const colored = product({
    colors: [
      { hex: '#000000', name: 'Black' },
      { hex: '#1565c0', name: 'Blue' },
    ] as unknown as ProductRow['colors'],
  });
  const rows = exportRows([colored], new Map());
  expect(rows[0].colors).toBe('Black #000000; Blue #1565c0');
  const result = planImport(readTable(asTable(rows)).rows, { ...context(), products: new Map([[1, colored]]) });
  expect(result).toMatchObject({ errors: [], changes: [], unchanged: 1 });
});

test('edited stock, prices, packs and discounts update each size on its own', () => {
  const rows = exported();
  rows[0].stock = 80;
  rows[1] = { ...rows[1], stock: 20, pack_size: 12, pack_price: 2000, pack_discount: 1900, single_discount: 180 };
  const result = plan(rows);
  expect(result).toMatchObject({ updated: 2, unchanged: 0, errors: [] });
  const [penChange, markerChange] = result.changes;
  expect(penChange).toMatchObject({ id: 1, attrs: { stock: 80, selling_price: 50 } });
  expect(markerChange.sizes).toEqual([
    expect.objectContaining({
      id: 11,
      attrs: expect.objectContaining({ stock: 20, pack_size: 12, pack_price: 2000, pack_discounted_price: 1900, discounted_price: 180 }),
    }),
    expect.objectContaining({ id: 12, attrs: expect.objectContaining({ stock: 30 }) }),
  ]);
});

test('a row without Product ID adds a product; a row without Size ID adds a size', () => {
  const rows: SheetRow[] = [
    ...exported(),
    {
      product_id: null,
      name: 'Sticky Notes',
      category: 'General Store',
      stock: 50,
      single: 'Yes',
      single_price: 40,
      pack: 'Yes',
      pack_size: 5,
      pack_price: 180,
    },
    { ...exported()[1], size_id: null, size_name: 'Large', sku: 'MS-L', stock: 8 },
  ];
  const result = plan(rows);
  expect(result).toMatchObject({ created: 1, updated: 1, unchanged: 1, errors: [] });
  const added = result.changes.find((change) => change.id === null)!;
  expect(added.attrs).toMatchObject({ name: 'Sticky Notes', slug: 'sticky-notes', category_id: 2, stock: 50, sell_pack: true, pack_size: 5 });
  expect(result.changes.find((change) => change.id === 5)!.sizes.map((entry) => entry.id)).toEqual([11, 12, null]);
});

test('every problem is reported by row and nothing is applied', () => {
  const rows = exported();
  rows[0] = { ...rows[0], category: 'Toys', featured: 'maybe', single_discount: 60 };
  rows[1] = { ...rows[1], pack_size: 1, pack_price: null };
  rows[2] = { ...rows[2], sku: 'X-1', stock: -3 };
  const result = plan([...rows, { ...rows[2], size_id: 99, size_name: 'Huge', stock: 1 }]);
  expect(result.changes).toEqual([]);
  expect(result.errors).toEqual([
    { row: 2, message: "The category “Toys” doesn't exist. Create it first, or use one of: Stationery, General Store." },
    { row: 2, message: 'Featured must be Yes or No (it is “maybe”).' },
    { row: 2, message: 'The single piece discounted price must be less than the single piece price.' },
    // Row 3's empty Pack Price keeps the size's stored one.
    { row: 3, message: 'A pack must hold a whole number of at least 2 pieces.' },
    { row: 4, message: "Stock can't be less than 0." },
    { row: 5, message: "Size ID 99 isn't a size of Product 5. Leave Size ID empty to add a new size." },
  ]);
});

test('duplicates, disagreeing rows and missing columns are caught', () => {
  const rows = exported();
  expect(plan([rows[0], rows[0]]).errors).toEqual([
    { row: 3, message: 'Product 1 is listed more than once (rows 2, 3). Give each size a Size Name, or keep one row.' },
  ]);
  expect(plan([rows[1], { ...rows[2], name: 'Markers' }]).errors[0].message).toBe(
    'Product 5: rows 2, 3 have different Product Name. Use the same value on every row of the product.',
  );
  expect(plan([rows[1], { ...rows[2], sku: 'MS-S', size_id: null, size_name: 'Tiny' }]).errors).toEqual([
    { row: 3, message: 'Product 5: the size “Small” is listed more than once.' },
    { row: 3, message: 'The SKU “MS-S” is used on more than one row.' },
  ]);
  expect(
    readTable([
      ['Product ID', 'Product Name'],
      [1, 'Pen'],
    ]).errors[0].message,
  ).toMatch(/^The file is missing the columns “Category”, “Stock”/);
  expect(readTable([COLUMNS.map((column) => column.header)]).errors).toEqual([{ row: null, message: 'The file has no product rows.' }]);
});

// --- Matching rows without a Product ID, empty cells, stock and cost (added with name matching) ---

const planWith = (rows: SheetRow[], products: ProductRow[], sizes = new Map<number, SizeRow[]>()) =>
  planImport(readTable(asTable(rows)).rows, {
    ...context(),
    products: new Map(products.map((entry) => [entry.id, entry])),
    sizes,
  });
const newRow = (fields: SheetRow): SheetRow => ({
  product_id: null,
  category: 'Stationery',
  stock: 10,
  single: 'Yes',
  single_price: 20,
  pack: 'No',
  ...fields,
});

describe('rows without a Product ID', () => {
  test('a Product ID updates that product, whatever the row is called', () => {
    const result = plan([{ ...exported()[0], name: 'Blue Ball Pen (new)', stock: 80 }]);
    expect(result).toMatchObject({ created: 0, updated: 1, errors: [] });
    expect(result.changes[0]).toMatchObject({ id: 1, attrs: { name: 'Blue Ball Pen (new)', stock: 80 } });
  });

  test('the name of a product (capitals and spaces aside) updates it, and it keeps its name', () => {
    const result = plan([newRow({ name: '  blue   BALL pen ', stock: 60, single_price: 50 })]);
    expect(result).toMatchObject({ created: 0, updated: 1, errors: [] });
    expect(result.changes[0].id).toBe(1);
    expect(result.changes[0].attrs).toMatchObject({ name: 'Blue Ball Pen', stock: 60, description: 'A pen', purchasing_price: 30, selling_price: 50 });
    expect(result.changes[0].attrs).not.toHaveProperty('slug');
  });

  test('a name no product has adds a product; nothing else links a row to a product', () => {
    // Same category, price and stock as the pen, but another name: a new product.
    const result = plan([newRow({ name: 'Blue Gel Pen', stock: 100, single_price: 50 })]);
    expect(result).toMatchObject({ created: 1, updated: 0, errors: [] });
    expect(result.changes[0]).toMatchObject({ id: null, attrs: { name: 'Blue Gel Pen', slug: 'blue-gel-pen' } });
  });

  test('rows of a new product that differ only in capitals and spaces are one product', () => {
    const result = plan([newRow({ name: 'Sticky Notes', size_name: 'Small' }), newRow({ name: ' sticky  notes', size_name: 'Large' })]);
    expect(result).toMatchObject({ created: 1, errors: [] });
    expect(result.changes[0].sizes.map((entry) => entry.attrs.size_name)).toEqual(['Small', 'Large']);
  });

  test('a name several products share is refused, naming them', () => {
    const twin = product({ id: 7, name: 'blue ball pen', slug: 'blue-ball-pen-2' });
    const result = planWith([newRow({ name: 'Blue Ball Pen' })], [pen, twin]);
    expect(result.changes).toEqual([]);
    expect(result.errors).toEqual([{ row: 2, message: '“Blue Ball Pen” matches 2 products (IDs 1, 7). Put the Product ID of the one to update in this row.' }]);
    // With the Product ID it is clear.
    expect(planWith([newRow({ product_id: 7, name: 'Blue Ball Pen' })], [pen, twin]).errors).toEqual([]);
  });

  test('importing the same rows again adds nothing', () => {
    const rows = [newRow({ name: 'Sticky Notes', description: 'Yellow', stock: 50, single_price: 40 })];
    const first = plan(rows);
    expect(first.created).toBe(1);
    // As stored after the first import.
    const added = product({ id: 9, ...first.changes[0].attrs, discounted_price: null, has_discount: false, image_file_url: null } as Partial<ProductRow>);
    const again = planWith(rows, [pen, markers, added], new Map([[5, [small, medium]]]));
    expect(again).toMatchObject({ created: 0, updated: 0, unchanged: 1, errors: [] });
  });
});

describe('empty cells', () => {
  const stored = product({
    featured: true,
    status: 'draft',
    track_stock_quantity: false,
    colors: [{ name: 'Red', hex: '#D32F2F' }],
    sell_pack: true,
    pack_size: 10,
    pack_price: 450,
  });
  const bare: SheetRow = { product_id: 1, name: 'Blue Ball Pen', category: 'Stationery' };

  test('keep what a product has, on a row with its ID or its name', () => {
    for (const row of [bare, { ...bare, product_id: null }]) {
      expect(planWith([row], [stored])).toMatchObject({ created: 0, updated: 0, unchanged: 1, errors: [] });
    }
  });

  test('a value given still changes it, and an empty discount is still no discount', () => {
    const discounted = product({ discounted_price: 45, has_discount: true });
    const result = planWith([{ ...bare, featured: 'Yes', stock: 7 }], [discounted]);
    expect(result.changes[0].attrs).toMatchObject({ featured: true, stock: 7, description: 'A pen', selling_price: 50, discounted_price: null });
  });

  test('keep what a size has: code, SKU, cost, stock and selling (its pack discount is given: empty is none)', () => {
    const row: SheetRow = { product_id: 5, name: 'Marker Set', category: 'Stationery', size_id: 11, size_name: 'Small', pack_discount: 1700 };
    expect(plan([row, exported()[2]])).toMatchObject({ unchanged: 1, errors: [] });
    const cleared = plan([{ ...row, pack_discount: null }, exported()[2]]).changes[0].sizes[0];
    expect(cleared.attrs).toMatchObject({
      size_code: 'S',
      sku: 'MS-S',
      purchasing_price: 150,
      stock: 15,
      sell_pack: true,
      pack_price: 1800,
      pack_discounted_price: null,
    });
  });

  test('a new product still gets the defaults, and needs its prices', () => {
    const result = plan([newRow({ name: 'Ruler' }), newRow({ name: 'Pack Only', single: 'No', pack: 'Yes', pack_size: 6 })]);
    expect(result.errors).toEqual([{ row: 3, message: 'Enter the pack price.' }]);
    const ruler = plan([newRow({ name: 'Ruler' })]).changes[0].attrs;
    expect(ruler).toMatchObject({ status: 'published', featured: false, track_stock_quantity: true, colors: [], description: null, purchasing_price: 0 });
  });
});

describe('stock', () => {
  test('may be empty when Track Stock is No: a new product starts at 0', () => {
    const result = plan([newRow({ name: 'Paper Clips', track_stock: 'No', stock: null }), newRow({ name: 'Pins', track_stock: 'No', stock: 0 })]);
    expect(result.errors).toEqual([]);
    expect(result.changes.map((change) => [change.attrs.track_stock_quantity, change.attrs.stock])).toEqual([
      [false, 0],
      [false, 0],
    ]);
  });

  test('a new product that tracks stock needs it; a stored one keeps its count', () => {
    expect(plan([newRow({ name: 'Paper Clips', stock: null })]).errors).toEqual([{ row: 2, message: 'Stock is empty.' }]);
    expect(plan([newRow({ name: 'Paper Clips', size_name: 'Small', stock: '' })]).errors).toEqual([{ row: 2, message: 'Stock is empty.' }]);
    expect(plan([{ ...exported()[0], stock: null }])).toMatchObject({ unchanged: 1, errors: [] });
  });
});

describe('cost per piece', () => {
  test('two decimal places export and import exactly', () => {
    const cheap = product({ purchasing_price: '4.66' });
    const [row] = exportRows([cheap], new Map());
    expect(row.cost).toBe(4.66);
    expect(planWith([row], [cheap])).toMatchObject({ unchanged: 1, errors: [] });
    const result = planWith([{ ...row, cost: '12.50' }], [cheap]);
    expect(result.changes[0].attrs.purchasing_price).toBe(12.5);
    expect(planWith([{ ...row, cost: 99.99 }], [cheap]).changes[0].attrs.purchasing_price).toBe(99.99);
  });

  test("Excel's float noise is the 2 decimals it stands for; a third decimal is refused", () => {
    const [row] = exportRows([pen], new Map());
    expect(plan([{ ...row, cost: 4.659999999999999 }]).changes[0].attrs.purchasing_price).toBe(4.66);
    expect(plan([{ ...row, cost: '4.666' }]).errors).toEqual([{ row: 2, message: 'Cost Per Piece can have at most 2 decimal places (it is “4.666”).' }]);
    // A size's own cost too.
    expect(plan([exported()[1], { ...exported()[2], cost: 1.005 }]).errors[0].message).toMatch(/^Cost Per Piece can have at most 2 decimal places/);
  });
});

describe('pictures (Image Changed)', () => {
  const NEW = 'https://cdn.example.com/blue-pen-2.jpg';

  test('the export gives every row its picture link and Image Changed No', () => {
    for (const row of exported()) expect(row).toMatchObject({ image: 'https://img.example/pen.jpg', image_changed: 'No' });
    expect(exportRows([product({ image_file_url: null })], new Map())[0]).toMatchObject({ image: '', image_changed: 'No' });
  });

  test('Image Changed No (or empty, or an older file without the column) never touches the picture', () => {
    const rows = exported();
    rows[0] = { ...rows[0], image: NEW };
    expect(plan(rows)).toMatchObject({ unchanged: 2, changes: [], errors: [] });
    rows[0] = { ...rows[0], image_changed: null };
    expect(plan(rows)).toMatchObject({ unchanged: 2, changes: [], errors: [] });
    const legacy = COLUMNS.filter((column) => column.key !== 'image_changed' && column.key !== 'picture');
    const table = [legacy.map((column) => column.header), ...rows.map((row) => legacy.map((column) => row[column.key] ?? null))];
    expect(planImport(readTable(table).rows, context())).toMatchObject({ unchanged: 2, changes: [], errors: [] });
  });

  test('Image Changed Yes with a new link replaces the picture, and nothing else', () => {
    const rows = exported();
    rows[0] = { ...rows[0], image: NEW, image_changed: 'yes' };
    const result = plan(rows);
    expect(result).toMatchObject({ updated: 1, unchanged: 1, errors: [] });
    expect(result.changes[0]).toMatchObject({ id: 1, image: { source: NEW, row: 2 }, attrs: { stock: 100, selling_price: 50, description: 'A pen' } });
  });

  test('Image Changed Yes with the link already stored changes nothing', () => {
    const rows = exported();
    rows[0] = { ...rows[0], image_changed: 'Yes' };
    expect(plan(rows)).toMatchObject({ unchanged: 2, changes: [], errors: [] });
  });

  test('one row of a product with sizes is enough; rows giving two different pictures are refused', () => {
    const rows = exported();
    rows[2] = { ...rows[2], image: NEW, image_changed: 'Yes' };
    const result = plan(rows);
    expect(result.errors).toEqual([]);
    expect(result.changes).toEqual([expect.objectContaining({ id: 5, image: { source: NEW, row: 4 } })]);

    rows[1] = { ...rows[1], image: 'https://cdn.example.com/other.png', image_changed: 'Yes' };
    expect(plan(rows).errors).toEqual([
      { row: 3, message: 'Product 5: rows 3, 4 have different Image URL (with Image Changed Yes). Use the same value on every row of the product.' },
    ]);
  });

  test('a new product takes its picture when Image Changed is Yes, and none otherwise', () => {
    const row: SheetRow = { name: 'Sticky Notes', category: 'General Store', stock: 50, single: 'Yes', single_price: 40, pack: 'No', image: NEW };
    expect(plan([row]).changes[0].image).toBeUndefined();
    expect(plan([{ ...row, image_changed: 'Yes' }]).changes[0]).toMatchObject({ id: null, image: { source: NEW, row: 2 } });
  });

  test('a wrong value, a missing link, several links or something that is not a web link are refused (never a removal)', () => {
    const rows = exported();
    const problems = (row: SheetRow) => plan([row, ...rows.slice(1)]).errors.map((error) => error.message);
    expect(problems({ ...rows[0], image_changed: 'Maybe' })).toEqual(['Image Changed must be Yes or No (it is “Maybe”).']);
    expect(problems({ ...rows[0], image: '', image_changed: 'Yes' })).toEqual([
      'Image Changed is Yes but Image URL is empty. Put the link to the new picture in Image URL (to remove a picture, use the product form).',
    ]);
    expect(problems({ ...rows[0], image: `${NEW}; https://cdn.example.com/b.jpg`, image_changed: 'Yes' })).toEqual([
      'Image URL has more than one link. A product has one picture: keep the link to the one to show.',
    ]);
    expect(problems({ ...rows[0], image: 'C:\\Pictures\\pen.jpg', image_changed: 'Yes' })).toEqual([
      'Image URL must be a web link to a picture, starting with https:// (it is “C:\\Pictures\\pen.jpg”).',
    ]);
    expect(problems({ ...rows[0], image: 'ftp://files.example.com/pen.jpg', image_changed: 'Yes' })).toHaveLength(1);
  });
});

describe('descriptions', () => {
  test('bullet lines export with their line breaks and import back unchanged, Windows line breaks included', () => {
    const bulleted = product({ description: '• Blue ink\r\n• Smooth writing\r\n• Suitable for school use' });
    const rows = exportRows([bulleted], new Map());
    expect(rows[0].description).toBe('• Blue ink\n• Smooth writing\n• Suitable for school use');
    const result = planImport(readTable(asTable(rows)).rows, { ...context(), products: new Map([[1, bulleted]]) });
    expect(result).toMatchObject({ unchanged: 1, changes: [], errors: [] });
  });

  test("a description edited in Excel keeps its lines (Excel's _x000D_ removed)", () => {
    const rows = exported();
    rows[0] = { ...rows[0], description: '- Blue ink_x000D_\n- Smooth writing' };
    expect(plan(rows).changes[0].attrs.description).toBe('- Blue ink\n- Smooth writing');
  });
});

describe('export by category', () => {
  test('a product listed twice is exported once', () => {
    expect(exportRows([pen, markers, pen], new Map([[5, [small, medium]]])).map((row) => row.product_id)).toEqual([1, 5, 5]);
  });

  test('the file name says what was exported: every product, the categories, or how many', () => {
    expect(exportFileName([], '2026-10-21')).toBe('products_2026-10-21.xlsx');
    expect(exportFileName(['School Supplies'], '2026-10-21')).toBe('products_school-supplies_2026-10-21.xlsx');
    expect(exportFileName(['Pens', 'Art & Craft', 'Paper'], '2026-10-21')).toBe('products_pens+art-craft+paper_2026-10-21.xlsx');
    expect(exportFileName(['A', 'B', 'C', 'D'], '2026-10-21')).toBe('products_4-categories_2026-10-21.xlsx');
  });
});

describe('Rate Changes Frequently', () => {
  const marked = product({ rate_changes_frequently: true } as Partial<ProductRow>);

  test('is exported as Yes or No on every row of a product, and an untouched file is unchanged', () => {
    expect(exported().map((row) => row.rate_changes)).toEqual(['No', 'No', 'No']);
    const rows = exportRows([marked], new Map());
    expect(rows[0].rate_changes).toBe('Yes');
    expect(planWith(rows, [marked])).toMatchObject({ unchanged: 1, changes: [], errors: [] });
  });

  test('Yes marks a product and No clears it, changing nothing else', () => {
    const rows = exported();
    rows[0] = { ...rows[0], rate_changes: 'Yes' };
    const result = plan(rows);
    expect(result).toMatchObject({ updated: 1, unchanged: 1, errors: [] });
    expect(result.changes[0]).toMatchObject({ id: 1, attrs: { rate_changes_frequently: true, stock: 100, selling_price: 50, discounted_price: null } });
    const cleared = planWith([{ ...exportRows([marked], new Map())[0], rate_changes: 'No' }], [marked]);
    expect(cleared.changes[0].attrs).toMatchObject({ rate_changes_frequently: false, selling_price: 50 });
  });

  test('an empty cell, or an older file without the column, keeps what is stored', () => {
    const rows = exportRows([marked], new Map());
    expect(planWith([{ ...rows[0], rate_changes: null }], [marked])).toMatchObject({ unchanged: 1, changes: [], errors: [] });
    const legacy = COLUMNS.filter((column) => column.key !== 'rate_changes');
    const table = [legacy.map((column) => column.header), ...rows.map((row) => legacy.map((column) => row[column.key] ?? null))];
    expect(planImport(readTable(table).rows, { ...context(), products: new Map([[1, marked]]) })).toMatchObject({ unchanged: 1, changes: [], errors: [] });
  });

  test('a new product starts unmarked unless its row says Yes', () => {
    const result = plan([newRow({ name: 'Ruler' }), newRow({ name: 'Gold Pen', rate_changes: 'Yes' })]);
    expect(result.changes.map((change) => change.attrs.rate_changes_frequently)).toEqual([false, true]);
  });

  test('rows of one product must agree, and the value must be Yes or No', () => {
    const rows = exported();
    rows[1] = { ...rows[1], rate_changes: 'Yes' };
    expect(plan(rows).errors).toEqual([
      { row: 3, message: 'Product 5: rows 3, 4 have different Rate Changes Frequently. Use the same value on every row of the product.' },
    ]);
    rows[1] = { ...rows[1], rate_changes: 'often' };
    expect(plan(rows).errors).toEqual([{ row: 3, message: 'Rate Changes Frequently must be Yes or No (it is “often”).' }]);
  });

  test('one Yes on a product with sizes marks it (empty cells on its other rows keep agreeing)', () => {
    const rows = exported();
    rows[1] = { ...rows[1], rate_changes: 'Yes' };
    rows[2] = { ...rows[2], rate_changes: null };
    expect(plan(rows).changes).toEqual([expect.objectContaining({ id: 5, attrs: expect.objectContaining({ rate_changes_frequently: true }) })]);
  });

  test("the list's help sheet says what the list is, then gives the usual help", () => {
    expect(RATES_LIST_INSTRUCTIONS[0]).toBe('Frequently Changing Rates List');
    expect(RATES_LIST_INSTRUCTIONS.join(' ')).toContain('Rate Changes Frequently: Yes puts the product in the Frequently Changing Rates List');
  });
});

describe('the Brand column (added after the port)', () => {
  const brands = [
    { id: 7, name: 'Dollar' },
    { id: 8, name: 'Piano' },
  ];
  const withBrands = (rows: SheetRow[], products: ProductRow[] = [pen, markers]) =>
    planImport(readTable(asTable(rows)).rows, { ...context(), brands, products: new Map(products.map((entry) => [entry.id, entry])) });

  test('exports the brand by name; an unedited file with a brand imports as unchanged', () => {
    const branded = product({ brand_id: 7, brand_name: 'Dollar', brand_slug: 'dollar' });
    const rows = exportRows([branded], new Map());
    expect(rows[0].brand).toBe('Dollar');
    expect(withBrands(rows, [branded])).toMatchObject({ errors: [], changes: [], unchanged: 1 });
  });

  test('a brand name (any case) sets the brand; an empty cell keeps the stored one', () => {
    const [row] = exportRows([pen], new Map());
    const set = withBrands([{ ...row, brand: 'piano' }]);
    expect(set.errors).toEqual([]);
    expect(set.changes[0].attrs.brand_id).toBe(8);
    expect(withBrands([{ ...row, brand: null }])).toMatchObject({ changes: [], unchanged: 1 });
  });

  test('an unknown brand is refused, naming the ones there are', () => {
    const [row] = exportRows([pen], new Map());
    expect(withBrands([{ ...row, brand: 'Nope' }]).errors).toEqual([
      { row: 2, message: "The brand “Nope” doesn't exist. Add it in Catalog → Brands first, or use one of: Dollar, Piano." },
    ]);
  });
});

describe('percentage discounts in the workbook (added after the port)', () => {
  test('exported with the price they give; an unedited file imports as unchanged', () => {
    const tenOff = product({ discount_percent: 10, discounted_price: 45, has_discount: true });
    const [row] = exportRows([tenOff], new Map());
    expect(row).toMatchObject({ single_price: 50, single_discount: 45, single_discount_pct: 10 });
    const result = planImport(readTable(asTable([row])).rows, { ...context(), products: new Map([[1, tenOff]]) });
    expect(result).toMatchObject({ errors: [], changes: [], unchanged: 1 });
  });

  test('a percentage sets the discounted price from the price; an empty one leaves the discounted price column', () => {
    const [row] = exportRows([pen], new Map());
    const percent = plan([{ ...row, single_price: 60, single_discount_pct: '25' }]);
    expect(percent.errors).toEqual([]);
    expect(percent.changes[0].attrs).toMatchObject({ selling_price: 60, discounted_price: 45, discount_percent: 25 });
    const flat = plan([{ ...row, single_discount: 40, single_discount_pct: null }]);
    expect(flat.changes[0].attrs).toMatchObject({ discounted_price: 40, discount_percent: null });
  });

  test('a file without the percentage columns keeps the stored percentages', () => {
    const columns = COLUMNS.filter((column) => column.key !== 'single_discount_pct' && column.key !== 'pack_discount_pct');
    const [row] = exportRows([pen], new Map());
    const table = [columns.map((column) => column.header), columns.map((column) => (column.key === 'single_price' ? 70 : (row[column.key] ?? null)))];
    const result = planImport(readTable(table).rows, context());
    expect(result.errors).toEqual([]);
    expect(result.changes[0].attrs).not.toHaveProperty('discount_percent');
  });

  test('a bad percentage is refused', () => {
    const [row] = exportRows([pen], new Map());
    expect(plan([{ ...row, single_discount_pct: '120' }]).errors).toEqual([
      { row: 2, message: 'The single piece % off must be more than 0 and less than 100.' },
    ]);
  });
});

describe('Pack Or Bulk in the workbook (added after the port)', () => {
  test('exported; Bulk sets the mode and is checked in its own words; an empty cell keeps the mode', () => {
    const [row] = exportRows([pen], new Map());
    expect(row.pack_mode).toBe('Pack');
    const bulk = plan([{ ...row, pack: 'Yes', pack_mode: 'bulk', pack_size: 12, pack_price: 45 }]);
    expect(bulk.errors).toEqual([]);
    expect(bulk.changes[0].attrs).toMatchObject({ sell_pack: true, pack_mode: 'bulk', pack_size: 12, pack_price: 45 });
    expect(plan([{ ...row, pack: 'Yes', pack_mode: 'Bulk', pack_size: 1, pack_price: 45 }]).errors).toEqual([
      { row: 2, message: 'The bulk minimum quantity must be a whole number of at least 2.' },
    ]);
    expect(plan([{ ...row, pack_mode: 'crate' }]).errors).toEqual([{ row: 2, message: 'Pack Or Bulk must be Pack or Bulk (it is “crate”).' }]);
    expect(plan([{ ...row, pack_mode: null }])).toMatchObject({ changes: [], unchanged: 1 });
  });
});

describe('Weight (g) and Pack Weight (g)', () => {
  const weighed = product({ weight_grams: 120, pack_weight_grams: 650 } as Partial<ProductRow>);

  test('are exported per row, empty without a weight, and an untouched file is unchanged', () => {
    expect(COLUMNS.slice(-2).map((column) => column.header)).toEqual(['Weight (g)', 'Pack Weight (g)']);
    expect(exported().map((row) => [row.weight, row.pack_weight])).toEqual([
      [null, null],
      [null, null],
      [null, null],
    ]);
    const rows = exportRows([weighed], new Map());
    expect([rows[0].weight, rows[0].pack_weight]).toEqual([120, 650]);
    expect(planWith(rows, [weighed])).toMatchObject({ unchanged: 1, changes: [], errors: [] });
  });

  test('a weight sets it, for a product and for each size; an empty cell keeps the stored one', () => {
    const rows = exported();
    rows[0] = { ...rows[0], weight: 250, pack_weight: 2600 };
    rows[2] = { ...rows[2], weight: 90 };
    const result = plan(rows);
    expect(result.errors).toEqual([]);
    expect(result.changes[0].attrs).toMatchObject({ weight_grams: 250, pack_weight_grams: 2600 });
    expect(result.changes[1].sizes.map((entry) => entry.attrs.weight_grams)).toEqual([undefined, 90]);
    expect(planWith([{ ...exportRows([weighed], new Map())[0], weight: null }], [weighed])).toMatchObject({ unchanged: 1, changes: [] });
  });

  test('whole grams from 1 to 100 kg', () => {
    for (const weight of [12.5, 0, 100001, 'heavy']) {
      const rows = exported();
      rows[0] = { ...rows[0], weight };
      expect(plan(rows).errors.length).toBeGreaterThan(0);
    }
  });
});

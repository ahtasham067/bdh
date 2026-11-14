import ExcelJS from 'exceljs';
import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, adminToken, chooseCategory, cloudinaryCalls, fitsWidth, loginAdmin, resetData } from './support';

// The product workbook: exported, edited as in Excel (stock, prices, packs, discounts, a new size, a
// new product), imported back without duplicates; an invalid file changes nothing and lists every
// problem by row.
// Each test builds on the one before it (a failure skips the rest rather than rerunning on reset data).
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);

async function download(page: Page, categories: string[] = [], button = 'Download Excel file'): Promise<{ path: string; name: string }> {
  await page.goto('/admin/import-export');
  for (const category of categories) await chooseCategory(page, category, '#export-categories');
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: button }).click();
  const file = await downloading;
  const path = test.info().outputPath(`${Date.now()}-${file.suggestedFilename()}`);
  await file.saveAs(path);
  return { path, name: file.suggestedFilename() };
}

async function upload(page: Page, path: string, name = 'products.xlsx'): Promise<void> {
  await page.goto('/admin/import-export');
  await page.locator('#import-file').setInputFiles({ name, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: await import('node:fs').then((fs) => fs.readFileSync(path)) });
  await page.getByRole('button', { name: 'Import file' }).click();
}

/** The Products sheet with helpers to find a row and set a cell by its column header. */
async function openSheet(path: string) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(path);
  const sheet = workbook.getWorksheet('Products')!;
  const headers = (sheet.getRow(1).values as unknown[]).map((value) => String(value ?? ''));
  const column = (header: string) => {
    const index = headers.indexOf(header);
    if (index < 0) throw new Error(`no column ${header}`);
    return index;
  };
  // Rows with values (the Yes/No drop-downs reach empty rows further down, which rowCount counts).
  const rowOf = (product: string, sizeName?: string) => {
    for (let number = 2; number <= sheet.actualRowCount; number += 1) {
      const row = sheet.getRow(number);
      if (row.getCell(column('Product Name')).text === product && (sizeName === undefined || row.getCell(column('Size Name')).text === sizeName)) return row;
    }
    throw new Error(`no row for ${product} ${sizeName ?? ''}`);
  };
  const set = (row: ExcelJS.Row, values: Record<string, string | number | null>) => {
    for (const [header, value] of Object.entries(values)) row.getCell(column(header)).value = value;
  };
  const addRow = (values: Record<string, string | number | null>) => {
    const row = sheet.getRow(sheet.actualRowCount + 1);
    set(row, values);
    row.commit();
    return row;
  };
  /** A row's values in some columns, as they are. */
  const values = (row: ExcelJS.Row, headers: string[]) =>
    Object.fromEntries(headers.map((header) => [header, row.getCell(column(header)).value as string | number | null]));
  const rows = () => {
    const list: Record<string, string>[] = [];
    for (let number = 2; number <= sheet.actualRowCount; number += 1) {
      const row = sheet.getRow(number);
      list.push(Object.fromEntries(headers.slice(1).map((header, index) => [header, row.getCell(index + 1).text])));
    }
    return list;
  };
  return { workbook, sheet, rowOf, set, addRow, values, rows, save: (to: string) => workbook.xlsx.writeFile(to) };
}

async function product(page: Page, id: number) {
  return (await page.request.get(`/api/products/${id}?include_sizes=true`)).json();
}

test('an export imports back unchanged, and an edited one updates exactly what changed', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  const { path, name } = await download(page);
  expect(name).toMatch(/^products_\d{4}-\d{2}-\d{2}\.xlsx$/);

  const sheet = await openSheet(path);
  // One row per product without sizes, one per size (inactive ones too).
  const rows = sheet.rows();
  expect(rows.filter((row) => row['Product Name'] === 'Marker Set').map((row) => row['Size Name'])).toEqual(['Small', 'Medium', 'Extra Large']);
  expect(sheet.rowOf('Blue Ball Pen')).toBeTruthy();
  // A discount of 0 (Glue Stick) or equal to the price (Price Match Pen) is no discount.
  expect(sheet.rows().find((row) => row['Product Name'] === 'Glue Stick')!['Single Discounted Price']).toBe('');
  expect(sheet.rows().find((row) => row['Product Name'] === 'Price Match Pen')!['Single Discounted Price']).toBe('');

  await upload(page, path);
  await expect(page.locator('main').getByRole('status').filter({ hasText: 'Import complete' })).toContainText('Import complete: 15 unchanged.');

  // As an admin would in Excel: stock, a discount, a pack for one size, a new size, a new product.
  sheet.set(sheet.rowOf('Blue Ball Pen'), { Stock: 77, 'Single Discounted Price': 45 });
  sheet.set(sheet.rowOf('Marker Set', 'Small'), { Stock: 12, Pack: 'Yes', 'Pieces Per Pack': 10, 'Pack Price': 1800, 'Pack Discounted Price': 1700 });
  // A new size: the product's own columns as on its other rows, and an empty Size ID.
  const shared = ['Product ID', 'Product Name', 'Category', 'Description', 'Status', 'Featured', 'Track Stock', 'Colors'];
  sheet.addRow({
    ...sheet.values(sheet.rowOf('Marker Set', 'Small'), shared),
    'Size Name': 'Large',
    'Size Code': 'L',
    SKU: 'MS-L',
    Stock: 6,
    'Single Piece': 'Yes',
    'Single Price': 280,
    Pack: 'No',
  });
  sheet.addRow({
    'Product Name': 'E2E Import Pens',
    Category: 'Stationery',
    Description: 'From the workbook',
    Status: 'published',
    Colors: 'Black #000000; Blue #1565C0',
    'Cost Per Piece': 15,
    Stock: 30,
    'Single Piece': 'Yes',
    'Single Price': 25,
    Pack: 'Yes',
    'Pieces Per Pack': 12,
    'Pack Price': 280,
  });
  const edited = test.info().outputPath('edited.xlsx');
  await sheet.save(edited);
  await upload(page, edited);
  await expect(page.locator('main').getByRole('status').filter({ hasText: 'Import complete' })).toContainText(
    'Import complete: 1 product added, 2 updated, 13 unchanged.',
  );

  const pen = await product(page, 1);
  expect(pen).toMatchObject({ stock: 77, price: '45.0', sellingPrice: '50.0', hasDiscount: true });
  const markers = await product(page, 5);
  expect(markers.sizes.map((entry: { sizeName: string }) => entry.sizeName)).toEqual(['Small', 'Medium', 'Large']);
  expect(markers.sizes[0]).toMatchObject({ stock: 12, sellPack: true, packSize: 10, packPrice: '1700.0', packSellingPrice: '1800.0' });
  expect(markers.sizes[2]).toMatchObject({ sizeCode: 'L', sku: 'MS-L', stock: 6, price: '280.0' });
  const listed = await (await page.request.get('/api/products?search=E2E%20Import&include_sizes=true')).json();
  expect(listed.products).toHaveLength(1);
  expect(listed.products[0]).toMatchObject({
    name: 'E2E Import Pens',
    slug: 'e2e-import-pens',
    stock: 30,
    price: '25.0',
    sellPack: true,
    packSize: 12,
    packPrice: '280.0',
    colors: [{ name: 'Black', hex: '#000000' }, { name: 'Blue', hex: '#1565C0' }],
  });

  // Exported again and imported again: nothing is added twice.
  const again = await download(page);
  await upload(page, again.path);
  await expect(page.locator('main').getByRole('status').filter({ hasText: 'Import complete' })).toContainText('Import complete: 16 unchanged.');
  const all = await (await page.request.get('/api/products?perPage=100')).json();
  expect(all.pagination.totalCount).toBe(16);
});

test('an invalid file changes nothing and lists every problem by row', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  const { path } = await download(page);
  const sheet = await openSheet(path);
  const pen = sheet.rowOf('Blue Ball Pen');
  sheet.set(pen, { Stock: -3 });
  const eraser = sheet.rowOf('Eraser');
  sheet.set(eraser, { Category: 'Toys', 'Single Discounted Price': 25 });
  const small = sheet.rowOf('Marker Set', 'Small');
  sheet.set(small, { Pack: 'Yes', 'Pieces Per Pack': 1, 'Pack Price': null });
  // A good change on another row is not applied either.
  sheet.set(sheet.rowOf('Stapler'), { Stock: 99 });
  const broken = test.info().outputPath('broken.xlsx');
  await sheet.save(broken);

  await upload(page, broken);
  const main = page.locator('main');
  await expect(main.getByRole('alert')).toContainText('Nothing was imported');
  await expect(main.getByRole('alert')).toContainText('The import file contains invalid data. Nothing was changed');
  const problems = await main.locator('table tbody tr').evaluateAll((rows) => rows.map((row) => Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent?.trim())));
  expect(problems).toEqual(
    expect.arrayContaining([
      [String(pen.number), "Stock can't be less than 0."],
      [String(eraser.number), expect.stringContaining('The category “Toys” doesn\'t exist.')],
      [String(eraser.number), 'The single piece discounted price must be less than the single piece price.'],
      [String(small.number), 'A pack must hold a whole number of at least 2 pieces.'],
    ]),
  );
  // The empty Pack Price keeps the size's stored one (set by the first test), so it is no problem.
  expect(problems).toHaveLength(4);

  expect((await product(page, 1)).stock).toBe(77);
  expect((await product(page, 8)).stock).toBe(0);
});

test('export by category, and files that are not product workbooks', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  const { path, name } = await download(page, ['General Store']);
  expect(name).toMatch(/^products_general-store_\d{4}-\d{2}-\d{2}\.xlsx$/);
  const sheet = await openSheet(path);
  expect(new Set(sheet.rows().map((row) => row.Category))).toEqual(new Set(['General Store']));
  expect(sheet.workbook.getWorksheet('How to use')).toBeTruthy();

  // A sheet without the needed columns.
  const other = new ExcelJS.Workbook();
  other.addWorksheet('Sheet1').addRow(['Name', 'Price']);
  other.getWorksheet('Sheet1')!.addRow(['Pen', 10]);
  const unrelated = test.info().outputPath('unrelated.xlsx');
  await other.xlsx.writeFile(unrelated);
  await upload(page, unrelated);
  await expect(page.locator('main').getByRole('alert')).toContainText('Nothing was imported');
  await expect(page.locator('main table')).toContainText('The file is missing the columns “Product ID”, “Product Name”, “Category”');
});

test('a row without Product ID updates the product of that name, and a new name adds one, once', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  // Costs are in the admin's product JSON only.
  const headers = { Authorization: `Bearer ${await adminToken(page.request)}` };
  const adminProduct = async (id: number) => (await page.request.get(`/api/products/${id}`, { headers })).json();
  const search = async (name: string) => (await (await page.request.get(`/api/products?search=${encodeURIComponent(name)}`, { headers })).json()).products;
  // A hand-made file: the export's columns, and rows typed without Product IDs.
  const { path } = await download(page);
  const exported = await openSheet(path);
  const columns = (exported.sheet.getRow(1).values as unknown[]).slice(1).map((value) => String(value ?? ''));
  const handMade = async (rows: Record<string, string | number | null>[], file: string) => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Products');
    sheet.addRow(columns);
    for (const row of rows) sheet.addRow(columns.map((column) => row[column] ?? null));
    const to = test.info().outputPath(file);
    await workbook.xlsx.writeFile(to);
    return to;
  };
  const rows: Record<string, string | number | null>[] = [
    // Glue Stick, typed in another case and with extra spaces; its description and colors are left empty.
    { 'Product Name': '  glue   STICK ', Category: 'General Store', 'Cost Per Piece': 4.66, Stock: 44, 'Single Piece': 'Yes', 'Single Price': 60, Pack: 'No' },
    // A new product that doesn't track stock: Stock may be empty.
    { 'Product Name': 'E2E Hand Pen', Category: 'Stationery', 'Track Stock': 'No', 'Cost Per Piece': 12.5, 'Single Piece': 'Yes', 'Single Price': 30, Pack: 'No' },
  ];
  const file = await handMade(rows, 'hand-made.xlsx');
  await upload(page, file);
  await expect(page.locator('main').getByRole('status').filter({ hasText: 'Import complete' })).toContainText('Import complete: 1 product added, 1 updated.');

  const glue = await adminProduct(4);
  expect(glue).toMatchObject({ name: 'Glue Stick', description: 'Glue Stick description', stock: 44, purchasingPrice: '4.66' });
  const listed = await search('E2E Hand Pen');
  expect(listed).toHaveLength(1);
  expect(listed[0]).toMatchObject({ stock: 0, trackStockQuantity: false, inStock: true, purchasingPrice: '12.5' });

  // The same file again: found by name, nothing added twice.
  await upload(page, file);
  await expect(page.locator('main').getByRole('status').filter({ hasText: 'Import complete' })).toContainText('Import complete: 2 unchanged.');
  expect(await search('E2E Hand Pen')).toHaveLength(1);

  // The cost's decimals survive an export and an import.
  const again = await openSheet((await download(page)).path);
  expect(again.values(again.rowOf('Glue Stick'), ['Cost Per Piece'])).toEqual({ 'Cost Per Piece': 4.66 });
  await upload(page, (await download(page)).path);
  await expect(page.locator('main').getByRole('status').filter({ hasText: 'Import complete' })).toContainText('unchanged');
  expect((await adminProduct(4)).purchasingPrice).toBe('4.66');

  // A name two products share is refused; a third decimal too. Nothing changes.
  const twin = await page.request.post('/api/products', {
    headers,
    multipart: { 'product[name]': 'glue stick', 'product[category_id]': String(glue.categoryId), 'product[selling_price]': '55', 'product[purchasing_price]': '20', 'product[stock]': '5' },
  });
  expect(twin.status()).toBe(201);
  const twinId = (await twin.json()).id;
  await upload(page, await handMade([{ ...rows[0], Stock: 1 }, { ...rows[1], 'Cost Per Piece': 4.666 }], 'ambiguous.xlsx'));
  await expect(page.locator('main').getByRole('alert')).toContainText('Nothing was imported');
  await expect(page.locator('main table')).toContainText(`“glue STICK” matches 2 products (IDs 4, ${twinId}). Put the Product ID of the one to update in this row.`);
  await expect(page.locator('main table')).toContainText('Cost Per Piece can have at most 2 decimal places (it is “4.666”).');
  expect((await adminProduct(4)).stock).toBe(44);
});

test('the export shows each picture; Image Changed Yes replaces one, and a bad link changes nothing', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  const { path } = await download(page);
  // Red Notebook's picture link isn't on Cloudinary: the file says so, and so does the page.
  await expect(page.locator('main').getByRole('status').filter({ hasText: 'The file is ready' })).toContainText(
    "1 picture couldn't be added to it; its link is in the Image URL column.",
  );
  const sheet = await openSheet(path);
  const headers = (sheet.sheet.getRow(1).values as unknown[]).map((value) => String(value ?? ''));
  expect(headers.slice(headers.indexOf('Image URL'), headers.indexOf('Image URL') + 3)).toEqual(['Image URL', 'Image Changed', 'Picture']);
  const pen = sheet.rowOf('Blue Ball Pen');
  expect(sheet.values(pen, ['Image Changed'])).toEqual({ 'Image Changed': 'No' });
  const oldLink = String(sheet.values(pen, ['Image URL'])['Image URL']);
  expect(oldLink).toMatch(/^https:\/\/res\.cloudinary\.com\/parity\/image\/upload\//);
  // One picture each for Blue Ball Pen and Marker Set, placed on each of their rows (three sizes).
  const pictureColumn = headers.indexOf('Picture') - 1;
  const placed = sheet.sheet.getImages().filter((image) => image.range.tl.nativeCol === pictureColumn);
  expect(placed.map((image) => image.range.tl.nativeRow + 1)).toEqual(
    expect.arrayContaining([pen.number, sheet.rowOf('Marker Set', 'Small').number, sheet.rowOf('Marker Set', 'Medium').number]),
  );
  expect(new Set(placed.map((image) => image.imageId)).size).toBe(2);
  // Big enough to see: 150 px square, never stretched, in a row and a column that hold it.
  for (const image of placed) expect((image.range as unknown as { ext?: { width: number; height: number } }).ext).toEqual({ width: 150, height: 150 });
  expect(sheet.sheet.getRow(pen.number).height).toBe(120);
  expect(sheet.sheet.getColumn(headers.indexOf('Picture')).width).toBe(23);
  expect(sheet.values(sheet.rowOf('Red Notebook'), ['Picture'])).toEqual({ Picture: 'Picture not available (link in Image URL)' });
  // A product without a picture: an empty link and no picture.
  expect(sheet.rows().find((row) => row['Product Name'] === 'Geometry Box')).toMatchObject({ 'Image URL': '', 'Image Changed': 'No', Picture: '' });

  // A good link and one that leads nowhere: nothing changes, the good upload is deleted again.
  const NEW = 'https://cdn.example.com/blue-ball-pen-new.jpg';
  sheet.set(pen, { 'Image URL': NEW, 'Image Changed': 'Yes' });
  sheet.set(sheet.rowOf('Geometry Box'), { 'Image URL': 'https://cdn.example.com/missing-box.jpg', 'Image Changed': 'Yes' });
  const both = test.info().outputPath('pictures-bad.xlsx');
  await sheet.save(both);
  await upload(page, both);
  const main = page.locator('main');
  await expect(main.getByRole('alert')).toContainText("Some pictures couldn't be loaded, so nothing was changed");
  await expect(main.locator('table')).toContainText("The picture at “https://cdn.example.com/missing-box.jpg” couldn't be loaded (nothing was found at that link).");
  expect((await product(page, 1)).image).toBe(oldLink);
  const goodUpload = (await cloudinaryCalls()).find((call) => call.action === 'upload' && call.source === NEW)!;
  expect(goodUpload).toBeTruthy();
  await expect.poll(async () => (await cloudinaryCalls()).some((call) => call.action === 'destroy' && call.publicId === goodUpload.publicId)).toBe(true);

  // Yes without a link is refused, never a removal.
  sheet.set(sheet.rowOf('Geometry Box'), { 'Image URL': null });
  const empty = test.info().outputPath('pictures-empty.xlsx');
  await sheet.save(empty);
  await upload(page, empty);
  await expect(main.locator('table')).toContainText('Image Changed is Yes but Image URL is empty.');

  // The good link alone: the picture is replaced, and the old one deleted after the answer.
  sheet.set(sheet.rowOf('Geometry Box'), { 'Image Changed': 'No' });
  const good = test.info().outputPath('pictures-good.xlsx');
  await sheet.save(good);
  await upload(page, good);
  await expect(main.getByRole('status').filter({ hasText: 'Import complete' })).toContainText('1 picture replaced.');
  const replaced = await product(page, 1);
  expect(replaced.image).toMatch(/^https:\/\/res\.cloudinary\.com\/parity\/image\/upload\/v1\/bdh\/parity\/[a-z0-9]{28}\.jpg$/);
  expect(replaced.stock).toBe(77);
  const oldPublicId = /\/v1\/(.+)\.\w+$/.exec(oldLink)![1];
  await expect.poll(async () => (await cloudinaryCalls()).some((call) => call.action === 'destroy' && call.publicId === oldPublicId)).toBe(true);

  // The new picture shows in the next export, with Image Changed back to No.
  const after = await openSheet((await download(page)).path);
  expect(after.values(after.rowOf('Blue Ball Pen'), ['Image URL', 'Image Changed'])).toEqual({ 'Image URL': replaced.image, 'Image Changed': 'No' });
});

/** Product JSON as the admin sees it (with the cost and the rate marker). */
async function asAdmin(page: Page, path: string) {
  return (await page.request.get(path, { headers: { Authorization: `Bearer ${await adminToken(page.request)}` } })).json();
}

/** Each row's product and size, to find a row exported twice. */
const rowKeys = (rows: Record<string, string>[]) => rows.map((row) => `${row['Product ID']}/${row['Size ID']}`);

test('export by one, several or every category, with a searchable picker; an empty choice says so', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  const main = page.locator('main');

  // Two categories in one file: only their products, each once. The chips and the file name follow
  // the picker's order (newest category first), not the order they were picked in.
  const two = await download(page, ['General Store', 'Legacy Category']);
  expect(two.name).toMatch(/^products_legacy-category\+general-store_\d{4}-\d{2}-\d{2}\.xlsx$/);
  await expect(main.getByRole('status').filter({ hasText: 'The file is ready' })).toContainText('(2 categories)');
  await expect(main.getByRole('list', { name: 'Chosen categories' }).getByRole('button')).toHaveText(['Legacy Category', 'General Store', 'Clear']);
  const rows = (await openSheet(two.path)).rows();
  expect(new Set(rows.map((row) => row.Category))).toEqual(new Set(['General Store', 'Legacy Category']));
  expect(rows.map((row) => row['Product Name'])).toEqual(expect.arrayContaining(['Glue Stick', 'Eraser', 'Sketch Pad', 'Legacy Product']));
  expect(new Set(rowKeys(rows)).size).toBe(rows.length);

  // Every category: nothing chosen.
  const all = await download(page);
  expect(all.name).toMatch(/^products_\d{4}-\d{2}-\d{2}\.xlsx$/);
  const everything = (await openSheet(all.path)).rows();
  expect(new Set(everything.map((row) => row.Category))).toEqual(new Set(['Stationery', 'General Store', 'Legacy Category', 'Shadowed Category', 'Shadowing Category']));
  expect(new Set(rowKeys(everything)).size).toBe(everything.length);

  // The picker: typing narrows the list, a name no category has says so, Clear starts again.
  await page.locator('#export-categories').click();
  const search = page.getByRole('combobox', { name: 'Search categories' });
  await search.fill('sup');
  await expect(page.getByRole('listbox').getByRole('option')).toHaveText(['Art Supplies']);
  await search.fill('zzz');
  await expect(page.getByText('No category found.')).toBeVisible();
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(0);
  // Keyboard: the first match is highlighted, Enter ticks it, and the list stays open for more.
  await search.fill('store');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('option', { name: 'General Store' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('#export-categories')).toHaveText('General Store');
  await main.getByRole('list', { name: 'Chosen categories' }).getByRole('button', { name: 'Clear' }).click();
  await expect(page.locator('#export-categories')).toHaveText('All categories');

  // A category without products: a message, and no file.
  let downloads = 0;
  page.on('download', () => (downloads += 1));
  await chooseCategory(page, 'Art Supplies', '#export-categories');
  await page.getByRole('button', { name: 'Download Excel file' }).click();
  await expect(main.getByRole('alert')).toContainText('The category “Art Supplies” has no products to export.');
  // Nothing is marked yet: the rates list says so too, instead of an empty file.
  await page.getByRole('button', { name: 'Download Frequently Changing Rates List' }).click();
  await expect(main.getByRole('alert').filter({ hasText: 'Rate changes frequently' })).toContainText(
    'No products are marked “Rate changes frequently”. Tick it in a product’s form, or set Rate Changes Frequently to Yes in the product file.',
  );
  expect(downloads).toBe(0);

  // A category that no longer exists (e.g. deleted in another tab) is refused by the server too.
  const gone = await page.request.get('/api/admin/products/export?categories[]=Nope', { headers: { Authorization: `Bearer ${await adminToken(page.request)}` } });
  expect(gone.status()).toBe(422);
  expect((await gone.json()).message).toBe('The category “Nope” no longer exists. Reload the page and choose again.');
});

test('the product form finds a category by typing, and marks a rate that changes often', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  const before = await asAdmin(page, '/api/products/7');

  // A new product: unmarked by default; the category picked with the keyboard.
  await page.goto('/admin/products/new');
  const flag = page.getByRole('checkbox', { name: 'Rate changes frequently' });
  await expect(flag).not.toBeChecked();
  await page.locator('#category').click();
  const search = page.getByRole('combobox', { name: 'Search categories' });
  await search.fill('qqq');
  await expect(page.getByText('No category found.')).toBeVisible();
  await search.fill('stat');
  await expect(page.getByRole('listbox').getByRole('option')).toHaveText(['Stationery']);
  await page.keyboard.press('Enter');
  await expect(search).toBeHidden();
  await expect(page.locator('#category')).toHaveText('Stationery');
  await page.locator('#name').fill('E2E Gold Pen');
  await page.locator('#stock').fill('9');
  await page.locator('#cost').fill('300');
  await page.locator('#product-price').fill('450');
  await flag.check();
  await page.getByRole('button', { name: 'Create product' }).click();
  await expect(page).toHaveURL('/admin/products');
  const [gold] = (await asAdmin(page, '/api/products?search=E2E%20Gold%20Pen')).products;
  expect(gold).toMatchObject({ name: 'E2E Gold Pen', category: 'Stationery', rateChangesFrequently: true, price: '450.0' });
  // The admin list says so; customers never see the marker.
  await page.locator('#product-search').fill('E2E Gold Pen');
  await expect(page.locator('main table').getByText('Rate changes often')).toBeVisible();
  const [publicGold] = (await (await page.request.get('/api/products?search=E2E%20Gold%20Pen')).json()).products;
  expect(publicGold).not.toHaveProperty('rateChangesFrequently');

  // An existing product: unmarked, then marked; its category, prices and stock stay as they were.
  await page.goto('/admin/products/7');
  await expect(page.locator('#category')).toHaveText('General Store');
  await expect(flag).not.toBeChecked();
  await flag.check();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL('/admin/products');
  await page.goto('/admin/products/7');
  await expect(flag).toBeChecked();
  const marked = await asAdmin(page, '/api/products/7');
  expect(marked).toEqual({ ...before, rateChangesFrequently: true });

  // Unmarked again, after a reload too.
  await flag.uncheck();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL('/admin/products');
  await page.goto('/admin/products/7');
  await expect(flag).not.toBeChecked();
  expect(await asAdmin(page, '/api/products/7')).toEqual(before);

  // Marked again for the next test.
  await flag.check();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL('/admin/products');
});

test('the Frequently Changing Rates List holds only marked products, and its column round-trips', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  const main = page.locator('main');

  // Marker Set (with sizes) marked by the product file: Yes on its rows.
  const { path } = await download(page);
  const sheet = await openSheet(path);
  expect(sheet.values(sheet.rowOf('Eraser'), ['Rate Changes Frequently'])).toEqual({ 'Rate Changes Frequently': 'Yes' });
  expect(sheet.values(sheet.rowOf('Blue Ball Pen'), ['Rate Changes Frequently'])).toEqual({ 'Rate Changes Frequently': 'No' });
  for (const size of ['Small', 'Medium', 'Extra Large', 'Large']) sheet.set(sheet.rowOf('Marker Set', size), { 'Rate Changes Frequently': 'Yes' });
  const marking = test.info().outputPath('marking.xlsx');
  await sheet.save(marking);
  await upload(page, marking);
  await expect(main.getByRole('status').filter({ hasText: 'Import complete' })).toContainText('1 updated');
  const markers = await asAdmin(page, '/api/products/5?include_sizes=true');
  expect(markers.rateChangesFrequently).toBe(true);

  // The list: the three marked products from two categories, a row per size, nothing else, nothing twice.
  const list = await download(page, [], 'Download Frequently Changing Rates List');
  expect(list.name).toMatch(/^frequently-changing-rates_\d{4}-\d{2}-\d{2}\.xlsx$/);
  await expect(main.getByRole('status').filter({ hasText: 'The file is ready' })).toContainText(list.name);
  const listed = await openSheet(list.path);
  const rows = listed.rows();
  expect(rows.map((row) => `${row['Product Name']} ${row['Size Name']}`.trim()).sort()).toEqual(
    ['E2E Gold Pen', 'Eraser', 'Marker Set Extra Large', 'Marker Set Large', 'Marker Set Medium', 'Marker Set Small'].sort(),
  );
  expect(new Set(rows.map((row) => row['Rate Changes Frequently']))).toEqual(new Set(['Yes']));
  expect(new Set(rows.map((row) => row.Category))).toEqual(new Set(['Stationery', 'General Store']));
  expect(new Set(rowKeys(rows)).size).toBe(rows.length);
  expect(String(listed.workbook.getWorksheet('How to use')!.getCell(1, 1).value)).toBe('Frequently Changing Rates List');

  // Imported back as it is: nothing changes.
  await upload(page, list.path);
  await expect(main.getByRole('status').filter({ hasText: 'Import complete' })).toContainText('Import complete: 3 unchanged.');

  // No clears a product, an empty cell keeps it, and a new price applies as usual.
  const eraserBefore = await asAdmin(page, '/api/products/7');
  listed.set(listed.rowOf('Eraser'), { 'Rate Changes Frequently': 'No' });
  listed.set(listed.rowOf('E2E Gold Pen'), { 'Rate Changes Frequently': null, 'Single Price': 480 });
  const edited = test.info().outputPath('rates-edited.xlsx');
  await listed.save(edited);
  await upload(page, edited);
  await expect(main.getByRole('status').filter({ hasText: 'Import complete' })).toContainText('Import complete: 2 updated, 1 unchanged.');
  const eraser = await asAdmin(page, '/api/products/7');
  expect(eraser).not.toHaveProperty('rateChangesFrequently');
  expect({ ...eraser, rateChangesFrequently: true }).toEqual(eraserBefore);
  const [gold] = (await asAdmin(page, '/api/products?search=E2E%20Gold%20Pen')).products;
  expect(gold).toMatchObject({ rateChangesFrequently: true, price: '480.0' });

  const after = (await openSheet((await download(page, [], 'Download Frequently Changing Rates List')).path)).rows();
  expect([...new Set(after.map((row) => row['Product Name']))].sort()).toEqual(['E2E Gold Pen', 'Marker Set']);
});

test('the pickers and the export card fit a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  const inside = async (selector: string) => {
    const box = (await page.locator(selector).boundingBox())!;
    return box.x >= 0 && box.x + box.width <= 390;
  };

  await page.goto('/admin/import-export');
  await chooseCategory(page, 'General Store', '#export-categories');
  await chooseCategory(page, 'Stationery', '#export-categories');
  await page.locator('#export-categories').click();
  await expect(page.locator('[data-slot="popover-content"]')).toBeVisible();
  expect(await inside('[data-slot="popover-content"]')).toBe(true);
  expect(await fitsWidth(page)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Download Frequently Changing Rates List' })).toBeVisible();
  expect(await inside('button:has-text("Download Frequently Changing Rates List")')).toBe(true);
  expect(await fitsWidth(page)).toBe(true);

  await page.goto('/admin/products/4');
  await page.locator('#category').click();
  await expect(page.locator('[data-slot="popover-content"]')).toBeVisible();
  expect(await inside('[data-slot="popover-content"]')).toBe(true);
  await page.getByRole('option', { name: 'Stationery' }).click();
  await expect(page.locator('#category')).toHaveText('Stationery');
  expect(await fitsWidth(page)).toBe(true);
});

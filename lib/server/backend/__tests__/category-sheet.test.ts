import { CATEGORY_COLUMNS, categoryExportRows, planCategoryImport, readCategoryTable, type CategoryRecord, type CategorySheetRow } from '../category-sheet';

const STORED: CategoryRecord[] = [
  { id: 1, name: 'Stationery', description: 'Pens, notebooks and more', image_url: 'https://res.cloudinary.com/x/image/upload/v1/a.jpg', products: 7 },
  { id: 2, name: 'General Store', description: 'Everyday essentials', image_url: null, products: 3 },
  { id: 3, name: 'Art Supplies', description: null, image_url: null, products: 0 },
];

const exported = () => categoryExportRows(STORED);
const asTable = (rows: CategorySheetRow[]) => [CATEGORY_COLUMNS.map((column) => column.header), ...rows.map((row) => CATEGORY_COLUMNS.map((column) => row[column.key] ?? null))];
const plan = (rows: CategorySheetRow[], stored = STORED) => planCategoryImport(readCategoryTable(asTable(rows)).rows, stored);

test('exports every category with its slug, product count and picture link', () => {
  expect(exported()).toEqual([
    { category_id: 1, name: 'Stationery', description: 'Pens, notebooks and more', slug: 'stationery', products: 7, image: 'https://res.cloudinary.com/x/image/upload/v1/a.jpg' },
    { category_id: 2, name: 'General Store', description: 'Everyday essentials', slug: 'general-store', products: 3, image: '' },
    { category_id: 3, name: 'Art Supplies', description: '', slug: 'art-supplies', products: 0, image: '' },
  ]);
});

test('an unedited export imports as unchanged', () => {
  expect(plan(exported())).toEqual({ changes: [], created: 0, updated: 0, unchanged: 3, errors: [] });
});

test('renames, new descriptions and new rows; the reference columns are ignored', () => {
  const rows = exported();
  rows[0] = { ...rows[0], name: 'Stationery & Office', slug: 'anything', products: 99 };
  rows[1] = { ...rows[1], description: '• Soap\n• Tissues' };
  const result = plan([...rows, { name: 'Craft Paper', description: 'Colour sheets' }]);
  expect(result).toMatchObject({ created: 1, updated: 2, unchanged: 1, errors: [] });
  expect(result.changes).toEqual([
    { id: 1, name: 'Stationery & Office', description: 'Pens, notebooks and more' },
    { id: 2, name: 'General Store', description: '• Soap\n• Tissues' },
    { id: null, name: 'Craft Paper', description: 'Colour sheets' },
  ]);
});

test('a row without an ID updates the category of the same name, which keeps its name; an empty description keeps the stored one', () => {
  const result = plan([{ name: '  general   STORE ', description: '' }]);
  expect(result).toMatchObject({ unchanged: 1, changes: [], errors: [] });
  expect(plan([{ name: 'general store', description: 'New text' }]).changes).toEqual([{ id: 2, name: 'General Store', description: 'New text' }]);
});

test('names and page addresses stay unique; a category is listed once', () => {
  const rows = exported();
  const result = plan([
    { ...rows[0], name: 'general store' }, // row 2: another category's name
    { ...rows[2], name: 'Stationery' }, // row 3: a name another row (row 2) gives up
    { name: 'Pens & Markers' }, // row 4
    { name: 'Pens Markers' }, // row 5: the same address as row 4
    { name: 'pens & markers' }, // row 6: the same name as row 4
    { category_id: 2, name: 'General Store' }, // row 7
    { category_id: 2, name: 'General Store' }, // row 8: listed twice
  ]);
  expect(result.changes).toEqual([]);
  expect(result.errors).toEqual([
    { row: 2, message: 'The name “general store” is already used by category 2 (“General Store”). If that one is renamed in this file too, rename it in a separate import first.' },
    { row: 3, message: 'The name “Stationery” is already used by category 1 (“Stationery”). If that one is renamed in this file too, rename it in a separate import first.' },
    { row: 5, message: '“Pens Markers” would have the same page address (/categories/pens-markers) as row 4. Choose a more different name.' },
    { row: 6, message: 'The name “pens & markers” is also in row 4. Two categories can\'t share a name.' },
    { row: 8, message: 'The category “General Store” is already in row 7. List each category once.' },
  ]);
});

test('unknown IDs, empty names and names without letters are refused; missing columns are named', () => {
  const result = plan([{ category_id: 99, name: 'Ghost' }, { category_id: 'abc', name: 'X' }, { category_id: 3, name: '' }, { name: '!!!' }]);
  expect(result.errors).toEqual([
    { row: 2, message: "Category ID 99 doesn't exist. Leave Category ID empty to add a new category." },
    { row: 3, message: 'Category ID must be a whole number (it is “abc”).' },
    { row: 4, message: 'Category Name is empty.' },
    { row: 5, message: 'Category Name needs at least one letter or number.' },
  ]);
  expect(readCategoryTable([['Name', 'Description'], ['Pens', '']]).errors).toEqual([
    { row: 1, message: 'The file is missing the columns “Category ID”, “Category Name”. Export the categories again to get a file with every column.' },
  ]);
  expect(readCategoryTable([CATEGORY_COLUMNS.map((column) => column.header)]).errors).toEqual([{ row: null, message: 'The file has no category rows.' }]);
});

test('existing look-alike names stay importable as long as they keep their names', () => {
  const stored = [...STORED, { id: 4, name: 'stationery', description: null, image_url: null, products: 0 }];
  expect(plan(categoryExportRows(stored), stored)).toMatchObject({ unchanged: 4, errors: [] });
});

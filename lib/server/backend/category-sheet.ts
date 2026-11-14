import 'server-only';
import { categorySlug } from '@/lib/categories';
import { normalizeLineBreaks } from '@/lib/description';
import { normalizedName, text, type ImportError } from './product-sheet';

// The category workbook (Categories → Export / Import): one row per live category, holding what a
// category has (name and description; categories have no parent or status), plus its web address,
// product count and picture for reference. Import is planned here in full, then applied in one
// transaction (apply_category_import), or every problem is reported and nothing changes.
//
// A row updates the category of its Category ID, or, without one, the live category of the same name
// (case and extra spaces aside); any other name adds a category. Nothing is deleted, and products keep
// their category: they are linked by its id, so a renamed category keeps its products.

export const CATEGORY_COLUMNS = [
  { key: 'category_id', header: 'Category ID', width: 12 },
  { key: 'name', header: 'Category Name', width: 28 },
  { key: 'description', header: 'Description', width: 48 },
  // For reference only: the import ignores these.
  { key: 'slug', header: 'Slug', width: 24 },
  { key: 'products', header: 'Products', width: 10 },
  { key: 'image', header: 'Image URL', width: 40 },
] as const;

export type CategoryColumnKey = (typeof CATEGORY_COLUMNS)[number]['key'];
export type CategorySheetRow = Partial<Record<CategoryColumnKey, string | number | null>>;

const REQUIRED: CategoryColumnKey[] = ['category_id', 'name'];

export const CATEGORY_INSTRUCTIONS = [
  'How to update categories with this file',
  '',
  'One row per category. Keep the Category ID column as it is: it tells the import which category a row updates, so nothing is added twice.',
  'Change a Category Name or a Description, or add a row (with Category ID empty) to add a category. Then import the file on the Categories page.',
  'A row without Category ID updates the category with the same name (capital letters and extra spaces don\'t matter), or adds a new category when none has that name.',
  'Renaming a category keeps its products in it. Its page address (Slug) follows the new name.',
  'Two categories can\'t share a name, or names that give the same Slug (for example "Pens & Markers" and "Pens Markers").',
  'An empty Description keeps the current one; to clear a description, use the category form.',
  'Slug, Products and Image URL are for reference only. Pictures are changed in the category form.',
  'Categories missing from the file are left as they are: the import never deletes a category.',
  'If any row has a problem, nothing is imported and every problem is listed by row number.',
];

/** A live category as stored, with its number of live products. */
export interface CategoryRecord {
  id: number;
  name: string;
  description: string | null;
  image_url: string | null;
  products: number;
}

export function categoryExportRows(categories: CategoryRecord[]): CategorySheetRow[] {
  return categories.map((category) => ({
    category_id: category.id,
    name: category.name,
    description: normalizeLineBreaks(category.description ?? ''),
    slug: categorySlug(category.name),
    products: category.products,
    image: category.image_url ?? '',
  }));
}

/** The rows of a sheet as the header row names them; missing required columns are errors. */
export function readCategoryTable(table: unknown[][]): { rows: { number: number; values: CategorySheetRow }[]; errors: ImportError[] } {
  const header = (table[0] ?? []).map((cell) => text(cell).toLowerCase());
  const index = new Map<CategoryColumnKey, number>();
  for (const column of CATEGORY_COLUMNS) {
    const at = header.indexOf(column.header.toLowerCase());
    if (at >= 0) index.set(column.key, at);
  }
  const missing = REQUIRED.filter((key) => !index.has(key)).map((key) => CATEGORY_COLUMNS.find((column) => column.key === key)!.header);
  if (missing.length > 0) {
    return {
      rows: [],
      errors: [
        {
          row: 1,
          message: `The file is missing the column${missing.length > 1 ? 's' : ''} ${missing.map((name) => `“${name}”`).join(', ')}. Export the categories again to get a file with every column.`,
        },
      ],
    };
  }
  const rows: { number: number; values: CategorySheetRow }[] = [];
  table.slice(1).forEach((cells, offset) => {
    const values: CategorySheetRow = {};
    for (const [key, at] of index) values[key] = text(cells[at]) || null;
    // A row counts when it has an ID, a name or a description (the reference columns alone don't).
    if (values.category_id !== null || values.name !== null || values.description !== null) rows.push({ number: offset + 2, values });
  });
  return { rows, errors: rows.length === 0 ? [{ row: null, message: 'The file has no category rows.' }] : [] };
}

export interface CategoryChange {
  /** The category to update; null adds one. */
  id: number | null;
  name: string;
  description: string | null;
}

export interface CategoryImportPlan {
  changes: CategoryChange[];
  created: number;
  updated: number;
  unchanged: number;
  errors: ImportError[];
}

const quoted = (name: string) => `“${name}”`;

/** Reads every row, checks it against the stored categories and the other rows, and compares it with what is stored. */
export function planCategoryImport(rows: { number: number; values: CategorySheetRow }[], stored: CategoryRecord[]): CategoryImportPlan {
  const errors: ImportError[] = [];
  const byId = new Map(stored.map((category) => [category.id, category]));
  const byName = new Map(stored.map((category) => [normalizedName(category.name), category]));
  const planned: { row: number; change: CategoryChange; current: CategoryRecord | undefined }[] = [];
  const seenIds = new Map<number, number>();

  for (const { number, values } of rows) {
    const problems: string[] = [];
    const cell = (key: CategoryColumnKey) => (values[key] === null || values[key] === undefined ? '' : String(values[key]).trim());

    let current: CategoryRecord | undefined;
    const idCell = cell('category_id').replace(/,/g, '');
    if (idCell) {
      const id = Number(idCell);
      if (!Number.isInteger(id) || id < 1) problems.push(`Category ID must be a whole number (it is “${cell('category_id')}”).`);
      else if (!byId.has(id)) problems.push(`Category ID ${id} doesn't exist. Leave Category ID empty to add a new category.`);
      else current = byId.get(id);
    }
    const typed = cell('name').replace(/\s+/g, ' ');
    if (!typed) problems.push('Category Name is empty.');
    else if (!categorySlug(typed)) problems.push('Category Name needs at least one letter or number.');
    // Without an ID, the category of the same name (which keeps its stored name).
    if (!idCell && typed) current = byName.get(normalizedName(typed));

    if (current) {
      const earlier = seenIds.get(current.id);
      if (earlier !== undefined) problems.push(`The category ${quoted(current.name)} is already in row ${earlier}. List each category once.`);
      else seenIds.set(current.id, number);
    }
    for (const message of problems) errors.push({ row: number, message });
    if (problems.length > 0) continue;

    const description = normalizeLineBreaks(cell('description')) || null;
    planned.push({
      row: number,
      current,
      change: {
        id: current?.id ?? null,
        name: current && !idCell ? current.name : typed,
        // An empty Description keeps the stored one.
        description: description ?? current?.description ?? null,
      },
    });
  }

  // Names and web addresses must stay unique among the live categories and the file's rows.
  const fileNames = new Map<string, number>();
  const fileSlugs = new Map<string, number>();
  for (const { row, change, current } of planned) {
    const name = normalizedName(change.name);
    const slug = categorySlug(change.name);
    // A category keeping its name is fine as it is (even beside an older look-alike).
    const renamed = !current || current.name !== change.name;
    if (!renamed) {
      fileNames.set(name, row);
      fileSlugs.set(slug, row);
      continue;
    }
    const other = stored.find((category) => category.id !== change.id && normalizedName(category.name) === name);
    const sameAddress = stored.find((category) => category.id !== change.id && categorySlug(category.name) === slug);
    if (other) {
      errors.push({
        row,
        message: `The name ${quoted(change.name)} is already used by category ${other.id} (${quoted(other.name)}). If that one is renamed in this file too, rename it in a separate import first.`,
      });
    } else if (sameAddress) {
      errors.push({
        row,
        message: `${quoted(change.name)} would have the same page address (/categories/${slug}) as category ${sameAddress.id} (${quoted(sameAddress.name)}). Choose a more different name.`,
      });
    } else if (fileNames.has(name)) {
      errors.push({ row, message: `The name ${quoted(change.name)} is also in row ${fileNames.get(name)}. Two categories can't share a name.` });
    } else if (fileSlugs.has(slug)) {
      errors.push({ row, message: `${quoted(change.name)} would have the same page address (/categories/${slug}) as row ${fileSlugs.get(slug)}. Choose a more different name.` });
    }
    fileNames.set(name, row);
    fileSlugs.set(slug, row);
  }

  const changes: CategoryChange[] = [];
  let unchanged = 0;
  for (const { change, current } of planned) {
    const same =
      current !== undefined &&
      current.name === change.name &&
      normalizeLineBreaks(current.description ?? '') === normalizeLineBreaks(change.description ?? '');
    if (same) unchanged += 1;
    else changes.push(change);
  }
  return {
    changes: errors.length > 0 ? [] : changes,
    created: changes.filter((change) => change.id === null).length,
    updated: changes.filter((change) => change.id !== null).length,
    unchanged,
    errors: errors.sort((a, b) => (a.row ?? 0) - (b.row ?? 0)),
  };
}

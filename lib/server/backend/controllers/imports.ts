import 'server-only';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { isSpreadsheetBinary, parseCsv } from '@/lib/csv';
import { isPlaceholderImage } from '@/lib/images';
import { destroyImage, uploadImageFromUrl } from '@/lib/server/cloudinary';
import { productPage, submitCategoryChanges, submitProductChanges } from '@/lib/server/indexnow';
import { authorize, can, requireAdmin } from '../auth';
import { DISCOUNT_REFUSED, discountChanged, type DiscountFields } from '../discount-guard';
import { CATEGORY_COLUMNS, CATEGORY_INSTRUCTIONS, categoryExportRows, planCategoryImport, readCategoryTable, type CategoryRecord } from '../category-sheet';
import { check, db, fetchRange } from '../data';
import { renderJson, stringParam } from '../http';
import { purgeLater, purgeUnlessShared } from '../images';
import { uploadPictures, type PictureJob, type PictureSteps } from '../import-pictures';
import {
  COLUMNS,
  exportFileName,
  exportRows,
  FREQUENT_RATES_LIST,
  INSTRUCTIONS,
  planImport,
  RATES_LIST_INSTRUCTIONS,
  readTable,
  type ImportContext,
  type ImportError,
  type ProductChange,
} from '../product-sheet';
import type { ActionContext } from '../router';
import type { ProductRow, SizeRow } from '../serializers';
import { fetchSheetPictures } from '../sheet-pictures';
import { BRAND } from '@/lib/brand';

// Product export and import, added after the port: an Excel workbook with every product and size
// (see product-sheet.ts), and the same file, edited, imported back in one transaction. The category
// workbook (category-sheet.ts) works the same way.

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const YES_NO_COLUMNS = new Set(['featured', 'rate_changes', 'track_stock', 'image_changed', 'size_active', 'default_size', 'single', 'pack']);
/** The height (points) of a row showing a picture: 160 px, the picture's 150 and a margin. */
const PICTURE_ROW_HEIGHT = 120;
/** The size (pixels) a picture is shown at: square, as the thumbnails are. */
const PICTURE_SIZE = 150;
const NOT_AVAILABLE = 'Picture not available (link in Image URL)';

async function allProducts(filter?: (query: any) => any): Promise<ProductRow[]> {
  return fetchRange<ProductRow>(
    (from, to) => {
      const query = db().from('products_api').select('*').order('id').range(from, to);
      return filter ? filter(query) : query;
    },
    0,
    100_000,
  );
}

async function sizesOf(productIds: number[]): Promise<Map<number, SizeRow[]>> {
  const byProduct = new Map<number, SizeRow[]>();
  if (productIds.length === 0) return byProduct;
  const rows = await fetchRange<SizeRow>(
    (from, to) => db().from('product_sizes_api').select('*').in('product_id', productIds).order('position').order('id').range(from, to),
    0,
    100_000,
  );
  for (const row of rows) byProduct.set(row.product_id, [...(byProduct.get(row.product_id) ?? []), row]);
  return byProduct;
}

/** The live category names an export asks for: `categories[]=Name` (repeated), or the older `category=Name`. */
export function exportCategoryNames(params: ActionContext['params']): string[] {
  const listed = Array.isArray(params.categories) ? params.categories : params.categories === undefined ? [] : [params.categories];
  const names = [...listed, params.category].map((value) => stringParam(value)?.trim() ?? '').filter((name) => name !== '' && name !== 'all');
  return [...new Set(names)];
}

// GET /products/export[?categories[]=Name…]: the workbook, of every product or of the chosen
// categories. With `list=frequent-rates`, the Frequently Changing Rates List instead: the products
// marked "Rate changes frequently", from every category.
export async function exportProducts(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  authorize(await ctx.auth.currentAdmin(), 'product.export');
  const date = new Date().toISOString().slice(0, 10);

  if (stringParam(ctx.params.list) === FREQUENT_RATES_LIST) {
    const products = await allProducts((query) => query.eq('rate_changes_frequently', true));
    if (products.length === 0) {
      return renderJson(
        {
          message: 'No products are marked “Rate changes frequently”. Tick it in a product’s form, or set Rate Changes Frequently to Yes in the product file.',
        },
        422,
      );
    }
    return productWorkbook(products, `frequently-changing-rates_${date}.xlsx`, RATES_LIST_INSTRUCTIONS);
  }

  // Each chosen category must still exist; a product has one category, so none is listed twice.
  const names = exportCategoryNames(ctx.params);
  let filter: ((query: any) => any) | undefined;
  if (names.length > 0) {
    const live = check(await db().from('categories').select('id, name').is('deleted_at', null).order('id')) as { id: number; name: string }[];
    const ids: number[] = [];
    for (const name of names) {
      const found = live.find((category) => category.name === name);
      if (!found) return renderJson({ message: `The category “${name}” no longer exists. Reload the page and choose again.` }, 422);
      ids.push(found.id);
    }
    filter = (query) => query.in('category_id', ids);
  }
  const products = await allProducts(filter);
  if (names.length > 0 && products.length === 0) {
    return renderJson(
      { message: names.length === 1 ? `The category “${names[0]}” has no products to export.` : 'The chosen categories have no products to export.' },
      422,
    );
  }
  return productWorkbook(products, exportFileName(names, date), INSTRUCTIONS);
}

/** The product workbook of these products, as a download (every export has the same columns and help). */
async function productWorkbook(products: ProductRow[], fileName: string, instructions: readonly string[]): Promise<Response> {
  const rows = exportRows(products, await sizesOf(products.map((product) => product.id)));

  const workbook = new ExcelJS.Workbook();
  workbook.creator = BRAND.name;
  const sheet = workbook.addWorksheet('Products', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = COLUMNS.map((column) => ({ header: column.header, key: column.key, width: column.width }));
  sheet.getRow(1).font = { bold: true };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFCFE0EE' } };
  for (const row of rows) sheet.addRow(row);
  // SKUs and size codes stay text (Excel would drop a leading zero from "0012").
  for (const key of ['sku', 'size_code'] as const) sheet.getColumn(key).numFmt = '@';
  // Descriptions show their line breaks (bullet points).
  sheet.getColumn('description').alignment = { wrapText: true, vertical: 'top' };
  const missingPictures = await addPictures(
    workbook,
    sheet,
    rows.map((row) => String(row.image ?? '')),
  );
  // Yes / No columns offer a drop-down.
  const lastRow = Math.max(rows.length + 200, 500);
  for (const column of COLUMNS) {
    if (!YES_NO_COLUMNS.has(column.key)) continue;
    const letter = sheet.getColumn(column.key).letter;
    for (let row = 2; row <= lastRow; row += 1) {
      sheet.getCell(`${letter}${row}`).dataValidation = { type: 'list', allowBlank: true, formulae: ['"Yes,No"'] };
    }
  }
  const help = workbook.addWorksheet('How to use');
  help.getColumn(1).width = 120;
  const notes =
    missingPictures > 0
      ? [
          '',
          `${missingPictures} picture${missingPictures === 1 ? '' : 's'} couldn't be added to this file (the Picture cell says “${NOT_AVAILABLE}”). The link${missingPictures === 1 ? ' is' : 's are'} in the Image URL column.`,
        ]
      : [];
  [...instructions, ...notes].forEach((line, index) => {
    const cell = help.getCell(index + 1, 1);
    cell.value = line;
    cell.alignment = { wrapText: true, vertical: 'top' };
    if (index === 0) cell.font = { bold: true, size: 14 };
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return new Response(buffer as ArrayBuffer, {
    headers: {
      'content-type': XLSX_TYPE,
      'content-disposition': `attachment; filename="${fileName}"`,
      // The admin page tells how many pictures are missing from the file.
      'x-missing-pictures': String(missingPictures),
    },
  });
}

/**
 * Each product's picture in the Picture cell of its rows (added to the workbook once, anchored inside
 * the cell so sorting keeps it with its row). A picture that can't be fetched is named in the cell
 * instead; returns how many products are missing theirs.
 */
async function addPictures(workbook: ExcelJS.Workbook, sheet: ExcelJS.Worksheet, links: string[]): Promise<number> {
  const wanted = links.filter((link) => link && !isPlaceholderImage(link));
  if (wanted.length === 0) return 0;
  const { pictures, missing } = await fetchSheetPictures(wanted);
  const column = sheet.getColumn('picture').number;
  const imageIds = new Map<string, number>();
  links.forEach((link, index) => {
    if (!link || isPlaceholderImage(link)) return;
    const rowNumber = index + 2;
    const picture = pictures.get(link);
    if (!picture) {
      const cell = sheet.getCell(rowNumber, column);
      cell.value = NOT_AVAILABLE;
      cell.alignment = { wrapText: true, vertical: 'top' };
      return;
    }
    let imageId = imageIds.get(link);
    if (imageId === undefined) {
      imageId = workbook.addImage({ buffer: picture.buffer as unknown as ExcelJS.Buffer, extension: picture.extension });
      imageIds.set(link, imageId);
    }
    // The row's height first: the anchor is measured against it. The picture has its own size (never
    // stretched to the cell) and moves with its row when the sheet is sorted or filtered.
    sheet.getRow(rowNumber).height = PICTURE_ROW_HEIGHT;
    sheet.addImage(imageId, {
      tl: { col: column - 1 + 0.04, row: rowNumber - 1 + 0.03 },
      ext: { width: PICTURE_SIZE, height: PICTURE_SIZE },
      editAs: 'oneCell',
    });
  });
  return missing.size;
}

/**
 * Import limits: the file's size (an export with its pictures fits; Vercel refuses bodies over 4.5 MB),
 * what an .xlsx may unpack to (so a "zip bomb" is refused before exceljs expands it), the rows read,
 * and the new pictures one import may upload. A full export of the shop is a small fraction of these.
 */
export const IMPORT_LIMITS = { fileBytes: 4 * 1024 * 1024, unpackedBytes: 25 * 1024 * 1024, rows: 5000, pictures: 100 } as const;
const FILE_LIMIT = `${IMPORT_LIMITS.fileBytes / 1024 / 1024} MB`;

/** Cloudinary, for the import's new pictures. */
const pictureSteps: PictureSteps = { upload: uploadImageFromUrl, destroy: destroyImage };

/**
 * What the workbook's files say they unpack to, read from the zip directory without unpacking (a file
 * whose size isn't stated counts as too large; folders have none).
 */
export async function unpackedBytes(bytes: ArrayBuffer): Promise<number> {
  const zip = await JSZip.loadAsync(bytes);
  let total = 0;
  zip.forEach((_, entry) => {
    if (entry.dir) return;
    const size = (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize;
    total += typeof size === 'number' ? size : Number.POSITIVE_INFINITY;
  });
  return total;
}

function failure(message: string, errors: ImportError[] = []): Response {
  return renderJson({ message, errors, created: 0, updated: 0, unchanged: 0 }, 422);
}

/** The sheet named `sheetName` (else the first) of a workbook as rows of cell values. */
async function workbookTable(bytes: ArrayBuffer, sheetName: string): Promise<unknown[][]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  const sheet = workbook.getWorksheet(sheetName) ?? workbook.worksheets[0];
  if (!sheet) return [];
  const table: unknown[][] = [];
  sheet.eachRow({ includeEmpty: true }, (row, number) => {
    const values = Array.isArray(row.values) ? row.values.slice(1) : [];
    table[number - 1] = values.map((value) => (value === undefined ? null : value));
  });
  for (let index = 0; index < table.length; index += 1) table[index] ??= [];
  return table;
}

/** What an import file is about, for its messages. */
interface ImportFileKind {
  /** "product" in "the product file". */
  noun: string;
  /** "products" in "Export the products again". */
  plural: string;
  /** The sheet the export writes the rows on. */
  sheet: string;
}

const PRODUCT_FILE: ImportFileKind = { noun: 'product', plural: 'products', sheet: 'Products' };
const CATEGORY_FILE: ImportFileKind = { noun: 'category', plural: 'categories', sheet: 'Categories' };

/** The uploaded file's table (an .xlsx workbook or a CSV file), or the answer refusing it. */
async function readImportFile(file: unknown, kind: ImportFileKind): Promise<unknown[][] | Response> {
  if (!(file instanceof File) || file.size === 0) return failure(`Please choose the ${kind.noun} file to import.`);
  const name = file.name.toLowerCase();
  if (name.endsWith('.xls')) return failure('This is an old Excel file (.xls). In Excel, save it as “Excel Workbook (.xlsx)” and import that file.');
  if (!name.endsWith('.xlsx') && !name.endsWith('.csv')) {
    return failure(`Please import an Excel file (.xlsx) or a CSV file. Export the ${kind.plural} first to get one to edit.`);
  }
  if (file.size > IMPORT_LIMITS.fileBytes) {
    return failure(`This file is too large to import (the limit is ${FILE_LIMIT}). Split it into smaller files and import them one after another.`);
  }
  const bytes = await file.arrayBuffer();
  const binary = isSpreadsheetBinary(new Uint8Array(bytes.slice(0, 8)));
  let table: unknown[][];
  try {
    if (binary && (await unpackedBytes(bytes)) > IMPORT_LIMITS.unpackedBytes) {
      return failure(`This workbook is too large to import. Export the ${kind.plural} again, edit that file, and import it.`);
    }
    table = binary ? await workbookTable(bytes, kind.sheet) : parseCsv(new TextDecoder().decode(bytes));
  } catch {
    return failure(`This file couldn't be read. Export the ${kind.plural} again, edit that file, and import it.`);
  }
  if (table.length - 1 > IMPORT_LIMITS.rows) {
    return failure(`This file has more than ${IMPORT_LIMITS.rows.toLocaleString('en')} rows. Split it into smaller files and import them one after another.`);
  }
  return table;
}

/** The names of the products an import would change a discount of (a missing percentage column keeps the stored one). */
function discountChangesOf(changes: ProductChange[], context: ImportContext): string[] {
  const keepPercent = <T extends DiscountFields>(attrs: T, stored: DiscountFields | undefined): DiscountFields => ({
    ...attrs,
    discount_percent: 'discount_percent' in attrs ? attrs.discount_percent : stored?.discount_percent,
    pack_discount_percent: 'pack_discount_percent' in attrs ? attrs.pack_discount_percent : stored?.pack_discount_percent,
  });
  return changes
    .filter((change) => {
      const product = change.id === null ? undefined : context.products.get(change.id);
      if (change.sizes.length > 0) {
        const stored = new Map((change.id === null ? [] : (context.sizes.get(change.id) ?? [])).map((size) => [size.id, size as DiscountFields]));
        return change.sizes.some((size) =>
          discountChanged(size.id === null ? null : (stored.get(size.id) ?? null), keepPercent(size.attrs, size.id === null ? undefined : stored.get(size.id))),
        );
      }
      return discountChanged((product as DiscountFields | undefined) ?? null, keepPercent(change.attrs, product as DiscountFields | undefined));
    })
    .map((change) => change.attrs.name);
}

// POST /products/import (multipart `file`): every row checked first; all applied, or nothing.
export async function importProducts(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  const admin = await ctx.auth.currentAdmin();
  authorize(admin, 'product.import');

  const read = await readImportFile(ctx.params.file, PRODUCT_FILE);
  if (read instanceof Response) return read;
  const table = read;

  const { rows, errors } = readTable(table);
  if (errors.length > 0) return failure('The import file contains invalid data. Nothing was changed.', errors);

  // Live categories and products; slugs and SKUs of archived products too, which stay taken so a
  // restore never collides.
  const [categories, brands, products, slugRows, skuRows] = await Promise.all([
    check(await db().from('categories').select('id, name').is('deleted_at', null).order('id')) as { id: number; name: string }[],
    check(await db().from('brands').select('id, name').order('id')) as { id: number; name: string }[],
    allProducts(),
    fetchRange<{ slug: string | null }>((from, to) => db().from('products').select('slug').order('id').range(from, to), 0, 100_000),
    fetchRange<{ sku: string; product_id: number }>(
      (from, to) => db().from('product_sizes').select('sku, product_id').not('sku', 'is', null).order('id').range(from, to),
      0,
      100_000,
    ),
  ]);
  const sizes = await sizesOf(products.map((product) => product.id));
  const skus = new Map<string, number>();
  for (const row of skuRows) if (row.sku) skus.set(row.sku.toLowerCase(), row.product_id);
  const context: ImportContext = {
    categories,
    brands,
    products: new Map(products.map((product) => [product.id, product])),
    sizes,
    slugs: new Set(slugRows.map((row) => (row.slug ?? '').toLowerCase()).filter(Boolean)),
    skus,
  };

  const plan = planImport(rows, context);
  if (plan.errors.length > 0) {
    return failure('The import file contains invalid data. Nothing was changed: please correct the rows listed below and import the file again.', plan.errors);
  }
  // Added with sub-users: without the Discounts section, a file may not change a discount.
  if (!can(admin, 'discount.update')) {
    const changing = discountChangesOf(plan.changes, context);
    if (changing.length > 0) {
      return failure(
        `${DISCOUNT_REFUSED} This file changes the discounts of the products listed below; put their discounts back as they were and import it again. Nothing was changed.`,
        changing.map((name) => ({ row: null, message: name })),
      );
    }
  }

  // New pictures (Image Changed = Yes) are uploaded first: all of them, or nothing changes.
  const jobs: PictureJob[] = plan.changes.flatMap((change, key) => (change.image ? [{ key, row: change.image.row, source: change.image.source }] : []));
  if (jobs.length > IMPORT_LIMITS.pictures) {
    return failure(
      `This file changes ${jobs.length} pictures; one import can change at most ${IMPORT_LIMITS.pictures}. Split the rows with Image Changed = Yes into smaller files. Nothing was changed.`,
    );
  }
  const { uploaded, errors: pictureErrors } = await uploadPictures(jobs, pictureSteps);
  if (pictureErrors.length > 0) {
    return failure(
      "Some pictures couldn't be loaded, so nothing was changed: products keep their pictures. Correct the links in the rows listed below and import the file again.",
      pictureErrors,
    );
  }
  if (plan.changes.length > 0) {
    // The stored picture, not the link in the file, goes to the database.
    const payload = plan.changes.map(({ id, attrs, sizes }, key) => {
      const picture = uploaded.get(key);
      return { id, attrs, sizes, ...(picture && { image: { url: picture.url, public_id: picture.publicId } }) };
    });
    try {
      check(await db().rpc('apply_product_import', { p_changes: payload }));
    } catch (error) {
      for (const picture of uploaded.values()) purgeLater(picture.publicId);
      throw error;
    }
    // The pages the import changed go to IndexNow after the response, together.
    const categoryNames = new Map(context.categories.map((category) => [category.id, category.name]));
    submitProductChanges(
      plan.changes.map(({ id, attrs }) => {
        const stored = id === null ? undefined : context.products.get(id);
        return {
          before: stored ? productPage(stored) : null,
          // A new product always has its slug, so its page needs no id (not known yet).
          after: {
            id: stored?.id ?? 0,
            slug: stored ? stored.slug : (attrs.slug ?? null),
            category: categoryNames.get(attrs.category_id) ?? null,
            visible: attrs.status !== 'draft',
          },
        };
      }),
    );
  }
  // The replaced pictures go after the response, unless another product or a category shows them.
  for (const key of uploaded.keys()) {
    const id = plan.changes[key].id;
    if (id !== null) purgeUnlessShared(context.products.get(id)?.image_file_public_id, { product: id });
  }

  const replaced = jobs.filter((job) => plan.changes[job.key].id !== null).length;
  const added = jobs.length - replaced;
  const parts = [
    plan.created > 0 ? `${plan.created} product${plan.created === 1 ? '' : 's'} added` : null,
    plan.updated > 0 ? `${plan.updated} updated` : null,
    plan.unchanged > 0 ? `${plan.unchanged} unchanged` : null,
  ].filter(Boolean);
  const pictures = [
    replaced > 0 ? `${replaced} picture${replaced === 1 ? '' : 's'} replaced` : null,
    added > 0 ? `${added} picture${added === 1 ? '' : 's'} added to new products` : null,
  ].filter(Boolean);
  return renderJson({
    message: `${parts.length > 0 ? `Import complete: ${parts.join(', ')}.` : 'Import complete: nothing to change.'}${pictures.length > 0 ? ` ${capitalize(pictures.join(', '))}.` : ''}`,
    created: plan.created,
    updated: plan.updated,
    unchanged: plan.unchanged,
    pictures: jobs.length,
    errors: [],
  });
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

// --- Categories -------------------------------------------------------------------------------

/** The live categories (oldest first, as they were added), each with its number of live products. */
async function categoryRecords(): Promise<CategoryRecord[]> {
  const [categories, products] = await Promise.all([
    check(await db().from('categories').select('id, name, description, image_url').is('deleted_at', null).order('id')) as Omit<CategoryRecord, 'products'>[],
    fetchRange<{ category_id: number }>(
      (from, to) => db().from('products').select('category_id').is('deleted_at', null).order('id').range(from, to),
      0,
      100_000,
    ),
  ]);
  const counts = new Map<number, number>();
  for (const product of products) counts.set(product.category_id, (counts.get(product.category_id) ?? 0) + 1);
  return categories.map((category) => ({ ...category, products: counts.get(category.id) ?? 0 }));
}

// GET /categories/export: the category workbook.
export async function exportCategories(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  authorize(await ctx.auth.currentAdmin(), 'category.export');

  const rows = categoryExportRows(await categoryRecords());
  const workbook = new ExcelJS.Workbook();
  workbook.creator = BRAND.name;
  const sheet = workbook.addWorksheet(CATEGORY_FILE.sheet, { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = CATEGORY_COLUMNS.map((column) => ({ header: column.header, key: column.key, width: column.width }));
  sheet.getRow(1).font = { bold: true };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFCFE0EE' } };
  for (const row of rows) sheet.addRow(row);
  sheet.getColumn('description').alignment = { wrapText: true, vertical: 'top' };
  // The reference columns are grey: the import doesn't read them.
  for (const key of ['slug', 'products', 'image'] as const) sheet.getColumn(key).font = { color: { argb: 'FF6B7280' } };
  sheet.getRow(1).font = { bold: true };
  const help = workbook.addWorksheet('How to use');
  help.getColumn(1).width = 120;
  CATEGORY_INSTRUCTIONS.forEach((line, index) => {
    const cell = help.getCell(index + 1, 1);
    cell.value = line;
    cell.alignment = { wrapText: true, vertical: 'top' };
    if (index === 0) cell.font = { bold: true, size: 14 };
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const date = new Date().toISOString().slice(0, 10);
  return new Response(buffer as ArrayBuffer, {
    headers: { 'content-type': XLSX_TYPE, 'content-disposition': `attachment; filename="categories_${date}.xlsx"` },
  });
}

// POST /categories/import (multipart `file`): every row checked first; all applied, or nothing.
export async function importCategories(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  authorize(await ctx.auth.currentAdmin(), 'category.import');

  const table = await readImportFile(ctx.params.file, CATEGORY_FILE);
  if (table instanceof Response) return table;
  const { rows, errors } = readCategoryTable(table);
  if (errors.length > 0) return failure('The import file contains invalid data. Nothing was changed.', errors);

  const stored = await categoryRecords();
  const plan = planCategoryImport(rows, stored);
  if (plan.errors.length > 0) {
    return failure('The import file contains invalid data. Nothing was changed: please correct the rows listed below and import the file again.', plan.errors);
  }
  if (plan.changes.length > 0) {
    check(await db().rpc('apply_category_import', { p_changes: plan.changes }));
    // The pages the import changed go to IndexNow after the response, together.
    const names = new Map(stored.map((category) => [category.id, category.name]));
    submitCategoryChanges(plan.changes.map((change) => ({ before: change.id === null ? null : (names.get(change.id) ?? null), after: change.name })));
  }

  const parts = [
    plan.created > 0 ? `${plan.created} categor${plan.created === 1 ? 'y' : 'ies'} added` : null,
    plan.updated > 0 ? `${plan.updated} updated` : null,
    plan.unchanged > 0 ? `${plan.unchanged} unchanged` : null,
  ].filter(Boolean);
  return renderJson({
    message: parts.length > 0 ? `Import complete: ${parts.join(', ')}.` : 'Import complete: nothing to change.',
    created: plan.created,
    updated: plan.updated,
    unchanged: plan.unchanged,
    errors: [],
  });
}

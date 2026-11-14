import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { exportCategoryNames, IMPORT_LIMITS, unpackedBytes } from '../controllers/imports';

test("a workbook's unpacked size is read from its zip directory (folders don't count)", async () => {
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet('Products').addRow(['Product ID', 'Product Name']);
  const bytes = (await workbook.xlsx.writeBuffer()) as ArrayBuffer;
  const size = await unpackedBytes(bytes);
  expect(size).toBeGreaterThan(0);
  expect(size).toBeLessThan(IMPORT_LIMITS.unpackedBytes);
});

test('a zip that unpacks past the limit is caught before anything is unpacked', async () => {
  const zip = new JSZip();
  // 30 MB of one repeated character compresses to a few kilobytes: a small "zip bomb".
  zip.file('xl/worksheets/sheet1.xml', 'a'.repeat(30 * 1024 * 1024));
  const bytes = await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
  expect(bytes.byteLength).toBeLessThan(IMPORT_LIMITS.fileBytes);
  expect(await unpackedBytes(bytes)).toBeGreaterThan(IMPORT_LIMITS.unpackedBytes);
});

test('an export asks for categories by name: repeated, or the older single one', () => {
  expect(exportCategoryNames({})).toEqual([]);
  expect(exportCategoryNames({ category: 'all' })).toEqual([]);
  expect(exportCategoryNames({ category: 'Pens' })).toEqual(['Pens']);
  expect(exportCategoryNames({ categories: ['Pens', 'Art, Craft & More', ' Pens ', ''] })).toEqual(['Pens', 'Art, Craft & More']);
  expect(exportCategoryNames({ categories: 'Paper', category: 'Pens' })).toEqual(['Paper', 'Pens']);
  // Anything that isn't a name is left out.
  expect(exportCategoryNames({ categories: [{ x: 'y' }, 3] as never })).toEqual(['3']);
});

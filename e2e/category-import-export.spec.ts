import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, adminToken, loginAdmin, resetData } from './support';

// The category workbook on the Categories page: exported, edited as in Excel (a rename, a new
// description, a new category), imported back without duplicates or lost products; a file with a
// problem changes nothing and lists every problem by row. Stock managers get neither button.
// Each test builds on the one before it.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);

async function exportCategories(page: Page): Promise<{ path: string; name: string }> {
  await page.goto('/admin/categories');
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export to Excel' }).click();
  const file = await downloading;
  const path = test.info().outputPath(`${Date.now()}-${file.suggestedFilename()}`);
  await file.saveAs(path);
  await expect(page.locator('main').getByRole('status').filter({ hasText: 'The file is ready' })).toContainText('is downloaded');
  return { path, name: file.suggestedFilename() };
}

async function importCategories(page: Page, path: string): Promise<void> {
  await page.goto('/admin/categories');
  await page.getByRole('button', { name: 'Import from Excel' }).click();
  await page.locator('#category-import-file').setInputFiles({
    name: 'categories.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: readFileSync(path),
  });
  await page.getByRole('button', { name: 'Import file' }).click();
}

async function openSheet(path: string) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(path);
  const sheet = workbook.getWorksheet('Categories')!;
  const headers = (sheet.getRow(1).values as unknown[]).slice(1).map((value) => String(value ?? ''));
  const rows = () =>
    Array.from({ length: sheet.actualRowCount - 1 }, (_, index) => {
      const row = sheet.getRow(index + 2);
      return Object.fromEntries(headers.map((header, at) => [header, row.getCell(at + 1).text]));
    });
  const rowOf = (name: string) => {
    for (let number = 2; number <= sheet.actualRowCount; number += 1) if (sheet.getRow(number).getCell(2).text === name) return sheet.getRow(number);
    throw new Error(`no row for ${name}`);
  };
  const set = (row: ExcelJS.Row, values: Record<string, string | number | null>) => {
    for (const [header, value] of Object.entries(values)) row.getCell(headers.indexOf(header) + 1).value = value;
  };
  const addRow = (values: Record<string, string | number | null>) => {
    const row = sheet.getRow(sheet.actualRowCount + 1);
    set(row, values);
    row.commit();
    return row;
  };
  return { headers, rows, rowOf, set, addRow, save: (to: string) => workbook.xlsx.writeFile(to) };
}

const categories = async (page: Page) => (await (await page.request.get('/api/categories')).json()) as { id: number; name: string; description?: string }[];

test('an export imports back unchanged; renames, descriptions and new categories import, products stay', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  const before = await categories(page);
  const { path, name } = await exportCategories(page);
  expect(name).toMatch(/^categories_\d{4}-\d{2}-\d{2}\.xlsx$/);
  const sheet = await openSheet(path);
  expect(sheet.headers).toEqual(['Category ID', 'Category Name', 'Description', 'Slug', 'Products', 'Image URL']);
  expect(sheet.rows()).toHaveLength(before.length);
  expect(sheet.rows().find((row) => row['Category Name'] === 'Stationery')).toMatchObject({ 'Category ID': '1', Slug: 'stationery', Description: 'Pens, notebooks and more' });
  expect(Number(sheet.rows().find((row) => row['Category Name'] === 'Stationery')!.Products)).toBeGreaterThan(0);

  await importCategories(page, path);
  const main = page.locator('main');
  await expect(main.getByRole('status').filter({ hasText: 'Import complete' })).toContainText(`Import complete: ${before.length} unchanged.`);

  // As an admin would in Excel: rename a category, give another a bulleted description, add one.
  sheet.set(sheet.rowOf('Stationery'), { 'Category Name': 'Stationery & Office' });
  sheet.set(sheet.rowOf('General Store'), { Description: '• Soap\n• Tissues' });
  sheet.addRow({ 'Category Name': 'E2E Craft Paper', Description: 'Colour sheets' });
  const edited = test.info().outputPath('categories-edited.xlsx');
  await sheet.save(edited);
  await importCategories(page, edited);
  await expect(main.getByRole('status').filter({ hasText: 'Import complete' })).toContainText(
    `Import complete: 1 category added, 2 updated, ${before.length - 2} unchanged.`,
  );
  // The list shows them at once.
  await expect(main.getByRole('heading', { name: 'Stationery & Office' })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'E2E Craft Paper' })).toBeVisible();

  const after = await categories(page);
  expect(after).toHaveLength(before.length + 1);
  expect(after.find((category) => category.name === 'General Store')?.description).toBe('• Soap\n• Tissues');
  // The renamed category keeps its products, and its page follows the new name.
  const pen = await (await page.request.get('/api/products/1')).json();
  expect(pen).toMatchObject({ categoryId: 1, category: 'Stationery & Office' });
  expect((await page.request.get('/categories/stationery-office')).status()).toBe(200);

  // Imported twice: nothing is added twice.
  await importCategories(page, edited);
  await expect(main.getByRole('status').filter({ hasText: 'Import complete' })).toContainText(`Import complete: ${before.length + 1} unchanged.`);
});

test('a file with a problem changes nothing and lists every problem by row', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  const before = await categories(page);
  const sheet = await openSheet((await exportCategories(page)).path);
  const craft = sheet.rowOf('E2E Craft Paper');
  sheet.set(craft, { 'Category Name': 'general store' });
  const first = sheet.addRow({ 'Category Name': 'Pens & Markers' });
  const second = sheet.addRow({ 'Category Name': 'Pens Markers' });
  const ghost = sheet.addRow({ 'Category ID': 999, 'Category Name': 'Ghost' });
  // A good change on another row is not applied either.
  sheet.set(sheet.rowOf('Art Supplies'), { Description: 'Brushes' });
  const broken = test.info().outputPath('categories-broken.xlsx');
  await sheet.save(broken);

  await importCategories(page, broken);
  const main = page.locator('main');
  await expect(main.getByRole('alert')).toContainText('Nothing was imported');
  const problems = await main.locator('table tbody tr').evaluateAll((rows) => rows.map((row) => Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent?.trim())));
  expect(problems).toEqual([
    [String(craft.number), expect.stringContaining('The name “general store” is already used by category 2 (“General Store”).')],
    [String(second.number), `“Pens Markers” would have the same page address (/categories/pens-markers) as row ${first.number}. Choose a more different name.`],
    [String(ghost.number), "Category ID 999 doesn't exist. Leave Category ID empty to add a new category."],
  ]);
  expect(await categories(page)).toEqual(before);
});

test('stock managers get neither button, and the API refuses them', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.stockManager.username, ACCOUNTS.stockManager.password);
  await page.goto('/admin/categories');
  await expect(page.locator('main').getByRole('heading', { name: 'Categories' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export to Excel' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Import from Excel' })).toHaveCount(0);
  const login = await page.request.post('/api/admin/login', { data: { username: ACCOUNTS.stockManager.username, password: ACCOUNTS.stockManager.password } });
  const headers = { Authorization: `Bearer ${((await login.json()) as { token: string }).token}` };
  expect((await page.request.get('/api/admin/categories/export', { headers })).status()).toBe(403);
  // An admin may.
  expect((await page.request.get('/api/admin/categories/export', { headers: { Authorization: `Bearer ${await adminToken(page.request)}` } })).status()).toBe(200);
});

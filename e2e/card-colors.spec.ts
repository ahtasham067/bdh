import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { ACCOUNTS, chooseCity, fitsWidth, resetData } from './support';

// Colors on product cards (DESIGN.md §7 "Product card"): a product with several colors shows them as
// swatches to pick from. A product whose only choice is its color goes into the cart in the picked
// one straight from the card, each color its own line; any other opens the quick-add dialog with the
// picked color chosen. One color, or none, shows nothing; out of stock, nothing can be picked.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);

const PINK = { name: 'Pink', hex: '#F48FB1' };
const BLUE = { name: 'Blue', hex: '#1565C0' };
const SIX = [
  PINK,
  BLUE,
  { name: 'Green', hex: '#2E7D32' },
  { name: 'White', hex: '#FFFFFF' },
  { name: 'Black', hex: '#212121' },
  { name: 'Yellow', hex: '#FBC02D' },
];

const cartLines = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('cart') ?? '[]'));
const card = (page: Page, name: string) => page.locator('[data-view] article').filter({ has: page.getByRole('heading', { name, exact: true }) });
const swatches = (item: Locator, name: string) => item.getByRole('group', { name: `Colors of ${name}` });

async function updateProduct(request: APIRequestContext, id: number, multipart: Record<string, string>) {
  const login = await request.post('/api/admin/login', { data: { username: ACCOUNTS.admin.username, password: ACCOUNTS.admin.password } });
  const { token } = await login.json();
  const response = await request.put(`/api/products/${id}`, { headers: { Authorization: `Bearer ${token}` }, multipart });
  expect(response.ok(), await response.text()).toBe(true);
}

test('the catalog: colors on Red Notebook, Geometry Box (with packs), Marker Set (sizes), Glue Stick (six), Stapler (sold out), one on Eraser', async ({
  request,
}) => {
  const two = JSON.stringify([PINK, BLUE]);
  await updateProduct(request, 2, { 'product[colors]': two });
  await updateProduct(request, 3, { 'product[colors]': two, 'product[sell_pack]': 'true', 'product[pack_size]': '10', 'product[pack_price]': '900' });
  await updateProduct(request, 5, { 'product[colors]': two });
  await updateProduct(request, 4, { 'product[colors]': JSON.stringify(SIX) });
  await updateProduct(request, 8, { 'product[colors]': two });
  await updateProduct(request, 7, { 'product[colors]': JSON.stringify([PINK]) });
});

test('cards show the colors only of products with several, and the row says how many', async ({ page }) => {
  await page.goto('/products');
  const notebook = swatches(card(page, 'Red Notebook'), 'Red Notebook');
  await expect(notebook.getByRole('button')).toHaveCount(2);
  await expect(notebook.getByRole('button', { name: 'Pink', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(card(page, 'Red Notebook')).toContainText('2 colors');
  // One color, or none: no swatches.
  await expect(card(page, 'Eraser').getByRole('group', { name: /^Colors of/ })).toHaveCount(0);
  await expect(card(page, 'Blue Ball Pen').getByRole('group', { name: /^Colors of/ })).toHaveCount(0);
  // Six colors on a desktop card: three, and "+3" for the rest.
  const glue = swatches(card(page, 'Glue Stick'), 'Glue Stick');
  await expect(glue.getByRole('button', { name: /^(Pink|Blue|Green)$/ })).toHaveCount(3);
  await expect(glue.getByRole('button', { name: /^(White|Black|Yellow)$/ })).toHaveCount(0);
  await expect(glue.getByRole('button', { name: 'More colors of Glue Stick' })).toHaveText('+3');
});

test('a color picked on the card goes into the cart in it, each color its own line, through to the order', async ({ page }) => {
  await page.goto('/products');
  const notebook = card(page, 'Red Notebook');
  // Nothing picked yet: the button still opens the dialog.
  await expect(notebook.getByRole('button', { name: 'Choose color for Red Notebook' })).toHaveAttribute('aria-haspopup', 'dialog');

  await swatches(notebook, 'Red Notebook').getByRole('button', { name: 'Blue', exact: true }).click();
  await expect(swatches(notebook, 'Red Notebook').getByRole('button', { name: 'Blue', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(notebook).toContainText('Color: Blue');
  await notebook.getByRole('button', { name: 'Add Red Notebook in Blue to cart' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(notebook.getByRole('button', { name: 'One more Red Notebook' })).toBeVisible();
  await notebook.getByRole('button', { name: 'One more Red Notebook' }).click();

  // Another color: its own line, starting from Add to cart.
  await swatches(notebook, 'Red Notebook').getByRole('button', { name: 'Pink', exact: true }).click();
  await notebook.getByRole('button', { name: 'Add Red Notebook in Pink to cart' }).click();
  await expect(notebook).toContainText('3 in cart');
  expect(await cartLines(page)).toEqual([
    expect.objectContaining({ name: 'Red Notebook', color: 'Blue', quantity: 2 }),
    expect.objectContaining({ name: 'Red Notebook', color: 'Pink', quantity: 1 }),
  ]);

  await page.goto('/cart');
  await expect(page.locator('main').getByRole('spinbutton', { name: 'Quantity of Red Notebook (Blue)' })).toHaveValue('2');
  await expect(page.locator('main').getByRole('spinbutton', { name: 'Quantity of Red Notebook (Pink)' })).toHaveValue('1');

  await page.goto('/checkout');
  await expect(page.locator('aside')).toContainText('Red Notebook (Blue) × 2');
  await expect(page.locator('aside')).toContainText('Red Notebook (Pink) × 1');
  await page.getByLabel('Full name *').fill('Swatch Shopper');
  await page.getByLabel('Phone number *').fill('03001112244');
  await page.getByLabel('Address *').fill('3 Swatch Street, Farid Town, Sahiwal');
  await chooseCity(page, 'Sahiwal');
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page).toHaveURL(/\/order-confirmation\/\d+#t=/);
  await expect(page.locator('main')).toContainText('Red Notebook (Blue)');
  await expect(page.locator('main')).toContainText('Red Notebook (Pink)');
});

test('with sizes or packs too, the dialog starts with the picked color and asks for the rest', async ({ page }) => {
  await page.goto('/products');
  const markers = card(page, 'Marker Set');
  await expect(markers.getByRole('button', { name: 'Choose options for Marker Set' })).toBeVisible();
  await swatches(markers, 'Marker Set').getByRole('button', { name: 'Blue', exact: true }).click();
  await markers.getByRole('button', { name: 'Choose size for Marker Set' }).click();
  const dialog = page.getByRole('dialog', { name: 'Marker Set' });
  await expect(dialog).toContainText('Choose a size');
  await expect(dialog.getByRole('heading', { name: 'Color: Blue' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Add to cart' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Please select a size before adding this product to your cart.');
  await dialog.getByRole('button', { name: /^Small/ }).click();
  await dialog.getByRole('button', { name: 'Add to cart' }).click();
  await expect(dialog).toHaveCount(0);
  expect(await cartLines(page)).toContainEqual(expect.objectContaining({ name: 'Marker Set', sizeName: 'Small', color: 'Blue', quantity: 1 }));

  // Colors and packs: still a choice to make after the color.
  const box = card(page, 'Geometry Box');
  await swatches(box, 'Geometry Box').getByRole('button', { name: 'Pink', exact: true }).click();
  await box.getByRole('button', { name: 'Choose options for Geometry Box' }).click();
  const boxDialog = page.getByRole('dialog', { name: 'Geometry Box' });
  await expect(boxDialog.getByRole('group', { name: 'Colors' }).getByRole('button', { name: 'Pink', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');

  // "+3" opens the dialog with all six colors.
  await card(page, 'Glue Stick').getByRole('button', { name: 'More colors of Glue Stick' }).click();
  const glue = page.getByRole('dialog', { name: 'Glue Stick' });
  await expect(glue.getByRole('group', { name: 'Colors' }).getByRole('button')).toHaveCount(6);
  await glue.getByRole('button', { name: 'Yellow', exact: true }).click();
  await glue.getByRole('button', { name: 'Add to cart' }).click();
  await expect(glue).toHaveCount(0);
  expect(await cartLines(page)).toContainEqual(expect.objectContaining({ name: 'Glue Stick', color: 'Yellow', quantity: 1 }));
});

test('a sold-out product shows its colors but none can be picked', async ({ page }) => {
  await page.goto('/products?search=Stapler');
  const stapler = card(page, 'Stapler');
  await expect(stapler.getByRole('button', { name: 'Out of stock: Stapler' })).toBeDisabled();
  for (const name of ['Pink', 'Blue']) await expect(swatches(stapler, 'Stapler').getByRole('button', { name, exact: true })).toBeDisabled();
});

test('a color taken off the product is refused in the cart, and leaves the card', async ({ page, request }) => {
  await page.goto('/products');
  const notebook = card(page, 'Red Notebook');
  await swatches(notebook, 'Red Notebook').getByRole('button', { name: 'Pink', exact: true }).click();
  await notebook.getByRole('button', { name: 'Add Red Notebook in Pink to cart' }).click();

  await updateProduct(request, 2, { 'product[colors]': JSON.stringify([BLUE, { name: 'Green', hex: '#2E7D32' }]) });
  await page.goto('/cart');
  await expect(page.locator('main')).toContainText('The color “Pink” of “Red Notebook” is no longer available.');
  await page.goto('/products');
  const left = swatches(card(page, 'Red Notebook'), 'Red Notebook');
  await expect(left.getByRole('button')).toHaveCount(2);
  await expect(left.getByRole('button', { name: 'Pink', exact: true })).toHaveCount(0);
});

for (const width of [320, 390]) {
  test(`on a ${width}px phone the swatches are 44px targets and fit the card`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/products');
    // Six colors on a phone card: two, and "+4".
    const glue = swatches(card(page, 'Glue Stick'), 'Glue Stick');
    await expect(glue.getByRole('button', { name: /^(Pink|Blue)$/ })).toHaveCount(2);
    await expect(glue.getByRole('button', { name: 'Green', exact: true })).toBeHidden();
    await expect(glue.getByRole('button', { name: 'More colors of Glue Stick' })).toHaveText('+4');
    for (const target of await glue.getByRole('button').filter({ visible: true }).all()) {
      const box = (await target.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    const [group, article] = [(await glue.boundingBox())!, (await card(page, 'Glue Stick').boundingBox())!];
    expect(group.x).toBeGreaterThanOrEqual(article.x);
    expect(group.x + group.width).toBeLessThanOrEqual(article.x + article.width);
    expect(await fitsWidth(page)).toBe(true);
  });
}

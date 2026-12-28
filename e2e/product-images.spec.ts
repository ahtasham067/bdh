import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ACCOUNTS, adminToken, cloudinaryCalls, fitsWidth, loginAdmin, photoPng, resetData, watchConsole } from './support';

// A product's pictures (lib/product-images.ts, migration 20261119000001): at most 5, exactly one the
// cover. The API refuses a sixth, a wrong type, a file over 4 MB and an account without the Products
// right; deleting the cover makes the next one the cover. The admin uploads, sets the cover and deletes
// on the product form; cards and the cart show the cover only; the product page shows them all
// (thumbnails from 1024, a swipe with a counter and a zoom below). Seed: Blue Ball Pen has one uploaded
// picture (a cover since the migration), Red Notebook only the old site's path, Geometry Box none.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);
test.afterAll(resetData);

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const picture = (name: string, buffer = PNG, mimeType = 'image/png') => ({ name, mimeType, buffer });
const PASSWORD = 'pictures-pass-1';

const PHOTO = photoPng();

interface Picture {
  id: number;
  url: string;
  isCover: boolean;
  position: number;
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function upload(request: APIRequestContext, token: string, productId: number, file = picture('photo.png')) {
  return request.post(`/api/products/${productId}/images`, { headers: bearer(token), multipart: { image: file } });
}

async function pictures(request: APIRequestContext, token: string, productId: number): Promise<Picture[]> {
  const response = await request.get(`/api/products/${productId}/images`, { headers: bearer(token) });
  expect(response.status()).toBe(200);
  return ((await response.json()) as { images: Picture[] }).images;
}

const cover = (images: Picture[]) => images.filter((image) => image.isCover);
/** A picture's file in a Cloudinary address (`…/v1/<public id>.png`), as a pattern. */
const fileOf = (url: string) => new RegExp(url.replace(/^.*\/v1\//, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

/** Every picture the browser asks of Cloudinary's test cloud, and the old site's, loads (PHOTO). */
async function servePhotos(page: Page) {
  await page.route('https://res.cloudinary.com/parity/**', (route) => route.fulfill({ contentType: 'image/png', body: PHOTO }));
  await page.route('https://cdn.example.com/**', (route) => route.fulfill({ contentType: 'image/png', body: PHOTO }));
}

test.describe('the API', () => {
  test('five pictures at most, the first one the cover, mirrored as the product image', async ({ request }) => {
    const token = await adminToken(request);
    // Glue Stick has none.
    expect(await pictures(request, token, 4)).toEqual([]);
    for (let n = 1; n <= 5; n += 1) {
      const response = await upload(request, token, 4, picture(`glue-${n}.png`));
      expect(response.status(), await response.text()).toBe(201);
    }
    const images = await pictures(request, token, 4);
    expect(images).toHaveLength(5);
    expect(cover(images)).toHaveLength(1);
    expect(cover(images)[0].position).toBe(1);
    expect(images.map((image) => image.position)).toEqual([1, 2, 3, 4, 5]);

    const sixth = await upload(request, token, 4, picture('glue-6.png'));
    expect(sixth.status()).toBe(422);
    expect(await sixth.json()).toMatchObject({ message: 'A product can have at most 5 pictures.' });

    // The product's own image is the cover; its details list all five, cover first.
    const product = await (await request.get('/api/products/4')).json();
    expect(product.image).toBe(cover(images)[0].url);
    expect(product.images).toHaveLength(5);
    expect(product.images[0]).toMatchObject({ url: cover(images)[0].url, isCover: true });
    // Lists keep the cover only.
    const listed = await (await request.get('/api/products?search=Glue%20Stick')).json();
    const glue = (listed.products as Record<string, unknown>[]).find((entry) => entry.id === 4)!;
    expect(glue.image).toBe(cover(images)[0].url);
    expect(glue).not.toHaveProperty('images');
  });

  test('set the cover, then delete it: the next picture becomes the cover, and its file is deleted', async ({ request }) => {
    const token = await adminToken(request);
    const before = await pictures(request, token, 4);
    const third = before.find((image) => image.position === 3)!;
    const set = await request.put(`/api/products/4/images/${third.id}/cover`, { headers: bearer(token) });
    expect(set.status()).toBe(200);
    const after = ((await set.json()) as { images: Picture[] }).images;
    expect(cover(after)).toEqual([expect.objectContaining({ id: third.id, isCover: true })]);
    expect(after[0].id).toBe(third.id);
    expect((await (await request.get('/api/products/4')).json()).image).toBe(third.url);

    const removed = await request.delete(`/api/products/4/images/${third.id}`, { headers: bearer(token) });
    expect(removed.status()).toBe(200);
    const left = ((await removed.json()) as { images: Picture[] }).images;
    expect(left).toHaveLength(4);
    expect(cover(left)).toEqual([expect.objectContaining({ position: 1 })]);
    expect((await (await request.get('/api/products/4')).json()).image).toBe(cover(left)[0].url);
    const publicId = third.url.replace(/^.*\/v1\//, '').replace(/\.png$/, '');
    await expect.poll(async () => (await cloudinaryCalls()).some((call) => call.action === 'destroy' && call.publicId === publicId)).toBe(true);

    // A picture that is gone, or another product's, is not found.
    expect((await request.delete(`/api/products/4/images/${third.id}`, { headers: bearer(token) })).status()).toBe(404);
    expect((await request.put(`/api/products/7/images/${left[0].id}/cover`, { headers: bearer(token) })).status()).toBe(404);
  });

  test('a single picture is the cover; deleting it leaves the placeholder', async ({ request }) => {
    const token = await adminToken(request);
    const added = await upload(request, token, 8, picture('stapler.png'));
    expect(added.status()).toBe(201);
    const { image } = (await added.json()) as { image: Picture };
    expect(image).toMatchObject({ isCover: true, position: 1 });
    const product = await (await request.get('/api/products/8')).json();
    expect(product.image).toBe(image.url);
    // One picture: no list (the cover is the product's image).
    expect(product).not.toHaveProperty('images');

    expect((await request.delete(`/api/products/8/images/${image.id}`, { headers: bearer(token) })).status()).toBe(200);
    expect((await (await request.get('/api/products/8')).json()).image).toBe('/products/stapler.jpg');
  });

  test('only JPEG, PNG and WebP, up to 4 MB', async ({ request }) => {
    const token = await adminToken(request);
    const gif = await upload(
      request,
      token,
      8,
      picture('anim.gif', Buffer.from('GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff!', 'latin1'), 'image/gif'),
    );
    expect(gif.status()).toBe(422);
    expect(await gif.json()).toMatchObject({ message: 'Only JPEG, PNG and WebP pictures can be uploaded.' });
    // The type is read from the bytes, not the name.
    const text = await upload(request, token, 8, picture('fake.png', Buffer.from('not a picture at all'), 'image/png'));
    expect(text.status()).toBe(422);
    expect(await text.json()).toMatchObject({ message: 'Only JPEG, PNG and WebP pictures can be uploaded.' });

    const big = await upload(request, token, 8, picture('big.png', Buffer.concat([PNG, Buffer.alloc(4 * 1024 * 1024)])));
    expect(big.status()).toBe(422);
    expect(await big.json()).toMatchObject({ message: 'Each picture must be smaller than 4 MB.' });
    expect(await pictures(request, token, 8)).toEqual([]);
  });

  test('the Products right decides: a sub-user without it is refused, one with it may', async ({ request }) => {
    const owner = await (
      await request.post('/api/admin/login', { data: { username: ACCOUNTS.superAdmin.username, password: ACCOUNTS.superAdmin.password } })
    ).json();
    for (const [username, permissions] of [
      ['picorders', ['orders']],
      ['picproducts', ['products']],
    ] as const) {
      const created = await request.post('/api/admin/staff', {
        headers: bearer(owner.token),
        data: { username, email: `${username}@example.com`, password: PASSWORD, role: 'staff', permissions },
      });
      expect(created.status(), await created.text()).toBe(201);
    }
    const tokenOf = async (username: string) =>
      (await (await request.post('/api/admin/login', { data: { username, password: PASSWORD } })).json()).token as string;

    const orders = await tokenOf('picorders');
    expect((await request.get('/api/products/8/images', { headers: bearer(orders) })).status()).toBe(403);
    expect((await upload(request, orders, 8)).status()).toBe(403);
    const glue = await pictures(request, await adminToken(request), 4);
    expect((await request.delete(`/api/products/4/images/${glue[1].id}`, { headers: bearer(orders) })).status()).toBe(403);
    expect((await request.put(`/api/products/4/images/${glue[1].id}/cover`, { headers: bearer(orders) })).status()).toBe(403);
    // Customers and visitors neither.
    expect((await request.get('/api/products/8/images')).status()).toBe(401);

    const products = await tokenOf('picproducts');
    const added = await upload(request, products, 8, picture('by-staff.png'));
    expect(added.status()).toBe(201);
    const { image } = (await added.json()) as { image: Picture };
    expect((await request.delete(`/api/products/8/images/${image.id}`, { headers: bearer(products) })).status()).toBe(200);
  });

  test('products from before: the uploaded picture is its cover, the old site path stays its picture', async ({ request }) => {
    const token = await adminToken(request);
    const pen = await pictures(request, token, 1);
    expect(pen).toEqual([expect.objectContaining({ isCover: true, position: 1, url: expect.stringMatching(/wv54q89zxj24y2euuehjyz61qcqv\.jpg$/) })]);
    expect((await (await request.get('/api/products/1')).json()).image).toBe(pen[0].url);

    // Red Notebook has only the old site's path: listed as such, and kept as picture 1 when one is added.
    const notebook = await request.get('/api/products/2/images', { headers: bearer(token) });
    expect(await notebook.json()).toMatchObject({ images: [], legacyImage: 'https://cdn.example.com/legacy/red-notebook.jpg' });
    expect((await (await request.get('/api/products/2')).json()).image).toBe('https://cdn.example.com/legacy/red-notebook.jpg');
  });
});

test.describe('the browser', () => {
  test('desktop: the admin adds 1, 3, then 5 pictures, sets the cover and deletes one', async ({ page, request }) => {
    const problems = watchConsole(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await servePhotos(page);
    // The pictures go up one at a time (each answer lists every picture stored so far, so two at once
    // could count one twice or hide one): counted in the page, as the browser sends and ends them.
    await page.addInitScript(() => {
      const uploads = { sent: 0, active: 0, most: 0 };
      (window as unknown as { pictureUploads: typeof uploads }).pictureUploads = uploads;
      const open = XMLHttpRequest.prototype.open;
      const send = XMLHttpRequest.prototype.send;
      const picked = new WeakSet<XMLHttpRequest>();
      XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
        if (method === 'POST' && /\/api\/products\/7\/images$/.test(String(url))) picked.add(this);
        return (open as (...args: unknown[]) => void).call(this, method, url, ...rest);
      } as typeof XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
        if (picked.has(this)) {
          uploads.sent += 1;
          uploads.active += 1;
          uploads.most = Math.max(uploads.most, uploads.active);
          // readyState 4 comes before load, so before the page can start the next one.
          this.addEventListener('readystatechange', () => {
            if (this.readyState === 4) uploads.active -= 1;
          });
        }
        return send.call(this, body);
      };
    });
    const uploads = () => page.evaluate(() => (window as unknown as { pictureUploads: { sent: number; active: number; most: number } }).pictureUploads);
    // An upload can be held back, to see the ones after it wait.
    let hold: Promise<void> | null = null;
    await page.route('**/api/products/7/images', async (route) => {
      if (route.request().method() === 'POST' && hold) {
        const waitFor = hold;
        hold = null;
        await waitFor;
      }
      await route.continue();
    });
    await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
    await page.goto('/admin/products/7');
    const section = page.getByRole('region', { name: 'Pictures', exact: true });
    const tiles = section.getByRole('list', { name: 'Product pictures' }).getByRole('listitem');
    const onTheirWay = section.getByRole('img', { name: /^(Uploading|Waiting to upload) / });
    await expect(section.getByText('0 of 5 pictures')).toBeVisible();

    const input = page.locator('#product-images');
    await input.setInputFiles([picture('eraser-1.png')]);
    await expect(section.getByText('1 of 5 pictures')).toBeVisible();
    await expect(tiles).toHaveCount(1);
    await expect(tiles.first().getByText('Cover', { exact: true })).toBeVisible();
    await expect(onTheirWay).toHaveCount(0);

    // A file that isn't a picture, between two: shown with why, taking no room; the other two go up.
    await input.setInputFiles([picture('eraser-2.png'), picture('notes.txt', Buffer.from('not a picture'), 'text/plain'), picture('eraser-3.png')]);
    await expect(section.getByText('3 of 5 pictures')).toBeVisible();
    await expect(section.getByRole('alert').filter({ hasText: 'notes.txt' })).toBeVisible();
    await expect.poll(async () => (await uploads()).sent).toBe(3);
    await expect(section.getByRole('progressbar')).toHaveCount(0);
    await section.getByRole('button', { name: 'Dismiss' }).click();
    await expect(onTheirWay).toHaveCount(0);
    await expect(tiles).toHaveCount(3);

    // While eraser-4 is held back, eraser-5 waits its turn, the count already says five, and the cover
    // and delete buttons wait too.
    let release!: () => void;
    hold = new Promise<void>((resolve) => (release = resolve));
    await input.setInputFiles([picture('eraser-4.png'), picture('eraser-5.png')]);
    await expect(section.getByText('5 of 5 pictures')).toBeVisible();
    await expect(section.getByRole('img', { name: 'Waiting to upload eraser-5.png' })).toBeVisible();
    await expect(section.getByRole('progressbar', { name: 'Uploading eraser-4.png' })).toBeVisible();
    await expect(section.getByRole('button', { name: 'Set as cover: picture 2' })).toBeDisabled();
    await expect(section.getByRole('button', { name: 'Delete picture 1' })).toBeDisabled();
    await expect.poll(async () => (await uploads()).sent).toBe(4);
    release();
    await expect(onTheirWay).toHaveCount(0);
    await expect(section.getByText('5 of 5 pictures')).toBeVisible();
    await expect(tiles).toHaveCount(5);
    await expect(section.getByRole('alert')).toHaveCount(0);
    expect(await uploads()).toEqual({ sent: 5, active: 0, most: 1 });
    await expect(input).toBeDisabled();
    await expect(section.getByText('Five pictures: delete one to add another')).toBeVisible();
    await expect(section.getByText('Cover', { exact: true })).toHaveCount(1);
    await expect(section.getByRole('button', { name: 'Set as cover: picture 2' })).toBeEnabled();
    const stored = await pictures(request, await adminToken(request), 7);
    expect(stored.map((image) => image.position)).toEqual([1, 2, 3, 4, 5]);

    // The third becomes the cover: it moves first, with the badge.
    const token = await adminToken(request);
    const third = (await pictures(request, token, 7)).find((image) => image.position === 3)!;
    await section.getByRole('button', { name: 'Set as cover: picture 3' }).click();
    await expect.poll(async () => cover(await pictures(request, token, 7))[0]?.id).toBe(third.id);
    await expect(tiles.first().getByText('Cover', { exact: true })).toBeVisible();
    await expect(tiles.first().locator('img')).toHaveAttribute('src', fileOf(third.url));

    // Delete one (asked first): four left, room for one more.
    await section.getByRole('button', { name: 'Delete picture 2' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect(section.getByText('4 of 5 pictures')).toBeVisible();
    await expect(input).toBeEnabled();
    expect(problems).toEqual([]);
  });

  test('desktop: cards and the cart show the cover only; the product page shows every picture', async ({ page, request }) => {
    const problems = watchConsole(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await servePhotos(page);
    const images = await pictures(request, await adminToken(request), 7);
    const coverUrl = cover(images)[0].url;

    await page.goto('/categories/general-store');
    const card = page.locator('[data-view] article').filter({ has: page.getByRole('heading', { name: 'Eraser', exact: true }) });
    await expect(card.locator('img')).toHaveCount(1);
    await expect(card.locator('img')).toHaveAttribute('src', fileOf(coverUrl));

    await page.goto('/products/eraser');
    const gallery = page.getByRole('region', { name: 'Pictures of Eraser' });
    await expect(gallery).toBeVisible();
    // The cover first, loaded at once; the others lazily.
    const photos = gallery.locator('img');
    await expect(photos).toHaveCount(4);
    await expect(photos.first()).toHaveAttribute('alt', 'Eraser, image 1 of 4');
    await expect(photos.first()).toHaveAttribute('src', fileOf(coverUrl));
    await expect(photos.first()).toHaveAttribute('loading', 'eager');
    await expect(photos.first()).toHaveAttribute('fetchpriority', 'high');
    for (const index of [1, 2, 3]) await expect(photos.nth(index)).toHaveAttribute('loading', 'lazy');
    // A square well: no shift when the photos load.
    const well = (await gallery.locator('.snap-x').boundingBox())!;
    expect(Math.abs(well.width - well.height)).toBeLessThan(1);

    // Thumbnails choose the picture; the counter is for phones.
    const thumbs = page.getByRole('list', { name: 'Choose a picture' }).getByRole('button');
    await expect(thumbs).toHaveCount(4);
    await expect(thumbs.first()).toHaveAttribute('aria-current', 'true');
    await expect(gallery.getByText('1 / 4')).toBeHidden();
    await page.getByRole('button', { name: 'Show image 3 of 4' }).click();
    await expect(page.getByRole('button', { name: 'Show image 3 of 4' })).toHaveAttribute('aria-current', 'true');
    await expect(photos.nth(2)).toBeInViewport();
    // The arrow keys move along too.
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('button', { name: 'Show image 4 of 4' })).toHaveAttribute('aria-current', 'true');

    // The structured data lists all four, the cover first; the share image is the cover.
    const html = await (await page.request.get('/products/eraser')).text();
    const schemas = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((match) => [JSON.parse(match[1])].flat());
    const schema = schemas.find((entry: { '@type': string }) => entry['@type'] === 'Product');
    expect(schema.image).toHaveLength(4);
    expect(schema.image[0]).toBe(coverUrl);
    expect(/<meta property="og:image" content="([^"]+)"/.exec(html)?.[1]).toMatch(fileOf(coverUrl));

    // Into the cart: the cover.
    await page.locator('main').getByRole('button', { name: 'Add to cart' }).click();
    await page.goto('/cart');
    const line = page.locator('main li').filter({ hasText: 'Eraser' }).first();
    await expect(line.locator('img')).toHaveCount(1);
    await expect(line.locator('img')).toHaveAttribute('src', fileOf(coverUrl));
    expect(problems).toEqual([]);
  });

  test('phone: swipe with a counter, tap to zoom, within the screen', async ({ page }) => {
    const problems = watchConsole(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await servePhotos(page);
    await page.goto('/products/eraser');
    const gallery = page.getByRole('region', { name: 'Pictures of Eraser' });
    await expect(gallery.getByText('1 / 4')).toBeVisible();
    await expect(page.getByRole('list', { name: 'Choose a picture' })).toBeHidden();

    // A swipe (the track scrolled one picture along) moves the counter.
    await gallery.locator('.snap-x').evaluate((track) => track.scrollTo({ left: track.clientWidth, behavior: 'instant' }));
    await expect(gallery.getByText('2 / 4')).toBeVisible();

    // A tap opens the picture large, with its own counter and the others a button away.
    await gallery.getByRole('button', { name: 'Zoom: Eraser, image 2 of 4' }).click();
    const dialog = page.getByRole('dialog', { name: 'Eraser, image 2 of 4' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('2 / 4')).toBeVisible();
    await dialog.getByRole('button', { name: 'Zoom' }).click();
    await expect(dialog.getByRole('button', { name: 'Zoom' })).toHaveAttribute('aria-pressed', 'true');
    await dialog.getByRole('button', { name: 'Next image' }).click();
    await expect(page.getByRole('dialog', { name: 'Eraser, image 3 of 4' })).toBeVisible();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Zoom' })).toHaveAttribute('aria-pressed', 'false');
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await fitsWidth(page)).toBe(true);
    expect(problems).toEqual([]);
  });

  test('one picture: no counter or thumbnails; none: the placeholder', async ({ page }) => {
    const problems = watchConsole(page);
    await servePhotos(page);
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/products/blue-ball-pen');
      const gallery = page.getByRole('region', { name: 'Pictures of Blue Ball Pen' });
      await expect(gallery.locator('img')).toHaveCount(1);
      await expect(gallery.locator('img')).toHaveAttribute('alt', 'Blue Ball Pen');
      await expect(gallery.getByText(/\d \/ \d/)).toHaveCount(0);
      await expect(page.getByRole('list', { name: 'Choose a picture' })).toHaveCount(0);

      // The old site's picture still shows.
      await page.goto('/products/red-notebook');
      await expect(page.getByRole('region', { name: 'Pictures of Red Notebook' }).locator('img')).toHaveAttribute(
        'src',
        'https://cdn.example.com/legacy/red-notebook.jpg',
      );

      await page.goto('/products/geometry-box');
      await expect(page.getByRole('heading', { level: 1, name: 'Geometry Box' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Pictures of Geometry Box' })).toHaveCount(0);
      await expect(page.locator('main .aspect-square svg').first()).toBeVisible();
      await expect(page.locator('main .aspect-square img')).toHaveCount(0);
    }
    expect(problems).toEqual([]);
  });

  test('phone: the admin picks pictures for a new product, chooses its cover, and they upload after Create', async ({ page, request }) => {
    const problems = watchConsole(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await servePhotos(page);
    await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
    await page.goto('/admin/products/new');
    await page.locator('#name').fill('Picture Test Ruler');
    await page.locator('#stock').fill('5');
    await page.locator('#cost').fill('20');
    await page.locator('#product-price').fill('40');
    const section = page.getByRole('region', { name: 'Pictures', exact: true });
    await page.locator('#product-images').setInputFiles([picture('ruler-1.png'), picture('ruler-2.png'), picture('ruler-3.png')]);
    await expect(section.getByText('3 of 5 pictures')).toBeVisible();
    // A file of the wrong kind is refused before anything is sent.
    await page.locator('#product-images').setInputFiles([picture('notes.txt', Buffer.from('text'), 'text/plain')]);
    await expect(section.getByText('Only JPEG, PNG and WebP pictures can be uploaded.')).toBeVisible();
    await expect(section.getByText('3 of 5 pictures')).toBeVisible();
    await section.getByRole('button', { name: 'Set as cover: picture 2' }).click();
    await expect(section.getByRole('listitem').nth(1).getByText('Cover', { exact: true })).toBeVisible();
    expect(await fitsWidth(page)).toBe(true);
    await page.getByRole('button', { name: 'Create product' }).click();
    await expect(page).toHaveURL('/admin/products');

    const listed = await (await request.get('/api/products?search=Picture%20Test%20Ruler')).json();
    const ruler = (listed.products as { id: number; image: string }[])[0];
    const images = await pictures(request, await adminToken(request), ruler.id);
    expect(images).toHaveLength(3);
    // The chosen cover went up first.
    expect(cover(images)[0].position).toBe(1);
    expect(ruler.image).toBe(cover(images)[0].url);
    const uploads = (await cloudinaryCalls()).filter((call) => call.action === 'upload');
    expect(uploads.length).toBeGreaterThanOrEqual(3);
    expect(problems).toEqual([]);
  });
});

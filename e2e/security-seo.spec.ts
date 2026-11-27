import { readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ACCOUNTS, loginAdmin, loginCustomer, resetData } from './support';
import { STORE_CONTACT } from '../lib/store-contact';

const TELEPHONE = STORE_CONTACT.phoneHref.replace(/^tel:/, '');

// Production hardening (docs/SECURITY_AUDIT.md) and SEO: what anonymous callers
// can see, the security headers, brute-force protection, input limits, robots.txt, the sitemap,
// canonical URLs, structured data and noindex rules. The test stack's site URL is
// http://localhost:3000 (NEXT_PUBLIC_SITE_URL in scripts/parity/lib/stack.ts).
test.beforeAll(resetData);

const SITE = 'http://localhost:3000';

async function adminToken(request: APIRequestContext): Promise<string> {
  const response = await request.post('/api/admin/login', { data: { username: ACCOUNTS.admin.username, password: ACCOUNTS.admin.password } });
  return ((await response.json()) as { token: string }).token;
}

async function jsonLd(page: Page): Promise<Record<string, unknown>[]> {
  const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
  return blocks.flatMap((block) => {
    const parsed = JSON.parse(block);
    return Array.isArray(parsed) ? parsed : [parsed];
  });
}

// The robots tag in the HTML the server sends, which is what search engines read. (A browser on /checkout
// or /orders without a login moves on to /login, and for a moment its head holds both pages' tags.)
async function robotsOf(request: APIRequestContext, path: string): Promise<string> {
  const html = await (await request.get(path)).text();
  const tags = [...html.matchAll(/<meta name="robots" content="([^"]*)"/g)].map((match) => match[1]);
  expect(tags, path).toHaveLength(1);
  return tags[0];
}

test('anonymous visitors never see what products cost the shop; admins do', async ({ request }) => {
  const list = await (await request.get('/api/products?perPage=50&include_sizes=true')).json();
  expect(list.products.length).toBeGreaterThan(0);
  expect(JSON.stringify(list)).not.toContain('purchasingPrice');
  const markers = await (await request.get('/api/products/5?include_sizes=true')).json();
  expect(markers).not.toHaveProperty('purchasingPrice');
  expect(markers.sizes[0]).not.toHaveProperty('purchasingPrice');
  // The unused legacy admin product routes, which served costs to anyone, are gone.
  expect((await request.get('/api/admin/products')).status()).toBe(404);
  expect((await request.get('/api/admin/products/5')).status()).toBe(404);

  const token = await adminToken(request);
  const forAdmin = await (await request.get('/api/products/5?include_sizes=true', { headers: { Authorization: `Bearer ${token}` } })).json();
  expect(forAdmin.purchasingPrice).toBe('120.0');
});

test('every page and API answer with the security headers', async ({ request }) => {
  for (const path of ['/', '/products', '/admin/login', '/api/products?perPage=1']) {
    const headers = (await request.get(path)).headers();
    expect(headers['content-security-policy'], path).toContain("frame-ancestors 'none'");
    expect(headers['content-security-policy'], path).toContain("default-src 'self'");
    expect(headers['content-security-policy'], path).not.toContain('unsafe-eval');
    expect(headers['x-frame-options'], path).toBe('DENY');
    expect(headers['x-content-type-options'], path).toBe('nosniff');
    expect(headers['strict-transport-security'], path).toContain('max-age=63072000');
    expect(headers['referrer-policy'], path).toBe('strict-origin-when-cross-origin');
    expect(headers['x-powered-by'], path).toBeUndefined();
  }
});

test('repeated wrong passwords lock an account for a while, with a message people understand', async ({ page, request }) => {
  const attempt = (password: string) => request.post('/api/auth/user-login', { data: { emailOrPhone: ACCOUNTS.sara.email, password } });
  for (let i = 0; i < 10; i += 1) expect((await attempt('wrong-password')).status()).toBe(401);
  // The 11th attempt is refused, even with the right password.
  const blocked = await attempt(ACCOUNTS.sara.password);
  expect(blocked.status()).toBe(429);
  expect(blocked.headers()['retry-after']).toBe('900');
  expect(await blocked.json()).toMatchObject({ message: 'Too many attempts. Please wait a few minutes and try again.' });

  await page.goto('/login');
  await page.getByPlaceholder('your@email.com or 0300xxxxxxx').fill(ACCOUNTS.sara.email);
  await page.getByPlaceholder('••••••••').fill(ACCOUNTS.sara.password);
  await page.locator('form').getByRole('button', { name: 'Log in' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('Too many attempts. Please wait a few minutes and try again.');

  // Another account is not affected; admins are locked the same way.
  const ali = await request.post('/api/auth/user-login', { data: { emailOrPhone: ACCOUNTS.ali.email, password: ACCOUNTS.ali.password } });
  expect(ali.status()).toBe(200);
  for (let i = 0; i < 10; i += 1) {
    expect((await request.post('/api/admin/login', { data: { username: ACCOUNTS.stockManager.username, password: 'wrong-password' } })).status()).toBe(401);
  }
  const admin = await request.post('/api/admin/login', { data: { username: ACCOUNTS.stockManager.username, password: ACCOUNTS.stockManager.password } });
  expect(admin.status()).toBe(429);
});

test('the contact form refuses oversized fields, and orders refuse tampered prices', async ({ request }) => {
  const contact = await request.post('/api/contact', { data: { name: 'Visitor', email: 'visitor@example.com', subject: 'Hello', message: 'x'.repeat(5001) } });
  expect(contact.status()).toBe(422);
  expect((await contact.json()).message).toBe('The message is too long. Please keep it under 5000 characters.');

  const login = await request.post('/api/auth/user-login', { data: { emailOrPhone: ACCOUNTS.ali.email, password: ACCOUNTS.ali.password } });
  const { token } = await login.json();
  const order = await request.post('/api/orders', {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      items: [{ id: 1, quantity: 1, price: 1 }],
      shippingAddress: { name: 'Ali', email: ACCOUNTS.ali.email, phone: ACCOUNTS.ali.phone, address: '1 Test Street', city: 'Sahiwal' },
      paymentMethod: 'cod',
      deliverySlot: 'tomorrow-3:00-PM',
      subtotal: 1,
      deliveryCharges: 0,
      total: 1,
    },
  });
  expect(order.status()).toBe(422);
  expect((await order.json()).errors).toEqual(['The price of “Blue Ball Pen” has changed to ₨50.']);
});

test('robots.txt keeps crawlers to the shop, and the sitemap lists only public pages', async ({ request }) => {
  const robots = await (await request.get('/robots.txt')).text();
  for (const rule of [
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /api/',
    'Disallow: /checkout',
    'Disallow: /cart',
    'Disallow: /orders',
    'Disallow: /account',
    'Disallow: /offline',
  ])
    expect(robots).toContain(rule);
  expect(robots).toContain(`Sitemap: ${SITE}/sitemap.xml`);

  const sitemap = await (await request.get('/sitemap.xml')).text();
  for (const page of [
    `${SITE}/</loc>`,
    `${SITE}/products</loc>`,
    `${SITE}/faq</loc>`,
    `${SITE}/contact</loc>`,
    `${SITE}/how-to-order</loc>`,
    `${SITE}/shipping-policy</loc>`,
    `${SITE}/return-policy</loc>`,
    `${SITE}/privacy-policy</loc>`,
    `${SITE}/terms</loc>`,
    `${SITE}/categories/stationery</loc>`,
    `${SITE}/products/geometry-box</loc>`,
  ]) {
    expect(sitemap).toContain(page);
  }
  for (const page of ['/cart', '/checkout', '/login', '/register', '/orders', '/admin', '?category=', '?search=']) expect(sitemap).not.toContain(page);
});

test('AI crawlers are welcomed by name, and kept out of the same private pages', async ({ request }) => {
  const robots = await (await request.get('/robots.txt')).text();
  const groups = robots.split(/\n\s*\n/).filter((group) => /User-Agent:/i.test(group));
  const ai = groups.find((group) => group.includes('User-Agent: GPTBot'));
  expect(ai, robots).toBeDefined();
  for (const bot of ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'PerplexityBot', 'Google-Extended', 'Applebot-Extended']) {
    expect(ai).toContain(`User-Agent: ${bot}`);
  }
  for (const rule of ['Allow: /', 'Disallow: /admin', 'Disallow: /api/', 'Disallow: /checkout', 'Disallow: /orders', 'Disallow: /order-confirmation'])
    expect(ai).toContain(rule);
});

test('the FAQ: 15 questions answered in the HTML, the same text as its FAQPage structured data', async ({ page, request }) => {
  await page.goto('/faq');
  await expect(page).toHaveTitle('FAQ: Buying Stationery in Sahiwal | BDH');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${SITE}/faq`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Buying Stationery in Sahiwal: FAQ');
  expect(await robotsOf(request, '/faq')).not.toContain('noindex');

  const faq = (await jsonLd(page)).find((schema) => schema['@type'] === 'FAQPage') as
    { mainEntity: { name: string; acceptedAnswer: { text: string } }[] } | undefined;
  expect(faq).toBeDefined();
  expect(faq!.mainEntity).toHaveLength(15);
  // Server-rendered: every question and answer is in the HTML a crawler gets.
  const html = await (await request.get('/faq')).text();
  const text = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  for (const { name, acceptedAnswer } of faq!.mainEntity) {
    await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
    expect(text).toContain(acceptedAnswer.text);
    expect(html).toContain(name.replace(/&/g, '&amp;'));
  }
  // The footer and the contact page lead to it.
  await expect(page.locator('footer').getByRole('link', { name: 'FAQ' })).toHaveAttribute('href', '/faq');
  await page.goto('/contact');
  await expect(page.getByRole('link', { name: 'See all questions about ordering' })).toHaveAttribute('href', '/faq');
});

test('/llms.txt sums up the shop for AI assistants, with links to its key pages', async ({ request }) => {
  const response = await request.get('/llms.txt');
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('text/plain');
  const text = await response.text();
  expect(text.startsWith('# Bharawan Di Hatti\n')).toBe(true);
  expect(text).toContain('Sahiwal');
  for (const link of [
    `(${SITE}/faq)`,
    `(${SITE}/products)`,
    `(${SITE}/contact)`,
    `(${SITE}/shipping-policy)`,
    `(${SITE}/return-policy)`,
    `(${SITE}/terms)`,
    `(${SITE}/categories/stationery)`,
  ])
    expect(text).toContain(link);
});

test('the IndexNow key file holds its key and nothing else', async ({ request }) => {
  // The key is the file's name (public/<key>.txt); INDEXNOW_KEY in lib/indexnow.ts repeats it (checked by Jest).
  const files = readdirSync(path.join(__dirname, '..', 'public')).filter((name) => /^[a-f0-9]{32}\.txt$/.test(name));
  expect(files).toHaveLength(1);
  const response = await request.get(`/${files[0]}`);
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('text/plain');
  expect(await response.text()).toBe(files[0].replace(/\.txt$/, ''));
});

test('a product has one address, its canonical URL, structured data and a described photo', async ({ page, request }) => {
  // /products/3 moves to the product's slug.
  await page.goto('/products/3');
  await expect(page).toHaveURL('/products/geometry-box');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${SITE}/products/geometry-box`);
  await expect(page).toHaveTitle('Geometry Box – Price in Sahiwal | BDH');
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', `${SITE}/products/geometry-box`);
  const robots = await robotsOf(request, '/products/geometry-box');
  expect(robots).toContain('index');
  expect(robots).not.toContain('noindex');

  const schemas = await jsonLd(page);
  expect(schemas).toContainEqual(
    expect.objectContaining({
      '@type': 'Product',
      name: 'Geometry Box',
      offers: expect.objectContaining({ '@type': 'Offer', price: '100.00', priceCurrency: 'PKR', availability: 'https://schema.org/InStock' }),
    }),
  );
  const breadcrumb = schemas.find((schema) => schema['@type'] === 'BreadcrumbList') as { itemListElement: { name: string; item: string }[] };
  expect(breadcrumb.itemListElement.map((step) => step.name)).toEqual(['Home', 'Stationery', 'Geometry Box']);
  // The visible breadcrumb links to the category's page.
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Stationery' }).click();
  await expect(page).toHaveURL('/categories/stationery');

  // Photos are described by the product's name (as the server renders them): the product page's and
  // the cards'.
  expect(await (await request.get('/products/blue-ball-pen')).text()).toContain('alt="Blue Ball Pen"');
  expect(await (await request.get('/products')).text()).toContain('alt="Blue Ball Pen"');
});

test('the storefront links every category, and a product its related products, in the HTML itself', async ({ request }) => {
  // What a crawler that runs no JavaScript sees, in the server's HTML rather than from the browser:
  // every page links all categories and the brands (the footer); the home tiles, the category list
  // and the listings' category filter link every category; a product links its own category (the
  // breadcrumb) and its related products.
  for (const path of ['/', '/products', '/categories/stationery', '/products/geometry-box']) {
    const html = await (await request.get(path)).text();
    expect(html, path).toContain('href="/categories"');
    expect(html, path).toContain('href="/brands"');
  }
  for (const path of ['/', '/categories', '/products', '/categories/stationery']) {
    const html = await (await request.get(path)).text();
    for (const category of ['/categories/stationery', '/categories/general-store', '/categories/art-supplies'])
      expect(html, path).toContain(`href="${category}"`);
  }
  const product = await (await request.get('/products/geometry-box')).text();
  expect(product).toContain('href="/categories/stationery"');
  const related = [...product.matchAll(/href="\/products\/([^"/?#]+)"/g)].map((match) => match[1]).filter((slug) => slug !== 'geometry-box');
  expect(related.length).toBeGreaterThan(0);
});

test('category pages, redirected old links, and pages kept out of search results', async ({ page, request }) => {
  await page.goto('/products?category=Stationery');
  await expect(page).toHaveURL('/categories/stationery');
  await expect(page.getByRole('heading', { level: 1, name: 'Stationery' })).toBeVisible();
  await expect(page).toHaveTitle('Stationery in Sahiwal: Prices & Delivery | BDH');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${SITE}/categories/stationery`);
  await expect(page.locator('article').first()).toBeVisible();
  // The category's products are in the HTML itself.
  expect(await (await request.get('/categories/stationery')).text()).toContain('Geometry Box');
  // Unknown pages answer 404 (not a "soft 404" page with a 200), so search engines drop them.
  expect((await request.get('/categories/no-such-category')).status()).toBe(404);
  expect((await request.get('/products/no-such-product')).status()).toBe(404);

  // The home page: the store and the site search as structured data.
  await page.goto('/');
  const home = await jsonLd(page);
  expect(home).toContainEqual(expect.objectContaining({ '@type': 'Store', telephone: TELEPHONE }));
  expect(home).toContainEqual(expect.objectContaining({ '@type': 'WebSite' }));
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new RegExp(`^${SITE}/?$`));

  for (const path of ['/cart', '/checkout', '/login', '/register', '/orders', '/account/delete', '/products?search=pen']) {
    expect(await robotsOf(request, path), path).toContain('noindex');
  }
  const admin = await robotsOf(request, '/admin/login');
  expect(admin).toContain('noindex');
  expect(admin).toContain('nofollow');
});

test('searching in a category stays out of search results; the contact page and offers name the store', async ({ page, request }) => {
  // The header's category search: for visitors, not an indexable page, canonical to the category.
  expect(await robotsOf(request, '/categories/stationery?search=Pen')).toContain('noindex');
  expect(await (await request.get('/categories/stationery?search=Pen')).text()).toContain(`<link rel="canonical" href="${SITE}/categories/stationery"/>`);
  expect(await robotsOf(request, '/categories/stationery')).not.toContain('noindex');

  await page.goto('/contact');
  const contact = await jsonLd(page);
  expect(contact).toContainEqual(expect.objectContaining({ '@type': 'Store', telephone: TELEPHONE }));
  const breadcrumb = contact.find((schema) => schema['@type'] === 'BreadcrumbList') as { itemListElement: { name: string }[] };
  expect(breadcrumb.itemListElement.map((step) => step.name)).toEqual(['Home', 'Contact']);
  // The shop's number: call and WhatsApp links on the contact cards and in the footer, and the meta description.
  await expect(page.locator(`main a[href="${STORE_CONTACT.phoneHref}"]`)).not.toHaveCount(0);
  await expect(page.locator(`main a[href="${STORE_CONTACT.whatsappUrl}"]`)).not.toHaveCount(0);
  await expect(page.locator(`footer a[href="${STORE_CONTACT.phoneHref}"]`)).toHaveText(STORE_CONTACT.phoneDisplay);
  await expect(page.locator(`footer a[href="${STORE_CONTACT.whatsappUrl}"]`)).toHaveCount(1);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', new RegExp(STORE_CONTACT.phoneDisplay.replace(/\+/g, '\\+')));
  expect(await page.content()).not.toMatch(/8734118|322 873/);

  await page.goto('/products/geometry-box');
  const product = (await jsonLd(page)).find((schema) => schema['@type'] === 'Product') as { offers: { seller: unknown } };
  expect(product.offers.seller).toEqual({ '@type': 'Store', '@id': `${SITE}/#store`, name: 'Bharawan Di Hatti' });
});

test('logging out ends the session on the server, so a copied refresh token stops working', async ({ page, request }) => {
  const refresh = (refreshToken: string) => request.post('/api/auth/refresh', { data: { refreshToken } });
  const storedRefresh = (key: string) => page.evaluate((name) => JSON.parse(localStorage.getItem(name) ?? '{}').refreshToken as string, key);

  // A session that is still open refreshes.
  const other = await request.post('/api/auth/user-login', { data: { emailOrPhone: ACCOUNTS.ali.email, password: ACCOUNTS.ali.password } });
  expect((await refresh(((await other.json()) as { refreshToken: string }).refreshToken)).status()).toBe(200);

  await loginCustomer(page, ACCOUNTS.ali.email, ACCOUNTS.ali.password);
  const customer = await storedRefresh('userAuth');
  expect(customer).toBeTruthy();
  await page.getByRole('button', { name: 'Account' }).click();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await expect(page).toHaveURL('/');
  await expect.poll(async () => (await refresh(customer)).status()).toBe(401);

  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  const admin = await storedRefresh('adminAuth');
  expect(admin).toBeTruthy();
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL('/admin/login');
  await expect.poll(async () => (await refresh(admin)).status()).toBe(401);
});

test('registering never sends the new customer to another site', async ({ page }) => {
  await page.goto('/register?redirect=https://example.com/login');
  await page.getByPlaceholder('Your Name').fill('Redirect Check');
  await page.getByPlaceholder('your@email.com').fill('redirect.check@example.com');
  await page.getByPlaceholder('0300xxxxxxx').fill('03335550009');
  await page.getByPlaceholder('Your delivery address').fill('9 Redirect Road');
  await page.getByPlaceholder('••••••••').nth(0).fill('secret123');
  await page.getByPlaceholder('••••••••').nth(1).fill('secret123');
  await page.getByRole('button', { name: 'Create Account' }).click();
  await expect(page).toHaveURL('/products');
});

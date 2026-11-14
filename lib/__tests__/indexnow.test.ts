import { readFileSync } from 'node:fs';
import path from 'node:path';
import { canSubmit, categoryChangePaths, INDEXNOW_KEY, indexNowRequests, productChangePaths, type ProductPage } from '../indexnow';

const SITE = 'https://www.example.com';

const pen: ProductPage = { id: 3, slug: 'blue-pen', category: 'Stationery', visible: true };

test('the key is the name and the only content of its file in public/', () => {
  expect(INDEXNOW_KEY).toMatch(/^[a-f0-9]{32}$/);
  expect(readFileSync(path.join(__dirname, '..', '..', 'public', `${INDEXNOW_KEY}.txt`), 'utf8')).toBe(INDEXNOW_KEY);
});

describe('canSubmit', () => {
  test('the public https site only', () => {
    expect(canSubmit(SITE)).toBe(true);
    for (const site of ['http://localhost:3000', 'https://localhost:3000', 'http://127.0.0.1:3100', 'https://127.0.0.1', 'http://www.example.com', 'https://shop.local', 'not a url', ''])
      expect(canSubmit(site)).toBe(false);
  });
});

describe('productChangePaths', () => {
  test('an added product: its page, its category and the home page', () => {
    expect(productChangePaths({ before: null, after: pen })).toEqual(['/', '/products/blue-pen', '/categories/stationery']);
  });

  test('a deleted product: the pages it had', () => {
    expect(productChangePaths({ before: pen, after: null })).toEqual(['/', '/products/blue-pen', '/categories/stationery']);
  });

  test('a new slug or category: the old pages and the new ones, each once', () => {
    const moved = { ...pen, slug: 'gel-pen', category: 'School Supplies' };
    expect(productChangePaths({ before: pen, after: moved })).toEqual([
      '/',
      '/products/blue-pen',
      '/categories/stationery',
      '/products/gel-pen',
      '/categories/school-supplies',
    ]);
    expect(productChangePaths({ before: pen, after: { ...pen } })).toEqual(['/', '/products/blue-pen', '/categories/stationery']);
  });

  test('a product without a slug: its page by id', () => {
    expect(productChangePaths({ before: null, after: { ...pen, slug: null } })).toContain('/products/3');
  });

  test('a draft on both sides was never in the shop: nothing', () => {
    const draft = { ...pen, visible: false };
    expect(productChangePaths({ before: null, after: draft })).toEqual([]);
    expect(productChangePaths({ before: draft, after: draft })).toEqual([]);
    expect(productChangePaths({ before: draft, after: null })).toEqual([]);
  });

  test('published or taken back to draft: its pages', () => {
    const draft = { ...pen, visible: false };
    expect(productChangePaths({ before: draft, after: pen })).toEqual(['/', '/products/blue-pen', '/categories/stationery']);
    expect(productChangePaths({ before: pen, after: draft })).toEqual(['/', '/products/blue-pen', '/categories/stationery']);
  });
});

describe('categoryChangePaths', () => {
  test('its page under each name, and the home page', () => {
    expect(categoryChangePaths({ before: null, after: 'Art & Craft' })).toEqual(['/', '/categories/art-craft']);
    expect(categoryChangePaths({ before: 'Stationery', after: 'Office Stationery' })).toEqual(['/', '/categories/stationery', '/categories/office-stationery']);
    expect(categoryChangePaths({ before: 'Stationery', after: null })).toEqual(['/', '/categories/stationery']);
  });
});

describe('indexNowRequests', () => {
  test('absolute URLs on the site, each once, with the host and the key', () => {
    expect(indexNowRequests(SITE, ['/', '/products/blue-pen', '/', '/categories/stationery'])).toEqual([
      {
        host: 'www.example.com',
        key: INDEXNOW_KEY,
        keyLocation: `${SITE}/${INDEXNOW_KEY}.txt`,
        urlList: [`${SITE}/`, `${SITE}/products/blue-pen`, `${SITE}/categories/stationery`],
      },
    ]);
  });

  test('at most the limit of URLs a request', () => {
    const paths = Array.from({ length: 5 }, (_, index) => `/products/${index + 1}`);
    expect(indexNowRequests(SITE, paths, 2).map((request) => request.urlList.length)).toEqual([2, 2, 1]);
    expect(indexNowRequests(SITE, Array.from({ length: 10_000 }, (_, index) => `/products/${index}`))).toHaveLength(1);
  });

  test('no paths: no request', () => {
    expect(indexNowRequests(SITE, [])).toEqual([]);
  });
});

import { absoluteUrl, isIndexable, siteUrl } from '../site';

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

test('the configured site URL, without a trailing slash', () => {
  process.env.NEXT_PUBLIC_SITE_URL = 'https://www.example.com/';
  expect(siteUrl()).toBe('https://www.example.com');
  expect(absoluteUrl('/products/pen')).toBe('https://www.example.com/products/pen');
  expect(absoluteUrl('contact')).toBe('https://www.example.com/contact');
  expect(absoluteUrl('https://res.cloudinary.com/x.jpg')).toBe('https://res.cloudinary.com/x.jpg');
});

test("on Vercel without it, the production domain over https; locally, localhost", () => {
  delete process.env.NEXT_PUBLIC_SITE_URL;
  process.env.VERCEL_PROJECT_PRODUCTION_URL = 'bdh-store.vercel.app';
  expect(siteUrl()).toBe('https://bdh-store.vercel.app');
  delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
  expect(siteUrl()).toBe('http://localhost:3000');
});

test('only production deployments (and servers outside Vercel) may be indexed', () => {
  delete process.env.VERCEL_ENV;
  expect(isIndexable()).toBe(true);
  process.env.VERCEL_ENV = 'production';
  expect(isIndexable()).toBe(true);
  process.env.VERCEL_ENV = 'preview';
  expect(isIndexable()).toBe(false);
});

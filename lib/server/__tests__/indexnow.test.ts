import { INDEXNOW_ENDPOINT, INDEXNOW_KEY } from '@/lib/indexnow';
import { indexNowEnabled, productPage, sendToIndexNow } from '../indexnow';

const SITE = 'https://www.example.com';

function fakeFetch(answers: Array<number | Error>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const answer = answers[calls.length - 1] ?? 200;
    if (answer instanceof Error) throw answer;
    return new Response(answer >= 400 ? 'Key not valid' : '', { status: answer });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

describe('sendToIndexNow', () => {
  test('posts the URLs as JSON, with the host and the key', async () => {
    const { calls, fetchImpl } = fakeFetch([202]);
    const log = jest.fn();
    const info = jest.fn();
    await sendToIndexNow(['/', '/products/blue-pen'], { site: SITE, fetchImpl, log, info });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(INDEXNOW_ENDPOINT);
    expect(calls[0].init.method).toBe('POST');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      host: 'www.example.com',
      key: INDEXNOW_KEY,
      keyLocation: `${SITE}/${INDEXNOW_KEY}.txt`,
      urlList: [`${SITE}/`, `${SITE}/products/blue-pen`],
    });
    expect(log).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledWith('[indexnow] submitted 2 URLs (202)');
  });

  test('more than 10,000 URLs: one request per 10,000', async () => {
    const { calls, fetchImpl } = fakeFetch([200, 200]);
    await sendToIndexNow(Array.from({ length: 10_001 }, (_, index) => `/products/${index}`), { site: SITE, fetchImpl, log: jest.fn(), info: jest.fn() });
    expect(calls.map((call) => JSON.parse(String(call.init.body)).urlList.length)).toEqual([10_000, 1]);
  });

  test('a refusal or a network error is logged, never thrown, and the next request still goes', async () => {
    const { calls, fetchImpl } = fakeFetch([403, new Error('timeout')]);
    const log = jest.fn();
    const paths = Array.from({ length: 10_001 }, (_, index) => `/products/${index}`);
    await expect(sendToIndexNow(paths, { site: SITE, fetchImpl, log, info: jest.fn() })).resolves.toBeUndefined();
    expect(calls).toHaveLength(2);
    expect(log).toHaveBeenCalledWith('[indexnow] 403 for 10000 URLs', 'Key not valid');
    expect(log).toHaveBeenCalledWith('[indexnow] could not submit 1 URLs', expect.any(Error));
  });

  test('nothing to send: no request', async () => {
    const { calls, fetchImpl } = fakeFetch([]);
    await sendToIndexNow([], { site: SITE, fetchImpl });
    expect(calls).toHaveLength(0);
  });
});

describe('indexNowEnabled', () => {
  const saved = { site: process.env.NEXT_PUBLIC_SITE_URL, vercel: process.env.VERCEL_ENV };
  afterEach(() => {
    for (const [key, value] of [['NEXT_PUBLIC_SITE_URL', saved.site], ['VERCEL_ENV', saved.vercel]] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  test('the production site only: not a preview deployment, a local server or the test stack', () => {
    process.env.NEXT_PUBLIC_SITE_URL = SITE;
    process.env.VERCEL_ENV = 'production';
    expect(indexNowEnabled()).toBe(true);
    process.env.VERCEL_ENV = 'preview';
    expect(indexNowEnabled()).toBe(false);
    delete process.env.VERCEL_ENV;
    process.env.NEXT_PUBLIC_SITE_URL = 'http://localhost:3000';
    expect(indexNowEnabled()).toBe(false);
  });
});

test('productPage: a draft is not in the shop', () => {
  const row = { id: 3, slug: 'blue-pen', category_name: 'Stationery', status: 'published' };
  expect(productPage(row)).toEqual({ id: 3, slug: 'blue-pen', category: 'Stationery', visible: true });
  expect(productPage({ ...row, status: 'draft' }).visible).toBe(false);
});

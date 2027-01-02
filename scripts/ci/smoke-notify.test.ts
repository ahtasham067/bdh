import assert from 'node:assert/strict';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, describe, test } from 'node:test';
import { emailContent, issueBody, outcome, readRunInfo } from './notify.ts';
import { pickPages, sitemapUrls, smokeTest, summary } from './smoke.ts';

describe('smoke test', () => {
  const xml = `<?xml version="1.0"?><urlset>
    <url><loc>https://www.example.com/</loc></url>
    <url><loc>https://www.example.com/products</loc></url>
    <url><loc>https://www.example.com/categories/pens</loc></url>
    <url><loc> https://www.example.com/products/blue-ball-pen?a=1&amp;b=2 </loc></url>
    <url><loc>https://www.example.com/brands/dollar</loc></url>
  </urlset>`;

  test('reads the sitemap and picks one product, category and brand page', () => {
    const urls = sitemapUrls(xml);
    assert.equal(urls.length, 5);
    assert.equal(urls[3], 'https://www.example.com/products/blue-ball-pen?a=1&b=2');
    assert.deepEqual(pickPages(urls), { product: '/products/blue-ball-pen', category: '/categories/pens', brand: '/brands/dollar' });
  });

  test('a new shop without products, categories or brands has none to check', () => {
    assert.deepEqual(pickPages(sitemapUrls('<urlset><url><loc>https://x.pk/</loc></url><url><loc>https://x.pk/products</loc></url></urlset>')), {
      product: undefined,
      category: undefined,
      brand: undefined,
    });
  });

  test('the summary lists each check, and the rollback steps only on failure', () => {
    const passed = summary('https://x.pk', [{ name: 'Home page', status: 'ok', detail: 'HTTP 200' }], 'https://github.com/o/r');
    assert.match(passed, /passed/);
    assert.doesNotMatch(passed, /Roll back/);
    const failed = summary('https://x.pk', [{ name: 'API health', status: 'failed', detail: 'HTTP 500' }], 'https://github.com/o/r');
    assert.match(failed, /FAILED/);
    assert.match(failed, /Instant Rollback/);
  });
});

describe('smoke test of a site', () => {
  const servers: Server[] = [];
  after(() => servers.forEach((server) => server.close()));
  const listen = async (answer: (self: string) => RequestListener): Promise<string> => {
    const server = createServer((request, response) => answer(self)(request, response));
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const self = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return self;
  };

  /** A shop whose robots.txt and sitemap name `siteUrl()` (its NEXT_PUBLIC_SITE_URL), by default its own address. */
  const shop = (siteUrl?: () => string) =>
    listen((self) => (request, response) => {
      const site = siteUrl?.() ?? self;
      const pages: Record<string, string> = {
        '/': 'Bharawan Di Hatti',
        '/api/health': '{"status":"ok"}',
        '/admin/login': 'Log in',
        '/robots.txt': `User-Agent: *\nSitemap: ${site}/sitemap.xml`,
        '/sitemap.xml': `<urlset><url><loc>${site}/</loc></url><url><loc>${site}/products/pen</loc></url></urlset>`,
        '/products/pen': 'Pen',
      };
      const body = pages[request.url ?? ''];
      response.writeHead(body === undefined ? 404 : 200, {
        connection: 'close',
        'content-security-policy': "default-src 'self'",
        'strict-transport-security': 'max-age=1',
        'x-frame-options': 'DENY',
      });
      response.end(body);
    });
  const failures = async (site: string) =>
    (await smokeTest(site, { attempts: 1 })).filter((result) => result.status === 'failed').map((result) => `${result.name}: ${result.detail}`);

  test('passes when the address answers itself and the app names it', async () => {
    assert.deepEqual(await failures(await shop()), []);
  });

  test('fails when the app was built with another address (NEXT_PUBLIC_SITE_URL)', async () => {
    const site = await shop(() => 'https://old.example.com');
    assert.deepEqual(await failures(site), [
      `robots.txt: HTTP 200, no "Sitemap: ${site}/sitemap.xml" (check NEXT_PUBLIC_SITE_URL)`,
      `Sitemap: HTTP 200, 2 addresses, without ${site}/`,
    ]);
  });

  test('fails when the address only redirects to the real one, such as the bare domain to www', async () => {
    let bare = '';
    const www = await shop(() => bare);
    bare = await listen(() => (request, response) => {
      response.writeHead(308, { connection: 'close', location: `${www}${request.url}` });
      response.end();
    });
    assert.deepEqual(await failures(bare), [`Site address: redirects to ${www}: use that in SITE_URL and NEXT_PUBLIC_SITE_URL`]);
  });
});

describe('notifications', () => {
  const env = {
    NEEDS: JSON.stringify({ checks: { result: 'success' }, migrate: { result: 'success' }, deploy: { result: 'failure' }, smoke: { result: 'skipped' } }),
    WORKFLOW: 'Deploy',
    SITE_URL: 'https://www.example.com',
    GITHUB_SERVER_URL: 'https://github.com',
    GITHUB_REPOSITORY: 'owner/bdh',
    GITHUB_RUN_ID: '42',
    GITHUB_SHA: '0123456789abcdef',
    GITHUB_ACTOR: 'owner',
    RESEND_API_KEY: 're_secret_value',
  };

  test('a failed or cancelled job fails the run; skipped ones alone do not', () => {
    assert.deepEqual(outcome({ a: { result: 'success' }, b: { result: 'skipped' } }), { ok: true, failedJobs: [] });
    assert.deepEqual(outcome({ a: { result: 'cancelled' }, b: { result: 'failure' } }), { ok: false, failedJobs: ['a', 'b'] });
  });

  test('the failure email names the failed job, the run and the rollback steps, and never a secret', () => {
    const { subject, text } = emailContent(readRunInfo(env));
    assert.equal(subject, 'BDH production deploy FAILED at deploy (0123456)');
    assert.match(text, /https:\/\/github\.com\/owner\/bdh\/actions\/runs\/42/);
    assert.match(text, /Instant Rollback/);
    assert.doesNotMatch(text, /re_secret_value/);
  });

  test('the success email is short', () => {
    const ok = readRunInfo({ ...env, NEEDS: JSON.stringify({ deploy: { result: 'success' } }), DEPLOY_URL: 'https://bdh-abc.vercel.app' });
    const { subject, text } = emailContent(ok);
    assert.equal(subject, 'BDH production deploy succeeded (0123456)');
    assert.match(text, /Deployment: https:\/\/bdh-abc\.vercel\.app/);
    assert.doesNotMatch(text, /What to do/);
  });

  test('the issue body says where it failed and how to roll back', () => {
    const body = issueBody(readRunInfo(env));
    assert.match(body, /failed\*\* at: deploy/);
    assert.match(body, /closes itself/);
    assert.doesNotMatch(body, /re_secret_value/);
  });
});

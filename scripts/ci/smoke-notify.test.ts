import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emailContent, issueBody, outcome, readRunInfo } from './notify.ts';
import { pickPages, sitemapUrls, summary } from './smoke.ts';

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

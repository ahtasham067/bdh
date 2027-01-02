// Post-deploy smoke test (deploy.yml and rollback.yml; docs/CICD.md, section 1):
//   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/ci/smoke.ts https://<the shop's domain>
//
// Read-only GET requests against the live site: the home page (on the address itself, not one it redirects
// to), the API health check, the admin login page, robots.txt and the sitemap, the first product, category
// and brand page the sitemap lists (a new shop with none yet is reported as skipped, not as a failure),
// and the security headers.
// Exits 1 on any failure, and writes the results (and, on failure, the rollback steps) to the job
// summary when it runs on GitHub.
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { rollbackSteps } from './rollback-steps.ts';

export interface Result {
  name: string;
  status: 'ok' | 'failed' | 'skipped';
  detail: string;
}

/** The <loc> addresses of a sitemap. */
export function sitemapUrls(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map((match) => match[1].replace(/&amp;/g, '&'));
}

/** The first product, category and brand page of a sitemap, as paths. */
export function pickPages(urls: string[]): { product?: string; category?: string; brand?: string } {
  const paths = urls.map((url) => {
    try {
      return new URL(url).pathname;
    } catch {
      return url;
    }
  });
  const first = (prefix: string) => paths.find((path) => path.startsWith(prefix) && path.length > prefix.length);
  return { product: first('/products/'), category: first('/categories/'), brand: first('/brands/') };
}

async function get(base: string, path: string): Promise<{ status: number; origin: string; headers: Headers; body: string }> {
  const response = await fetch(new URL(path, base), { redirect: 'follow', headers: { 'user-agent': 'bdh-smoke-test' }, signal: AbortSignal.timeout(20_000) });
  return { status: response.status, origin: new URL(response.url).origin, headers: response.headers, body: await response.text() };
}

/** The first request waits for the new deployment to answer: up to `attempts` tries. */
async function firstAnswer(base: string, attempts: number, pauseMs: number) {
  let last: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const page = await get(base, '/');
      if (page.status === 200) return page;
      last = new Error(`HTTP ${page.status}`);
    } catch (error) {
      last = error;
    }
    if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, pauseMs));
  }
  throw last;
}

export async function smokeTest(site: string, options: { attempts?: number; pauseMs?: number } = {}): Promise<Result[]> {
  const base = site.replace(/\/+$/, '');
  const results: Result[] = [];
  const record = (name: string, ok: boolean, detail: string) => results.push({ name, status: ok ? 'ok' : 'failed', detail });
  const check = async (name: string, run: () => Promise<[boolean, string]>) => {
    try {
      const [ok, detail] = await run();
      record(name, ok, detail);
    } catch (error) {
      record(name, false, error instanceof Error ? error.message : String(error));
    }
  };

  let home: Awaited<ReturnType<typeof get>> | null = null;
  try {
    home = await firstAnswer(base, options.attempts ?? 6, options.pauseMs ?? 10_000);
    record('Home page', home.body.includes('Bharawan Di Hatti'), home.body.includes('Bharawan Di Hatti') ? 'HTTP 200' : 'HTTP 200, but without the shop name');
  } catch (error) {
    record('Home page', false, error instanceof Error ? error.message : String(error));
  }
  if (home) {
    // Canonical links, reset emails and PayFast's return addresses are built from the same address, and Apple
    // and Google read the app's link files from it without following a redirect. So of the bare domain and
    // www, it must be the one that answers.
    const direct = home.origin === new URL(base).origin;
    record('Site address', direct, direct ? 'answers without a redirect' : `redirects to ${home.origin}: use that in SITE_URL and NEXT_PUBLIC_SITE_URL`);
    const headers = home.headers;
    record(
      'Security headers',
      Boolean(headers.get('content-security-policy') && headers.get('strict-transport-security')) && headers.get('x-frame-options') === 'DENY',
      'CSP, HSTS, X-Frame-Options: DENY',
    );
  }
  await check('API health', async () => {
    const page = await get(base, '/api/health');
    return [page.status === 200 && page.body.includes('"ok"'), `HTTP ${page.status}`];
  });
  await check('Admin login page', async () => {
    const page = await get(base, '/admin/login');
    return [page.status === 200, `HTTP ${page.status}`];
  });
  await check('robots.txt', async () => {
    const page = await get(base, '/robots.txt');
    // The sitemap line carries NEXT_PUBLIC_SITE_URL: a different address means the site URL is misconfigured.
    const line = `Sitemap: ${base}/sitemap.xml`;
    return [
      page.status === 200 && page.body.includes(line),
      page.body.includes(line) ? `HTTP ${page.status}` : `HTTP ${page.status}, no "${line}" (check NEXT_PUBLIC_SITE_URL)`,
    ];
  });

  let pages: ReturnType<typeof pickPages> = {};
  await check('Sitemap', async () => {
    const page = await get(base, '/sitemap.xml');
    const urls = sitemapUrls(page.body);
    pages = pickPages(urls);
    const listsHome = urls.includes(`${base}/`);
    return [page.status === 200 && listsHome, `HTTP ${page.status}, ${urls.length} addresses${listsHome ? '' : `, without ${base}/`}`];
  });
  for (const [name, path] of [
    ['Product page', pages.product],
    ['Category page', pages.category],
    ['Brand page', pages.brand],
  ] as const) {
    if (!path) {
      results.push({ name, status: 'skipped', detail: 'none listed in the sitemap yet' });
      continue;
    }
    await check(name, async () => {
      const page = await get(base, path);
      return [page.status === 200, `${path}: HTTP ${page.status}`];
    });
  }
  return results;
}

export function summary(site: string, results: Result[], repoUrl: string): string {
  const icon = { ok: '✅', failed: '❌', skipped: '⏭️' } as const;
  const failed = results.some((result) => result.status === 'failed');
  const lines = [`### Smoke test of ${site}: ${failed ? 'FAILED' : 'passed'}`, '', '| Check | Result |', '| --- | --- |'];
  for (const result of results) lines.push(`| ${icon[result.status]} ${result.name} | ${result.detail.replace(/\|/g, '/')} |`);
  if (failed) lines.push('', '#### Roll back', '', rollbackSteps(repoUrl));
  return lines.join('\n') + '\n';
}

async function main(): Promise<void> {
  const site = process.argv[2] ?? process.env.SITE_URL;
  if (!site || !/^https?:\/\//.test(site)) {
    console.log('::error::Usage: smoke.ts <site URL>, e.g. https://www.example.com (the GitHub variable SITE_URL).');
    process.exit(1);
  }
  const results = await smokeTest(site);
  for (const result of results) console.log(`${result.status === 'ok' ? '✓' : result.status === 'skipped' ? '-' : '✗'} ${result.name}: ${result.detail}`);
  const repoUrl = `${process.env.GITHUB_SERVER_URL ?? 'https://github.com'}/${process.env.GITHUB_REPOSITORY ?? '<owner>/<repo>'}`;
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary(site, results, repoUrl));
  if (results.some((result) => result.status === 'failed')) {
    console.log(`::error::Smoke test of ${site} failed. Roll back:\n${rollbackSteps(repoUrl)}`.replace(/\n/g, '%0A'));
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();

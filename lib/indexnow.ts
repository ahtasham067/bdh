import { categoryPath } from '@/lib/categories';
import { productPath } from '@/lib/seo';

// IndexNow (https://www.indexnow.org): tells Bing, Yandex, Seznam, Naver and the other IndexNow
// engines that pages were added, changed or removed, so they crawl them again soon. Google doesn't
// use it. The admin's saves send the pages they change (lib/server/indexnow.ts); these are the rules
// for which pages, and the requests that carry them.

/**
 * The site's key: public/<key>.txt holds it and nothing else (a Jest test keeps the two in step).
 * Not a secret: IndexNow keys are public by design (every engine fetches /<key>.txt), so gitleaks
 * is told to allow the line.
 */
export const INDEXNOW_KEY = '73dc83a2152340db77dfc2d1053f0af9'; // gitleaks:allow

export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';

/** The most URLs one IndexNow request may carry. */
export const INDEXNOW_MAX_URLS = 10_000;

/**
 * Whether pages of the site at `site` can be submitted: a public https address. Local servers and
 * the test stack (http://localhost:3000) never are.
 */
export function canSubmit(site: string): boolean {
  let url: URL;
  try {
    url = new URL(site);
  } catch {
    return false;
  }
  const host = url.hostname;
  return url.protocol === 'https:' && host.includes('.') && host !== '127.0.0.1' && !host.endsWith('.local') && !host.endsWith('.localhost');
}

/** A product as the shop shows it: its page and its category's page, while it is on sale. */
export interface ProductPage {
  id: number;
  slug: string | null;
  /** Its category's name (null when unknown). */
  category: string | null;
  /** Published and not deleted: its page is in the shop. */
  visible: boolean;
}

/** A product before and after a save; null for a side that doesn't exist (added, deleted). */
export interface ProductChange {
  before: ProductPage | null;
  after: ProductPage | null;
}

/** A category's name before and after a save; null for a side that doesn't exist. */
export interface CategoryChange {
  before: string | null;
  after: string | null;
}

/**
 * The pages a product's save changes: its page and its category's page, before and after (a renamed
 * slug or a new category changes both), and the home page. None while the product is a draft on
 * both sides: the shop never showed it.
 */
export function productChangePaths(change: ProductChange): string[] {
  const sides = [change.before, change.after].filter((side): side is ProductPage => side !== null);
  if (!sides.some((side) => side.visible)) return [];
  const paths = new Set<string>(['/']);
  for (const side of sides) {
    paths.add(productPath(side));
    if (side.category) paths.add(categoryPath(side.category));
  }
  return [...paths];
}

/** The pages a category's save changes: its page under its old and new name, and the home page. */
export function categoryChangePaths(change: CategoryChange): string[] {
  const paths = new Set<string>(['/']);
  for (const name of [change.before, change.after]) if (name) paths.add(categoryPath(name));
  return [...paths];
}

export interface IndexNowRequest {
  host: string;
  key: string;
  keyLocation: string;
  urlList: string[];
}

/** The IndexNow requests for `paths` on the site at `site`: absolute URLs, each once, 10,000 a request. */
export function indexNowRequests(site: string, paths: Iterable<string>, max = INDEXNOW_MAX_URLS): IndexNowRequest[] {
  const base = new URL(site);
  const urls = [...new Set([...paths].map((path) => new URL(path, base).href))];
  const requests: IndexNowRequest[] = [];
  for (let start = 0; start < urls.length; start += max) {
    requests.push({
      host: base.host,
      key: INDEXNOW_KEY,
      keyLocation: new URL(`/${INDEXNOW_KEY}.txt`, base).href,
      urlList: urls.slice(start, start + max),
    });
  }
  return requests;
}

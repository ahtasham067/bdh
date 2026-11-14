import 'server-only';
import { after } from 'next/server';
import {
  canSubmit,
  categoryChangePaths,
  INDEXNOW_ENDPOINT,
  indexNowRequests,
  productChangePaths,
  type CategoryChange,
  type ProductChange,
  type ProductPage,
} from '@/lib/indexnow';
import { isIndexable, siteUrl } from '@/lib/site';
import { supabaseAdmin } from '@/lib/server/supabase';

// The admin's product and category saves (form, delete, restore, Excel import) send the pages they
// change to IndexNow after the response (`after()`): the save never waits for it, and a failure is
// only logged. Only the production site sends (lib/indexnow.ts `canSubmit`): never a preview
// deployment, a local server or the test stack.

/** How long IndexNow gets to answer one request. */
const TIMEOUT_MS = 10_000;

type Fetch = typeof fetch;
type Log = (...details: unknown[]) => void;

/** Whether this deployment sends pages to IndexNow. */
export function indexNowEnabled(): boolean {
  return isIndexable() && canSubmit(siteUrl());
}

/**
 * Posts `paths` (on this site) to IndexNow, 10,000 URLs a request. 200 and 202 (key being checked)
 * are success; anything else is logged, never thrown.
 */
export async function sendToIndexNow(
  paths: Iterable<string>,
  { site = siteUrl(), fetchImpl = fetch, log = console.error, info = console.info }: { site?: string; fetchImpl?: Fetch; log?: Log; info?: Log } = {},
): Promise<void> {
  for (const body of indexNowRequests(site, paths)) {
    try {
      const response = await fetchImpl(INDEXNOW_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.ok) {
        info(`[indexnow] submitted ${body.urlList.length} URL${body.urlList.length === 1 ? '' : 's'} (${response.status})`);
      } else {
        const detail = (await response.text().catch(() => '')).slice(0, 300);
        log(`[indexnow] ${response.status} for ${body.urlList.length} URLs`, detail);
      }
    } catch (error) {
      log(`[indexnow] could not submit ${body.urlList.length} URLs`, error);
    }
  }
}

/** Runs `paths()` and sends what it lists, after the response; outside a request (scripts, tests), at once. */
function submitLater(paths: () => Promise<string[]> | string[]): void {
  if (!indexNowEnabled()) return;
  const run = async () => {
    try {
      const list = await paths();
      if (list.length > 0) await sendToIndexNow(list);
    } catch (error) {
      console.error('[indexnow] could not list the changed pages', error);
    }
  };
  try {
    after(run);
  } catch {
    void run();
  }
}

/** Sends the pages of saved products: theirs, their categories' and the home page. */
export function submitProductChanges(changes: ProductChange[] | (() => Promise<ProductChange[]>)): void {
  submitLater(async () => (typeof changes === 'function' ? await changes() : changes).flatMap(productChangePaths));
}

/** Sends the pages of saved categories and the home page. */
export function submitCategoryChanges(changes: CategoryChange[]): void {
  submitLater(() => changes.flatMap(categoryChangePaths));
}

/** A product row of products_api (live products), as the shop shows it. */
export function productPage(row: { id: number; slug: string | null; category_name: string | null; status: string | null }): ProductPage {
  return { id: row.id, slug: row.slug, category: row.category_name, visible: row.status !== 'draft' };
}

/** Products as they are now, by id (restored ones), read after the response. */
export async function productPagesNow(ids: number[]): Promise<ProductPage[]> {
  if (ids.length === 0) return [];
  const products = await supabaseAdmin().from('products').select('id, slug, status, category_id, deleted_at').in('id', ids);
  if (products.error) throw new Error(`${products.error.code} ${products.error.message}`);
  const rows = products.data as { id: number; slug: string | null; status: string | null; category_id: number; deleted_at: string | null }[];
  const categories = await supabaseAdmin().from('categories').select('id, name').in('id', [...new Set(rows.map((row) => row.category_id))]);
  if (categories.error) throw new Error(`${categories.error.code} ${categories.error.message}`);
  const names = new Map((categories.data as { id: number; name: string }[]).map((category) => [category.id, category.name]));
  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    category: names.get(row.category_id) ?? null,
    visible: row.deleted_at === null && row.status !== 'draft',
  }));
}

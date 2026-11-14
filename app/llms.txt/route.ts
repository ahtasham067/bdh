import { llmsTxt } from '@/lib/llms-txt';
import { liveCategories, storeSettings } from '@/lib/server/storefront';

// /llms.txt: the shop summarised for AI assistants (lib/llms-txt.ts). Built per request, like the
// sitemap, so the categories and delivery rule are the live ones.
export const dynamic = 'force-dynamic';

export async function GET() {
  const [categories, settings] = await Promise.all([liveCategories(), storeSettings()]);
  return new Response(llmsTxt({ categories, settings }), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}

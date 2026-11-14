import { jsonLd } from '@/lib/seo-schema';

/** Structured data for search engines (lib/seo-schema.ts builds it; "<" is escaped). */
export function JsonLd({ schema }: { schema: Record<string, unknown> | Record<string, unknown>[] }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(schema) }} />;
}

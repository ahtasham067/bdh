import type { Metadata } from 'next';
import { JsonLd } from '@/components/seo/json-ld';
import { CATEGORIES_PATH } from '@/lib/categories';
import { generateMetadata as seoMetadata, pageSEO } from '@/lib/seo';
import { breadcrumbSchema } from '@/lib/seo-schema';
import { liveCategories } from '@/lib/server/storefront';
import CategoriesClient from './client';

// Rendered per request: the admin adds, renames and deletes categories at any time.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = seoMetadata(pageSEO.categories());

export default async function CategoriesPage() {
  const categories = await liveCategories();
  return (
    <>
      <JsonLd
        schema={breadcrumbSchema([
          { name: 'Home', path: '/' },
          { name: 'Categories', path: CATEGORIES_PATH },
        ])}
      />
      <CategoriesClient categories={categories} />
    </>
  );
}

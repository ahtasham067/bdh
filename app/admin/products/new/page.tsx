'use client';

import { ProductForm } from '@/components/admin/product-form';
import { AdminMessage, AdminShell, AdminTitle } from '@/components/ink/admin';
import { inkLink } from '@/components/ink/button';
import { Notice } from '@/components/ink/notice';
import { useCategories } from '@/hooks/use-categories';
import { emptyProductForm } from '@/lib/client/product-form';

export default function NewProductPage() {
  const { categories, status, error, retry } = useCategories();

  return (
    <AdminShell narrow requires="product.create">
      <AdminTitle back={{ href: '/admin/products', label: 'Back to products' }} title="Add product" />
      {status === 'loading' ? (
        <AdminMessage>Loading...</AdminMessage>
      ) : (
        <ProductForm
          initial={emptyProductForm(categories[0] ? String(categories[0].id) : '')}
          categories={categories}
          productId={null}
          notice={
            status === 'error' && (
              <Notice tone="error">
                {error}{' '}
                <button type="button" onClick={retry} className={inkLink}>
                  Try again
                </button>
              </Notice>
            )
          }
        />
      )}
    </AdminShell>
  );
}

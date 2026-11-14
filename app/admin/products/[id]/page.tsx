'use client';

import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ProductForm } from '@/components/admin/product-form';
import { AdminMessage, AdminShell, AdminTitle } from '@/components/ink/admin';
import { inkLink } from '@/components/ink/button';
import { Notice } from '@/components/ink/notice';
import { authFetch } from '@/lib/client/auth-session';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import { isPlaceholderImage } from '@/lib/images';
import { formFromProduct, type ProductFormJson, type ProductFormState } from '@/lib/client/product-form';

const LOAD_PRODUCT = { action: 'load this product', byStatus: { 404: "This product doesn't exist. It may have been removed." } };
const LOAD_CATEGORIES = { action: 'load the categories' };

interface Loaded {
  form: ProductFormState;
  name: string;
  image: string | null;
  categories: { id: number; name: string }[];
}

export default function EditProductPage() {
  const params = useParams();
  const productId = Number(params.id);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setError('');
    (async () => {
      try {
        // Every size, the inactive ones too.
        const [productRes, categoriesRes] = await Promise.all([
          authFetch('admin', `/api/products/${params.id}?include_sizes=all`),
          fetch('/api/categories'),
        ]);
        if (!productRes.ok) throw new UserFacingError(await responseErrorMessage(productRes, LOAD_PRODUCT));
        if (!categoriesRes.ok) throw new UserFacingError(await responseErrorMessage(categoriesRes, LOAD_CATEGORIES));
        const product: ProductFormJson & { image?: string | null } = await productRes.json();
        const categories: { id: number; name: string }[] = await categoriesRes.json();
        if (!active) return;
        // The category list's ids are what the form sends (as it always has); matched by name.
        const category = categories.find((entry) => entry.name === product.category);
        setLoaded({
          form: formFromProduct(product, category ? String(category.id) : ''),
          name: product.name,
          image: isPlaceholderImage(product.image ?? undefined) ? null : (product.image ?? null),
          categories: Array.isArray(categories) ? categories : [],
        });
      } catch (failure) {
        if (active) setError(thrownErrorMessage(failure, LOAD_PRODUCT));
      }
    })();
    return () => {
      active = false;
    };
  }, [params.id, attempt]);

  return (
    <AdminShell narrow>
      <AdminTitle back={{ href: '/admin/products', label: 'Back to products' }} title="Edit product" lead={loaded?.name} />
      {error ? (
        <Notice tone="error">
          {error}{' '}
          <button type="button" onClick={() => setAttempt((count) => count + 1)} className={inkLink}>
            Try again
          </button>
        </Notice>
      ) : !loaded ? (
        <AdminMessage>Loading product...</AdminMessage>
      ) : (
        <ProductForm initial={loaded.form} categories={loaded.categories} productId={productId} image={loaded.image} />
      )}
    </AdminShell>
  );
}

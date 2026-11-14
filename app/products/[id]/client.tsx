'use client';

import Link from 'next/link';
import { useState, useEffect, useRef } from 'react';
import { Share2 } from 'lucide-react';
import { inkButton } from '@/components/ink/button';
import { CheckIcon, PhoneIcon, WhatsAppIcon } from '@/components/ink/icons';
import { sectionHeading } from '@/components/ink/page-head';
import { ProductDescription } from '@/components/ink/product-description';
import { ProductImage } from '@/components/ink/product-image';
import { PurchasePicker } from '@/components/ink/purchase-picker';
import { StoreShell } from '@/components/ink/store-shell';
import { WishlistButton } from '@/components/ink/wishlist-button';
import { formatCurrency } from '@/lib/currency';
import { trackPixel, viewContentParams } from '@/lib/client/meta-pixel';
import { STORE_CONTACT } from '@/lib/store-contact';
import { RelatedProductsCarousel, type RelatedProduct } from '@/components/related-products-carousel';
import type { ProductPageData } from './page';
import { categoryPath } from '@/lib/categories';
import { BRAND } from '@/lib/brand';
import { brandPath } from '@/lib/brands';
import { DEFAULT_STORE_HOURS, hoursNote, hoursRows, type StoreHours } from '@/lib/store-hours';
import { Breadcrumbs } from '@/components/ink/breadcrumbs';

interface ProductPageClientProps {
  product: ProductPageData;
  /** The related products, loaded by the server page (null when it couldn't: the browser loads them). */
  initialRelated?: RelatedProduct[] | null;
  /** The category names for the header row and the footer, loaded by the server page. */
  categories?: string[];
  /** The opening hours, loaded by the server page with the settings. */
  storeHours?: StoreHours;
}

export function ProductPageClient({ product, initialRelated, categories, storeHours }: ProductPageClientProps) {
  const hours = storeHours ?? DEFAULT_STORE_HOURS;
  const note = hoursNote(hours);
  const [linkCopied, setLinkCopied] = useState(false);
  const [relatedProducts, setRelatedProducts] = useState<RelatedProduct[]>(initialRelated ?? []);
  const [loadingRelated, setLoadingRelated] = useState(!initialRelated);
  const [relatedFromServer] = useState(Boolean(initialRelated));
  // The product Meta's ViewContent was sent for: once per product shown.
  const viewed = useRef<number | null>(null);

  useEffect(() => {
    if (viewed.current === product.id) return;
    viewed.current = product.id;
    trackPixel('ViewContent', viewContentParams(product));
  }, [product]);

  // The related products, when the server page couldn't load them.
  useEffect(() => {
    if (relatedFromServer) return;
    const fetchRelatedProducts = async () => {
      try {
        setLoadingRelated(true);
        const response = await fetch(`/api/products/${product.id}/related`, { headers: { Accept: 'application/json' } });
        const data = response.ok ? await response.json() : null;
        // Related products are extra: without them the section says there are none.
        setRelatedProducts(data?.success && Array.isArray(data.data) ? data.data : []);
      } catch (error) {
        console.error('Could not load related products:', error);
      } finally {
        setLoadingRelated(false);
      }
    };

    fetchRelatedProducts();
  }, [product.id, relatedFromServer]);

  // The system share sheet where there is one; elsewhere the link is copied.
  const handleShare = async () => {
    const url = window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({ title: product.name, text: `Check out ${product.name} at ${BRAND.name}`, url });
      } catch {
        // Closing the share sheet rejects; nothing to do.
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    } catch {
      // No clipboard access (an insecure page, or permission refused): nothing sensible to show.
    }
  };

  return (
    <StoreShell categories={categories}>
      <div className="ink-container flex flex-col gap-8 pb-20 pt-8 lg:pt-10">
        <Breadcrumbs
          items={[
            { name: 'Home', href: '/' },
            product.category ? { name: product.category, href: categoryPath(product.category) } : { name: 'Products', href: '/products' },
            { name: product.name },
          ]}
        />

        <div className="grid grid-cols-1 gap-8 md:grid-cols-2 lg:gap-14">
          {/* The photo on a white well inside a soft pink card, like the product cards. */}
          <div className="self-start rounded-[28px] bg-pastel-pink-soft p-2.5 shadow-(--shadow-card) sm:rounded-[34px] sm:p-3.5">
            <ProductImage
              name={product.name}
              category={product.category}
              image={product.image}
              alt={product.name}
              iconSize={140}
              zoom
              priority
              className="aspect-square rounded-[20px] bg-surface sm:rounded-[24px]"
            />
          </div>

          <div className="flex flex-col gap-7">
            <div className="flex flex-col gap-3">
              {(product.category || product.brand) && (
                <p className="flex flex-wrap items-center gap-x-2 text-[14px] font-extrabold uppercase tracking-[0.06em] text-ink-muted">
                  {product.category}
                  {product.category && product.brand && <span aria-hidden="true">·</span>}
                  {product.brand && (
                    // The vertical padding (cancelled by the negative margin) gives the link a 44px tap target.
                    <Link href={brandPath(product.brand.slug)} className="-my-[13px] py-[13px] text-brand-strong underline underline-offset-2 hover:text-ink">
                      {product.brand.name}
                    </Link>
                  )}
                </p>
              )}
              <h1 className="font-display text-[28px] font-black leading-[1.1] tracking-[-0.02em] text-ink sm:text-[36px]">{product.name}</h1>
              <WishlistButton product={product} look="labelled" />
            </div>

            <PurchasePicker product={product}>
              {({ offer, summary }) => {
                const whatsappMessage = `Hi, I'm interested in: ${product.name}${summary ? ` (${summary})` : ''}${offer ? ` (${formatCurrency(offer.price)})` : ''}`;
                return (
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center gap-3 py-1 text-[14px] text-ink-muted" aria-hidden="true">
                      <span className="h-px grow bg-line" />
                      or
                      <span className="h-px grow bg-line" />
                    </div>
                    <a
                      href={`${STORE_CONTACT.whatsappUrl}?text=${encodeURIComponent(whatsappMessage)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={inkButton({ tone: 'highlight', size: 'lg', className: 'w-full' })}
                    >
                      <WhatsAppIcon size={20} />
                      Order on WhatsApp
                    </a>
                    <div className="grid grid-cols-2 gap-3">
                      <a href={STORE_CONTACT.phoneHref} className={inkButton({ tone: 'outline', size: 'lg', className: 'px-4' })}>
                        <PhoneIcon size={20} />
                        Call to order
                      </a>
                      <button type="button" className={inkButton({ tone: 'outline', size: 'lg', className: 'px-4' })} onClick={handleShare}>
                        {linkCopied ? <CheckIcon size={20} /> : <Share2 size={20} strokeWidth={1.8} aria-hidden="true" />}
                        <span aria-live="polite">{linkCopied ? 'Link copied' : 'Share'}</span>
                      </button>
                    </div>
                  </div>
                );
              }}
            </PurchasePicker>

            {product.description && (
              <div className="flex flex-col gap-2">
                <h2 className="text-[17px] font-extrabold">About this product</h2>
                <ProductDescription text={product.description} />
              </div>
            )}

            {/* A butter card like the home page's store hours. */}
            <div className="flex flex-col gap-3 rounded-[26px] bg-pastel-butter-soft p-5 shadow-(--shadow-card) sm:p-6">
              <h2 className="font-display text-[18px] font-black">Store hours</h2>
              <dl className="grid grid-cols-[1fr_auto] gap-x-3.5 gap-y-2">
                {hoursRows(hours).map((row) => (
                  <div key={row.label} className="contents">
                    <dt className="text-ink-soft">{row.label}</dt>
                    <dd className="text-right font-bold">{row.value}</dd>
                  </div>
                ))}
              </dl>
              {note && <p className="text-[14px] text-ink-muted">{note}</p>}
            </div>
          </div>
        </div>

        <section className="flex flex-col gap-6 pt-6">
          {loadingRelated ? (
            <>
              <h2 className={sectionHeading}>Related products</h2>
              <div className="grid grid-cols-1 gap-6 min-[480px]:grid-cols-2 lg:grid-cols-4" aria-hidden="true">
                {[...Array(4)].map((_, index) => (
                  <div key={index} className="h-[330px] animate-pulse rounded-[28px] bg-surface" />
                ))}
              </div>
            </>
          ) : relatedProducts.length > 0 ? (
            <RelatedProductsCarousel products={relatedProducts} />
          ) : (
            <div className="flex flex-col items-center gap-4 py-10 text-center">
              <p className="text-[17px] text-ink-muted">No related products found.</p>
              <Link
                href={categoryPath(product.category ?? '')}
                className={inkButton({ tone: 'outline', size: 'lg' })}
              >
                View all {product.category} products
              </Link>
            </div>
          )}
        </section>
      </div>
    </StoreShell>
  );
}

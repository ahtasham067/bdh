'use client';

import Link from 'next/link';
import { BrandStrip } from '@/components/home/brand-strip';
import { inkLink } from '@/components/ink/button';
import { ArrowRightIcon, WhatsAppIcon } from '@/components/ink/icons';
import { kindFor } from '@/components/ink/kinds';
import { PastelTile, tileFill, tileGrid } from '@/components/ink/pastel-tile';
import { Notice } from '@/components/ink/notice';
import type { InkProduct } from '@/components/ink/product-card';
import { ProductImage } from '@/components/ink/product-image';
import { Blob, Sparkle, Squiggle } from '@/components/ink/pastel-decor';
import { sectionTitle, sectionTitleLink } from '@/components/ink/section-styles';
import { useStoreSettings } from '@/hooks/use-store-settings';
import type { StoreCategory } from '@/hooks/use-categories';
import type { BrandSummary } from '@/lib/brands';
import { CATEGORIES_PATH, categoryPath } from '@/lib/categories';
import { listingPrice } from '@/lib/client/purchase';
import { formatCurrency } from '@/lib/currency';
import { RETURN_POLICY_PATH } from '@/lib/return-policy';
import { STORE_CONTACT } from '@/lib/store-contact';
import { cn } from '@/lib/utils';

interface HomeHeroProps {
  categories: StoreCategory[];
  categoriesStatus: 'loading' | 'ready' | 'error';
  categoriesError: string;
  onRetryCategories: () => void;
  /** Products whose photos make the banner's collage (the featured ones first). */
  showcase: InkProduct[];
  /** The featured product the deal card offers; none shows the free-delivery card. */
  deal: InkProduct | null;
  /** The brands, for the strip above the categories (null when they couldn't be loaded: no strip). */
  brands?: BrandSummary[] | null;
}

/**
 * The top of the home page (DESIGN.md §7 "Home hero"): from 1024px the brand strip, the categories as
 * two rows of tiles, then the banner with two promo cards beside it (from 1280); on phones and tablets
 * the banner first, then the brand strip and the tiles. The strip is always right above the categories.
 */
export function HomeHero({ categories, categoriesStatus, categoriesError, onRetryCategories, showcase, deal, brands = null }: HomeHeroProps) {
  // Hidden only when the admin has no categories yet.
  const showCategories = categoriesStatus !== 'ready' || categories.length > 0;
  return (
    <div className="ink-container flex flex-col gap-4 pt-4 lg:pt-[30px]">
      <BrandStrip brands={brands} className="max-lg:order-2" />
      {showCategories && <CategoryTiles categories={categories} status={categoriesStatus} error={categoriesError} onRetry={onRetryCategories} />}
      <div className="grid gap-4 max-lg:order-1 xl:grid-cols-[2fr_1fr]">
        <Banner showcase={showcase} />
        <div className="grid grid-rows-2 gap-4 max-xl:hidden">
          <WhatsAppPromo />
          {deal ? <DealPromo product={deal} /> : <DeliveryPromo />}
        </div>
      </div>
    </div>
  );
}

/**
 * How many categories the home page shows: two rows of 6 tiles from 1024px; below, two rows of 3 (one
 * row of 6 from 768). The rest are on /categories ("View all").
 */
const LIST_LIMIT = { narrow: 6, wide: 12 };

/** Hides the `index`th category (0-based) below 1024, where only the first 6 fit. */
function beyondLimit(index: number) {
  return cn(index >= LIST_LIMIT.narrow && 'max-lg:hidden');
}

/**
 * "Shop by category" on the page's blue: a heading with "View all" and "Browse all products" at its
 * right (from 1024; "Browse all products" sits under the tiles below that), then a tile per category
 * (at most 12): a white icon square, an arrow and the name on a pastel fill. However many categories
 * the shop has, the section keeps its two rows; "View all" opens /categories with every one.
 */
function CategoryTiles({
  categories,
  status,
  error,
  onRetry,
}: {
  categories: StoreCategory[];
  status: HomeHeroProps['categoriesStatus'];
  error: string;
  onRetry: () => void;
}) {
  // "View all" only where some are left out: on phones and tablets past 6, from 1024 past 12.
  const moreNarrow = status === 'ready' && categories.length > LIST_LIMIT.narrow;
  const moreWide = status === 'ready' && categories.length > LIST_LIMIT.wide;
  return (
    // A grid, so "Browse all products" sits beside the heading from 1024 and under the tiles below it.
    <section aria-labelledby="home-categories" className="grid grid-cols-[1fr_auto] items-center gap-x-5 max-lg:order-2 lg:grid-cols-[1fr_auto_auto]">
      <h2 id="home-categories" className={cn(sectionTitle, 'col-start-1 row-start-1 min-w-0')}>
        Shop by category
      </h2>
      {(moreNarrow || moreWide) && (
        <Link
          href={CATEGORIES_PATH}
          aria-label={`View all ${categories.length} categories`}
          className={cn(sectionTitleLink, 'col-start-2 row-start-1 text-[14px] lg:text-[15px]', !moreNarrow && 'max-lg:hidden', !moreWide && 'lg:hidden')}
        >
          View all
        </Link>
      )}
      {status === 'error' ? (
        <Notice tone="error" className="col-span-full row-start-2 mt-3.5 lg:mt-[18px]">
          {error}{' '}
          <button type="button" onClick={onRetry} className={inkLink}>
            Try again
          </button>
        </Notice>
      ) : (
        <ul className={cn(tileGrid, 'col-span-full row-start-2 mt-3.5 lg:mt-[18px]')} aria-busy={status === 'loading'}>
          {status === 'loading'
            ? Array.from({ length: LIST_LIMIT.wide }, (_, index) => (
                <li
                  key={index}
                  aria-hidden="true"
                  className={cn('h-[112px] animate-pulse rounded-[20px] lg:h-[150px] lg:rounded-[26px]', tileFill(index), beyondLimit(index))}
                />
              ))
            : categories.slice(0, LIST_LIMIT.wide).map((category, index) => {
                const Icon = kindFor(category.name, index).icon;
                return (
                  <li key={`${category.id}-${category.name}`} className={cn('min-w-0', beyondLimit(index))}>
                    <PastelTile
                      href={categoryPath(category.name)}
                      index={index}
                      name={category.name}
                      media={<Icon size={22} strokeWidth={1.8} className="lg:size-[26px]" />}
                    />
                  </li>
                );
              })}
        </ul>
      )}
      <Link
        href="/products"
        className={cn(sectionTitleLink, 'col-span-full row-start-3 mt-2 justify-center lg:col-span-1 lg:col-start-3 lg:row-start-1 lg:mt-0')}
      >
        Browse all products
        <ArrowRightIcon size={16} />
      </Link>
    </section>
  );
}

/**
 * The banner's blobs and sparkles, behind its text and photos (the banner is `isolate`): around the
 * collage at the right on wide screens, under it at the bottom on phones. Their own clipped layer, so
 * nothing they draw past the edges counts as the banner overflowing.
 */
function BannerDecor() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      <Blob className="absolute -right-20 top-1/2 size-[400px] -translate-y-1/2 text-surface opacity-90 max-md:-bottom-28 max-md:left-1/2 max-md:right-auto max-md:top-auto max-md:size-[320px] max-md:-translate-x-1/2 max-md:translate-y-0" />
      <Blob
        variant={1}
        className="absolute -bottom-20 right-[96px] size-[160px] text-pastel-butter max-md:-left-12 max-md:bottom-[-70px] max-md:right-auto max-md:size-[150px]"
      />
      <span className="absolute -right-6 -top-8 size-[110px] rounded-full bg-pastel-sky max-md:hidden" />
      <Sparkle className="absolute right-[262px] top-10 size-6 text-pastel-pink-line max-md:hidden" />
      <Sparkle className="absolute bottom-10 right-6 size-5 text-pastel-butter-hover max-md:bottom-[150px] max-md:right-5" />
      <Sparkle className="absolute right-[40px] top-9 size-3.5 text-pastel-pink-line max-md:hidden" />
      <Squiggle className="absolute bottom-5 right-[30px] w-[72px] text-pastel-pink-line max-md:hidden" />
    </div>
  );
}

function Banner({ showcase }: { showcase: InkProduct[] }) {
  // The collage's three cards: the photos' positions on wide screens, then on phones.
  const cards = [
    'left-[60px] top-0 h-[120px] w-[160px] rotate-[5deg] max-md:left-[60px] max-md:h-[104px] max-md:w-[140px]',
    'left-0 top-[112px] h-[108px] w-[136px] -rotate-[6deg] max-md:top-[70px] max-md:h-[100px] max-md:w-[130px]',
    'right-0 top-[150px] h-[100px] w-[128px] rotate-[4deg] max-md:top-[76px] max-md:h-[96px] max-md:w-[124px]',
  ];
  return (
    <section
      aria-labelledby="home-title"
      className="relative isolate flex min-h-[410px] flex-col justify-center overflow-hidden rounded-panel bg-pastel-pink p-10 text-ink shadow-(--shadow-card) max-md:min-h-0 max-md:px-5 max-md:pb-[200px] max-md:pt-[26px] xl:rounded-[30px] xl:px-12"
    >
      <BannerDecor />
      <span className="self-start rounded-full bg-pastel-butter px-3.5 py-1.5 text-[13px] font-bold text-pastel-navy">{STORE_CONTACT.shortAddress}</span>
      <h1
        id="home-title"
        className="mt-4 max-w-[390px] font-display text-[28px] font-black leading-[1.08] tracking-[-0.02em] md:text-[36px] xl:max-w-[470px] xl:text-[44px]"
      >
        Your stationery shop {/* Marked in white by day (pink at night), and kept on one line. */}
        <span className="whitespace-nowrap box-decoration-clone bg-[linear-gradient(transparent_62%,var(--color-surface)_62%,var(--color-surface)_90%,transparent_90%)]">
          in Sahiwal
        </span>
      </h1>
      <p className="mt-3.5 max-w-[380px] text-[15px] leading-[1.6] text-ink-soft md:text-[16px] xl:max-w-[440px]">
        Everything on your school and office list, in one place: pens, paper, files, art supplies and everyday essentials from your neighbourhood store. Get it
        delivered to your door, or send us your list on WhatsApp.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <a
          href="#shop"
          className="inline-flex h-[50px] items-center justify-center gap-2.5 rounded-full bg-cta px-6 text-[15px] font-black text-on-cta no-underline shadow-[0_6px_0_var(--color-pastel-butter-hover)] outline-brand-strong transition-colors hover:bg-cta-hover focus-visible:outline-2 focus-visible:outline-offset-2 max-md:basis-full"
        >
          Shop products
          <ArrowRightIcon size={18} />
        </a>
        <a
          href={STORE_CONTACT.whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-[50px] items-center justify-center gap-2 rounded-full border-[2.5px] border-pastel-pink-line bg-surface px-6 text-[15px] font-black text-ink no-underline outline-brand-strong transition-colors hover:bg-pastel-pink-soft focus-visible:outline-2 focus-visible:outline-offset-2 max-md:basis-full"
        >
          <WhatsAppIcon size={19} />
          Send your list on WhatsApp
        </a>
      </div>
      <p className="mt-4 max-w-[390px] text-[14px] leading-[1.45] text-ink-soft xl:max-w-[440px]">
        Not satisfied with your purchase? You can return eligible items according to our{' '}
        <Link
          href={RETURN_POLICY_PATH}
          className="font-bold text-brand-strong underline underline-offset-2 outline-brand-strong hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          return policy
        </Link>
        .
      </p>
      <div
        aria-hidden="true"
        className="absolute right-[22px] top-1/2 h-[270px] w-[236px] -translate-y-1/2 max-md:bottom-3.5 max-md:left-1/2 max-md:right-auto max-md:top-auto max-md:h-[180px] max-md:w-[280px] max-md:-translate-x-1/2 max-md:translate-y-0"
      >
        {cards.map((position, index) => {
          const product = showcase[index];
          return (
            <div key={position} className={cn('absolute overflow-hidden rounded-[22px] bg-surface p-2 shadow-(--shadow-collage)', position)}>
              <ProductImage
                name={product?.name ?? ['Markers', 'Notebook', 'Paper'][index]}
                category={product?.category}
                image={product?.image ?? undefined}
                index={index}
                iconSize={40}
                sizes="160px"
                className="size-full rounded-[16px]"
              />
            </div>
          );
        })}
      </div>
    </section>
  );
}

// The promo cards beside the banner: mint (WhatsApp) and lilac (the deal, or delivery), navy tags.
const promo =
  'relative flex flex-col overflow-hidden rounded-[30px] border-2 border-transparent p-[26px] no-underline shadow-(--shadow-card) transition-colors outline-brand-strong hover:border-brand focus-visible:outline-2';
const promoTag = 'self-start rounded-full bg-brand px-3 py-1 text-[12px] font-black text-on-brand';
const promoTitle = 'mt-3 max-w-[220px] font-display text-[22px] font-black leading-[1.2] text-ink';
const promoText = 'mt-1.5 max-w-[230px] text-[15px] font-semibold leading-[1.45] text-ink-soft';

function WhatsAppPromo() {
  return (
    <a href={STORE_CONTACT.whatsappUrl} target="_blank" rel="noopener noreferrer" className={cn(promo, 'bg-pastel-mint-soft')}>
      <span className={promoTag}>WhatsApp orders</span>
      <p className={promoTitle}>Send your list, we&apos;ll pack it</p>
      <p className={promoText}>We reply with the total and deliver it.</p>
      <span aria-hidden="true" className="absolute bottom-3.5 right-3.5 flex size-[52px] items-center justify-center rounded-full bg-brand text-on-brand">
        <WhatsAppIcon size={30} />
      </span>
    </a>
  );
}

function DealPromo({ product }: { product: InkProduct }) {
  const display = listingPrice(product);
  const onSale = display.originalPrice !== null && display.originalPrice > display.price;
  return (
    <Link href={`/products/${product.slug || product.id}`} className={cn(promo, 'bg-pastel-lilac-soft')}>
      <span className={promoTag}>Featured{onSale && ` · Save ${formatCurrency(display.originalPrice! - display.price)}`}</span>
      <p className={cn(promoTitle, 'line-clamp-2')}>{product.name}</p>
      <span className="mt-2 flex items-baseline gap-1.5">
        {display.from && <span className="text-[13px] text-ink-muted">From</span>}
        <b className="font-display text-[24px] font-black text-brand-strong">{formatCurrency(display.price)}</b>
        {onSale && <s className="text-[13px] text-ink-muted">{formatCurrency(display.originalPrice!)}</s>}
      </span>
      <span className="mt-auto flex items-center gap-1.5 pt-3 font-extrabold text-brand-strong">
        Shop now <ArrowRightIcon size={16} />
      </span>
      <ProductImage
        name={product.name}
        category={product.category}
        image={product.image ?? undefined}
        iconSize={40}
        sizes="140px"
        className="absolute bottom-3 right-3 h-[100px] w-[132px] rounded-[18px] bg-surface"
      />
    </Link>
  );
}

function DeliveryPromo() {
  const settings = useStoreSettings();
  const freeFrom = settings?.freeDeliveryThreshold ?? 0;
  return (
    <Link href="/products" className={cn(promo, 'bg-pastel-lilac-soft')}>
      <span className={promoTag}>{freeFrom > 0 ? 'Free delivery' : 'Home delivery'}</span>
      <p className={promoTitle}>{freeFrom > 0 ? `On orders of ${formatCurrency(freeFrom)} or more` : 'Delivered to your door'}</p>
      <p className={promoText}>{settings?.urgentEnabled ? 'Cash on delivery. Urgent delivery in Sahiwal.' : 'Cash on delivery, within 7 days.'}</p>
      <span className="mt-auto flex items-center gap-1.5 pt-3 font-extrabold text-brand-strong">
        Shop now <ArrowRightIcon size={16} />
      </span>
    </Link>
  );
}

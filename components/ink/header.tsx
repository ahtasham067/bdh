'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { SearchAutocomplete } from '@/components/search-autocomplete';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { inkButton } from '@/components/ink/button';
import { CartIcon, ChevronDownIcon, CloseIcon, HeartIcon, MenuIcon, SearchIcon, UserIcon } from '@/components/ink/icons';
import { StoreLogo } from '@/components/ink/logo';
import { logOut, readSession, SESSION_CHANGED_EVENT } from '@/lib/client/auth-session';
import { cartItemCount, subscribeCart } from '@/lib/client/cart';
import { subscribeWishlist, wishlistCount } from '@/lib/client/wishlist';
import { useBrands } from '@/hooks/use-brands';
import { BRANDS_PATH } from '@/lib/brands';
import { parseSearchScope, scopedSearchHref, searchScopeValue, type SearchScope } from '@/lib/listing-query';
import { ORDER_TUTORIAL_PATH } from '@/lib/order-tutorial';
import { TRACK_PATH } from '@/lib/tracking-stages';
import { cn } from '@/lib/utils';

const MENU = [
  { href: '/products', label: 'Shop all products' },
  { href: BRANDS_PATH, label: 'Shop by brand' },
  { href: ORDER_TUTORIAL_PATH, label: 'How to order' },
  { href: TRACK_PATH, label: 'Track your order' },
  { href: '/contact', label: 'Contact' },
];

const noCartOnServer = () => 0;
const noWishlistOnServer = () => 0;

/** The 21px count on a header icon (the cart's, the wishlist's). */
const countBadge =
  'absolute -top-1 left-[30px] flex h-[21px] min-w-[21px] items-center justify-center rounded-full bg-highlight-bright px-[5px] text-[12px] font-bold text-on-highlight pastel:ring-2 pastel:ring-header';

/** A 44px outlined icon button on the emerald header bar (a white circle on the pastel skin's pink one). */
export const headerIconButton =
  'size-11 w-11 rounded-[8px] border-[1.5px] border-header-line bg-header-chip px-0 text-on-header hover:bg-header-chip-hover hover:text-on-header pastel:rounded-full';

// shadcn's Input is merged with these by tailwind-merge: square edges inside the search box, whose
// frame draws the focus ring.
const searchInputClass =
  'h-12 rounded-none border-0 bg-surface px-3.5 text-[16px] sm:text-[15px] text-ink shadow-none placeholder:text-ink-muted focus-visible:border-0 focus-visible:ring-0';

/**
 * The header's search: an optional scope (a category or a brand, from 1024px), the product search with
 * suggestions, and a search button. With a category picked it searches that category's page, with a
 * brand that brand's page; the suggestions keep to it too. The brands load once someone reaches for
 * the list, so no page pays for them otherwise.
 */
function HeaderSearch({ categories, className }: { categories: string[]; className?: string }) {
  const router = useRouter();
  const [searchTerm, setSearchTerm] = useState('');
  const [scopeValue, setScopeValue] = useState('');
  const [wantBrands, setWantBrands] = useState(false);
  const brands = useBrands(0, { enabled: wantBrands }).filter((brand) => brand.productCount > 0);
  // A scope still on offer (a category or brand that went away while the page was open searches everything).
  const picked = parseSearchScope(scopeValue);
  const scope: SearchScope =
    picked?.kind === 'category' && !categories.includes(picked.name)
      ? null
      : picked?.kind === 'brand' && !brands.some((brand) => brand.slug === picked.slug)
        ? null
        : picked;

  const handleSearch = (value: string) => {
    const term = value.trim();
    if (!term) return;
    router.push(scopedSearchHref(scope, term));
    setSearchTerm('');
  };

  return (
    <div
      className={cn(
        'flex h-12 rounded-[8px] bg-surface focus-within:ring-2 focus-within:ring-highlight pastel:rounded-full pastel:focus-within:ring-ink',
        className,
      )}
    >
      <div className="relative flex shrink-0 items-center rounded-l-[8px] border-r border-line bg-paper text-ink-soft max-lg:hidden pastel:rounded-l-full">
        <select
          aria-label="Search in"
          value={scopeValue}
          onChange={(event) => setScopeValue(event.target.value)}
          onFocus={() => setWantBrands(true)}
          onPointerEnter={() => setWantBrands(true)}
          className="h-full max-w-[190px] cursor-pointer appearance-none rounded-l-[8px] bg-transparent pl-3.5 pr-9 text-[14px] font-semibold text-ink-soft outline-none pastel:rounded-l-full pastel:pl-5"
        >
          <option value="">All products</option>
          {categories.length > 0 && (
            <optgroup label="Categories">
              {categories.map((name) => (
                <option key={name} value={searchScopeValue({ kind: 'category', name })}>
                  {name}
                </option>
              ))}
            </optgroup>
          )}
          {brands.length > 0 && (
            <optgroup label="Brands">
              {brands.map((brand) => (
                <option key={brand.slug} value={searchScopeValue({ kind: 'brand', slug: brand.slug })}>
                  {brand.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        <ChevronDownIcon size={16} className="pointer-events-none absolute right-3" />
      </div>
      <div className="min-w-0 flex-1 max-lg:rounded-l-[8px] max-lg:[&_input]:rounded-l-[8px] pastel:max-lg:rounded-l-full pastel:max-lg:[&_input]:rounded-l-full pastel:max-lg:[&_input]:pl-5">
        <SearchAutocomplete
          searchTerm={searchTerm}
          onSearchChange={setSearchTerm}
          onSearchSubmit={handleSearch}
          scope={scope}
          placeholder="Search pens, paper, files"
          ariaLabel="Search products"
          className={searchInputClass}
        />
      </div>
      <button
        type="button"
        aria-label="Search"
        onClick={() => handleSearch(searchTerm)}
        className="flex w-14 shrink-0 items-center justify-center rounded-r-[8px] bg-on-highlight text-white outline-white transition-colors hover:bg-brand-deep focus-visible:outline-2 focus-visible:-outline-offset-4 pastel:w-16 pastel:rounded-r-full pastel:pr-1"
      >
        <SearchIcon size={22} strokeWidth={2.2} />
      </button>
    </div>
  );
}

/** Emerald & Mint site header (DESIGN.md §7 "Header"): logo, search, account, wishlist, cart. */
export function InkHeader({ categories = [] }: { categories?: string[] }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const cartCount = useSyncExternalStore(subscribeCart, cartItemCount, noCartOnServer);
  const savedCount = useSyncExternalStore(subscribeWishlist, wishlistCount, noWishlistOnServer);

  useEffect(() => {
    const checkAuth = () => setIsLoggedIn(!!readSession('customer'));
    checkAuth();
    window.addEventListener('storage', checkAuth);
    window.addEventListener(SESSION_CHANGED_EVENT, checkAuth);
    return () => {
      window.removeEventListener('storage', checkAuth);
      window.removeEventListener(SESSION_CHANGED_EVENT, checkAuth);
    };
  }, []);

  const handleLogout = () => {
    logOut('customer');
    setIsLoggedIn(false);
    window.location.href = '/';
  };

  const closeMenu = () => setMenuOpen(false);
  const menuLink = 'flex min-h-11 items-center text-ink no-underline transition-colors hover:text-brand-strong';
  const tool = 'flex min-h-11 items-center gap-2 text-[14px] font-semibold text-on-header no-underline';
  const toolLabel = 'flex flex-col leading-tight';
  const toolSmall = 'text-[12px] font-normal text-on-header-muted';

  return (
    // Sticky, except on a phone held sideways, where it would cover a third of the screen. The pastel
    // skin rounds its bottom corners (32px from 1024) and gives it a soft shadow.
    <header className="sticky top-0 z-50 bg-header text-on-header [@media(max-height:499px)]:static pastel:rounded-b-[24px] pastel:shadow-(--shadow-card) pastel:lg:rounded-b-[32px]">
      {/* Logo, cart and menu share one row from 320px: 12px apart on phones, the N mark only from 360px. */}
      <div className="ink-container flex flex-wrap items-center gap-x-3 gap-y-3 py-3 sm:gap-x-7 lg:min-h-[78px] lg:flex-nowrap lg:py-0 pastel:lg:min-h-[84px]">
        <StoreLogo tone="brand" className="min-h-11" markClassName="max-[359px]:hidden" />

        <HeaderSearch categories={categories} className="order-last basis-full lg:order-none lg:basis-auto lg:flex-1" />

        <div className="ml-auto flex items-center gap-2 sm:gap-[18px] lg:ml-0">
          <div className="max-lg:hidden">
            {isLoggedIn ? (
              <DropdownMenu>
                <DropdownMenuTrigger aria-label="Account" className={cn(tool, 'rounded-[8px] outline-on-header focus-visible:outline-2')}>
                  <span className={cn(inkButton({ tone: 'control', size: 'md' }), headerIconButton)} aria-hidden="true">
                    <UserIcon size={20} />
                  </span>
                  <span className={toolLabel}>
                    <span className={toolSmall}>Welcome back</span>
                    Account
                  </span>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-44">
                  <DropdownMenuItem asChild>
                    <Link href="/orders">My orders</Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href="/change-password">Change password</Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={handleLogout}>Log out</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <Link href="/login" className={cn(tool, 'rounded-[8px] outline-on-header focus-visible:outline-2')}>
                <span className={cn(inkButton({ tone: 'control', size: 'md' }), headerIconButton)} aria-hidden="true">
                  <UserIcon size={20} />
                </span>
                <span className={toolLabel}>
                  <span className={toolSmall}>Welcome</span>
                  Log in
                </span>
              </Link>
            )}
          </div>

          {/* From 640: on phones the row has no room for it, and the menu lists it. */}
          <Link
            href="/wishlist"
            aria-label={`Wishlist, ${savedCount} ${savedCount === 1 ? 'item' : 'items'}`}
            className={cn(tool, 'relative rounded-[8px] outline-on-header focus-visible:outline-2 max-sm:hidden')}
          >
            <span className={cn(inkButton({ tone: 'control', size: 'md' }), headerIconButton)} aria-hidden="true">
              <HeartIcon size={21} />
            </span>
            {savedCount > 0 && <span className={countBadge}>{savedCount}</span>}
          </Link>

          <Link
            href="/cart"
            aria-label={`Cart, ${cartCount} ${cartCount === 1 ? 'item' : 'items'}`}
            className={cn(tool, 'relative rounded-[8px] outline-on-header focus-visible:outline-2')}
          >
            <span className={cn(inkButton({ tone: 'control', size: 'md' }), headerIconButton)} aria-hidden="true">
              <CartIcon size={22} />
            </span>
            {cartCount > 0 && <span className={countBadge}>{cartCount}</span>}
            <span className={cn(toolLabel, 'max-sm:hidden')} aria-hidden="true">
              <span className={toolSmall}>
                {cartCount} {cartCount === 1 ? 'item' : 'items'}
              </span>
              Cart
            </span>
          </Link>

          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-expanded={menuOpen}
            aria-label="Toggle menu"
            className={cn(inkButton({ tone: 'control', size: 'md' }), headerIconButton, 'lg:hidden')}
          >
            {menuOpen ? <CloseIcon size={22} /> : <MenuIcon size={22} />}
          </button>
        </div>
      </div>

      {menuOpen && (
        // Scrolls on its own when taller than the screen below the header (a phone on its side).
        <div className="max-h-[calc(100dvh-8rem)] overflow-y-auto overscroll-contain border-t border-line bg-surface text-ink lg:hidden pastel:rounded-b-[24px]">
          <nav aria-label="Mobile" className="ink-container flex flex-col py-3 text-[16px] font-semibold">
            {MENU.map((item) => (
              <Link key={item.href} href={item.href} onClick={closeMenu} className={menuLink}>
                {item.label}
              </Link>
            ))}
            <Link href="/cart" onClick={closeMenu} className={menuLink}>
              Cart {cartCount > 0 && `(${cartCount})`}
            </Link>
            <Link href="/wishlist" onClick={closeMenu} className={menuLink}>
              Wishlist {savedCount > 0 && `(${savedCount})`}
            </Link>
            {isLoggedIn ? (
              <>
                <Link href="/orders" onClick={closeMenu} className={menuLink}>
                  My orders
                </Link>
                <Link href="/change-password" onClick={closeMenu} className={menuLink}>
                  Change password
                </Link>
                <button type="button" onClick={handleLogout} className={inkButton({ tone: 'outline', size: 'md', className: 'mt-2' })}>
                  Log out
                </button>
              </>
            ) : (
              <Link href="/login" onClick={closeMenu} className={inkButton({ tone: 'solid', size: 'md', className: 'mt-2' })}>
                Log in
              </Link>
            )}
          </nav>
        </div>
      )}
    </header>
  );
}

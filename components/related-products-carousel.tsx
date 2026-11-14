'use client';

import React, { useState, useRef, useEffect, useSyncExternalStore } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { inkButton } from '@/components/ink/button';
import { sectionHeading } from '@/components/ink/page-head';
import { wrappedCardFills } from '@/components/ink/section-styles';
import { InkProductCard, type InkProduct } from '@/components/ink/product-card';
import { cn } from '@/lib/utils';

export type RelatedProduct = InkProduct & { originalPrice?: number };

interface RelatedProductsCarouselProps {
  products: RelatedProduct[];
}

// Cards in view by screen width. The server renders the desktop count; the browser corrects it after
// hydration, so the server's HTML (with the related products' links) hydrates without a mismatch.
const getItemsPerView = () => {
  const width = window.innerWidth;
  if (width < 640) return 1; // mobile
  if (width < 768) return 2; // tablet
  if (width < 1024) return 3; // small desktop
  return 4; // desktop
};

const subscribeToResize = (onChange: () => void) => {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
};

export function RelatedProductsCarousel({ products }: RelatedProductsCarouselProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const itemsPerView = useSyncExternalStore(subscribeToResize, getItemsPerView, () => 4);

  // Update scroll buttons state
  const updateScrollButtons = () => {
    if (!scrollContainerRef.current) return;
    
    const container = scrollContainerRef.current;
    const maxScroll = container.scrollWidth - container.clientWidth;
    
    setCanScrollLeft(container.scrollLeft > 0);
    setCanScrollRight(container.scrollLeft < maxScroll - 1);
  };

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const handleScroll = () => {
      updateScrollButtons();
      
      // Update current index for dots
      const scrollLeft = container.scrollLeft;
      const itemWidth = container.scrollWidth / products.length;
      const newIndex = Math.round(scrollLeft / itemWidth);
      setCurrentIndex(Math.min(newIndex, products.length - itemsPerView));
    };

    container.addEventListener('scroll', handleScroll);
    updateScrollButtons(); // Initial state

    return () => container.removeEventListener('scroll', handleScroll);
  }, [products.length, itemsPerView]);

  const scroll = (direction: 'left' | 'right') => {
    if (!scrollContainerRef.current) return;

    const container = scrollContainerRef.current;
    const firstChild = container.children[0] as HTMLElement;
    const cardWidth = firstChild?.offsetWidth || 280;
    const gap = 16; // Gap between cards
    const scrollAmount = cardWidth + gap;
    
    const currentScroll = container.scrollLeft;
    
    if (direction === 'left') {
      container.scrollTo({
        left: Math.max(0, currentScroll - scrollAmount),
        behavior: 'smooth'
      });
    } else {
      container.scrollTo({
        left: Math.min(container.scrollWidth - container.clientWidth, currentScroll + scrollAmount),
        behavior: 'smooth'
      });
    }
  };

  const scrollToIndex = (index: number) => {
    if (!scrollContainerRef.current) return;

    const container = scrollContainerRef.current;
    const firstChild = container.children[0] as HTMLElement;
    const cardWidth = firstChild?.offsetWidth || 280;
    const gap = 16;
    const scrollPosition = index * (cardWidth + gap);
    
    container.scrollTo({
      left: scrollPosition,
      behavior: 'smooth'
    });
  };

  if (!products || products.length === 0) {
    return null;
  }

  const totalSlides = Math.max(1, products.length - itemsPerView + 1);

  const arrow = (side: 'left' | 'right', enabled: boolean) =>
    cn(
      inkButton({ tone: 'control', size: 'md', className: 'absolute top-[95px] z-20 w-[46px] -translate-y-1/2 px-0' }),
      side === 'left' ? 'left-2' : 'right-2',
      !enabled && 'invisible',
    );

  return (
    <div className="flex flex-col gap-6">
      <h2 className={sectionHeading}>Related products</h2>

      <div className="relative">
        {/* The arrows sit on the image wells; the fades show there is more to scroll. */}
        <button type="button" aria-label="Previous products" onClick={() => scroll('left')} disabled={!canScrollLeft} className={arrow('left', canScrollLeft)}>
          <ChevronLeft size={22} strokeWidth={2} />
        </button>
        <button type="button" aria-label="More products" onClick={() => scroll('right')} disabled={!canScrollRight} className={arrow('right', canScrollRight)}>
          <ChevronRight size={22} strokeWidth={2} />
        </button>
        <div
          aria-hidden="true"
          className={cn('pointer-events-none absolute inset-y-0 left-0 z-10 w-12 bg-gradient-to-r from-paper to-transparent transition-opacity', canScrollLeft ? 'opacity-100' : 'opacity-0')}
        />
        <div
          aria-hidden="true"
          className={cn('pointer-events-none absolute inset-y-0 right-0 z-10 w-12 bg-gradient-to-l from-paper to-transparent transition-opacity', canScrollRight ? 'opacity-100' : 'opacity-0')}
        />

        <div
          ref={scrollContainerRef}
          className={cn('scrollbar-hide flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-smooth', wrappedCardFills)}
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          {products.map((product, index) => (
            <div key={product.id} className="w-[280px] flex-none snap-start">
              <InkProductCard {...product} index={index} />
            </div>
          ))}
        </div>
      </div>

      {totalSlides > 1 && (
        <div className="flex justify-center">
          {Array.from({ length: totalSlides }).map((_, index) => (
            <button
              key={index}
              type="button"
              onClick={() => scrollToIndex(index)}
              aria-label={`Go to slide ${index + 1}`}
              aria-current={index === currentIndex ? 'true' : undefined}
              className="group flex h-11 min-w-6 items-center justify-center px-1 outline-brand-strong focus-visible:outline-2"
            >
              <span
                className={cn(
                  'block h-2 rounded-full transition-all',
                  index === currentIndex ? 'w-8 bg-brand' : 'w-2 bg-line-strong group-hover:bg-ink-muted',
                )}
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

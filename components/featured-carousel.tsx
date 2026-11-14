'use client';

import { useState, useRef } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { ChevronLeft, ChevronRight, Plus, Minus } from 'lucide-react';
import { ShoppingCart } from 'lucide-react'; // Declaring the ShoppingCart variable
import { formatCurrency } from '@/lib/currency';

interface Product {
  id: number;
  name: string;
  price: number;
  image: string;
  featured: boolean;
}

interface FeaturedCarouselProps {
  products: Product[];
}

export function FeaturedCarousel({ products }: FeaturedCarouselProps) {
  const [scrollPosition, setScrollPosition] = useState(0);
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [cartItems, setCartItems] = useState<Set<number>>(new Set());
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Ensure products is always an array
  const productsArray = Array.isArray(products) ? products : [];
  const featuredProducts = productsArray.filter(p => p.featured);

  if (featuredProducts.length === 0) {
    return null;
  }

  const handleScroll = (direction: 'left' | 'right') => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const scrollAmount = 340;
    const newPosition =
      direction === 'left'
        ? Math.max(0, scrollPosition - scrollAmount)
        : scrollPosition + scrollAmount;

    container.scrollTo({
      left: newPosition,
      behavior: 'smooth',
    });
    setScrollPosition(newPosition);
  };

  const updateQuantity = (productId: number, change: number) => {
    setQuantities(prev => {
      const current = prev[productId] || 1;
      const newQty = Math.max(1, current + change);
      return { ...prev, [productId]: newQty };
    });
  };

  const addToCart = (product: Product) => {
    const quantity = quantities[product.id] || 1;
    const cart = JSON.parse(localStorage.getItem('cart') || '[]');
    const existingItem = cart.find((item: any) => item.id === product.id);

    if (existingItem) {
      existingItem.quantity += quantity;
    } else {
      cart.push({
        ...product,
        quantity,
      });
    }

    localStorage.setItem('cart', JSON.stringify(cart));
    setQuantities(prev => ({ ...prev, [product.id]: 1 }));
    setCartItems(prev => new Set([...prev, product.id]));
    window.dispatchEvent(new Event('cartUpdated'));
  };

  return (
    <div className="bg-card border-y border-border py-12">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <h2 className="text-3xl font-bold text-foreground mb-8">Featured Products</h2>

        <div className="relative group">
          {/* Scrollable Container */}
          <div
            ref={scrollContainerRef}
            className="flex gap-6 overflow-x-hidden pb-4 scroll-smooth"
            style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
          >
            {featuredProducts.map((product, index) => (
              <div
                key={`${product.id}-${index}`}
                className="flex-none w-[280px] snap-start"
              >
                {/* Product Image */}
                <div className="aspect-[4/3] bg-muted flex items-center justify-center text-5xl border-b border-border">
                  {product.image ? (
                    <img src={product.image || "/placeholder.svg"} alt={product.name} className="w-full h-full object-cover" />
                  ) : (
                    <span>📦</span>
                  )}
                </div>

                {/* Product Info */}
                <div className="p-4 flex flex-col gap-3 flex-1">
                  <Link href={`/products/${product.id}`}>
                    <h3 className="font-bold text-base text-foreground mb-2 line-clamp-2 hover:text-primary">
                      {product.name}
                    </h3>
                  </Link>

                  {/* Price and Quantity Row */}
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-lg font-bold text-primary">{formatCurrency(product.price)}</p>
                    </div>
                    
                    {/* Quantity Controls on Right */}
                    <div className="flex items-center gap-1 bg-muted rounded-md p-1 flex-shrink-0 min-w-[96px] justify-end">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 w-7 p-0 bg-transparent"
                        onClick={() => updateQuantity(product.id, -1)}
                      >
                        <Minus className="w-3 h-3" />
                      </Button>
                      <span className="w-6 text-center font-semibold text-sm">
                        {quantities[product.id] || 1}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 w-7 p-0 bg-transparent"
                        onClick={() => updateQuantity(product.id, 1)}
                      >
                        <Plus className="w-3 h-3" />
                      </Button>
                    </div>
                  </div>

                  <Button 
                    onClick={() => addToCart(product)} 
                    className={`w-full gap-2 text-sm h-9 mt-auto ${
                      cartItems.has(product.id)
                        ? 'bg-green-600 hover:bg-green-700'
                        : 'bg-primary hover:bg-primary/90'
                    }`}
                  >
                    {cartItems.has(product.id) ? 'Added to Cart' : 'Add to Cart'}
                  </Button>
                </div>
              </div>
            ))}
          </div>

          {/* Navigation Buttons - Visible on hover */}
          <button
            onClick={() => handleScroll('left')}
            className="absolute left-0 top-1/2 -translate-y-1/2 bg-primary hover:bg-primary/90 text-primary-foreground rounded-full p-3 transition-all shadow-lg opacity-0 group-hover:opacity-100 -translate-x-6 z-10"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
          <button
            onClick={() => handleScroll('right')}
            className="absolute right-0 top-1/2 -translate-y-1/2 bg-primary hover:bg-primary/90 text-primary-foreground rounded-full p-3 transition-all shadow-lg opacity-0 group-hover:opacity-100 translate-x-6 z-10"
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        </div>
      </div>
    </div>
  );
}

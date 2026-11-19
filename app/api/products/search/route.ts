import { NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '@/lib/server/backend';
import type { BrandMatch } from '@/lib/brands';
import { parseBrandSlug } from '@/lib/listing-query';

/** The most suggestions one request asks for (the header asks for 8). */
const MAX_LIMIT = 20;

/** `limit` as a whole number from 1 to MAX_LIMIT; 8 when it isn't one. */
function suggestionLimit(value: string | null): number {
  const number = Number.parseInt(value ?? '', 10);
  return Number.isFinite(number) ? Math.min(Math.max(number, 1), MAX_LIMIT) : 8;
}

/** The active brands with products on sale whose name holds the query, for the suggestions; none on failure. */
async function matchingBrands(query: string): Promise<{ name: string; slug: string; productCount: number; categories: string[] }[]> {
  if (query.trim().length < 2) return [];
  try {
    const response = await backendFetch(`/brands?search=${encodeURIComponent(query)}`);
    if (!response.ok) return [];
    const data: unknown = await response.json();
    if (!Array.isArray(data)) return [];
    return (data as BrandMatch[]).map((brand) => ({
      name: brand.name,
      slug: brand.slug,
      productCount: brand.productCount,
      categories: brand.categories.slice(0, 4).map((category) => category.name),
    }));
  } catch {
    return [];
  }
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const query = searchParams.get('q');
    const limit = suggestionLimit(searchParams.get('limit'));
    // The header's "Search in" (added with the scoped search): one category (by name) or one brand (by
    // slug), checked here and filtered by the backend like the product list.
    const category = (searchParams.get('category') ?? '').trim().slice(0, 100);
    const brand = parseBrandSlug(searchParams.get('brand'));

    if (!query || query.length < 1) {
      return NextResponse.json(
        {
          success: false,
          message: 'Query must be at least 1 character long',
        },
        { status: 400 },
      );
    }

    // Search through the products index
    let searchUrl = `/products?search=${encodeURIComponent(query)}&perPage=${limit}`;
    if (category) searchUrl += `&category=${encodeURIComponent(category)}`;
    if (brand) searchUrl += `&brand=${encodeURIComponent(brand)}`;

    try {
      const [response, brandMatches] = await Promise.all([
        backendFetch(searchUrl, {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
        }),
        matchingBrands(query),
      ]);

      if (!response.ok) {
        throw new Error(`Backend responded with status: ${response.status}`);
      }

      const data = await response.json();

      // Transform backend response to match frontend format
      // The API decides discounts; its decimals are strings, so they must not be compared here.
      const products = data.products.map((product: any) => ({
        id: product.id,
        name: product.name,
        category: product.category,
        price: product.price,
        originalPrice: product.sellingPrice,
        discountedPrice: product.hasDiscount ? product.price : null,
        hasDiscount: Boolean(product.hasDiscount),
        image: product.image,
        stock: product.stock,
        featured: product.featured,
        description: product.description,
        inStock: product.inStock,
        // Added for the price helpers the product cards use (lib/client/purchase.ts).
        slug: product.slug,
        sellingPrice: product.sellingPrice,
        hasSizes: product.hasSizes,
        priceRange: product.priceRange,
        ...(product.sellSingle !== undefined && { sellSingle: product.sellSingle }),
        ...(product.sellPack && {
          sellPack: true,
          packSize: product.packSize,
          packPrice: product.packPrice,
          packSellingPrice: product.packSellingPrice,
          packHasDiscount: product.packHasDiscount,
        }),
      }));

      return NextResponse.json(
        {
          success: true,
          query: query,
          products: products,
          // Brands whose name holds the query (added after the port), each with its categories; only when
          // there are some, so a search without one keeps the API's shape.
          ...(brandMatches.length > 0 && { brands: brandMatches }),
          total: data.pagination?.totalCount || products.length,
        },
        {
          status: 200,
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET',
            'Access-Control-Allow-Headers': 'Content-Type',
          },
        },
      );
    } catch (fetchError) {
      console.error('Backend fetch error:', fetchError);

      return NextResponse.json(
        {
          success: false,
          message: 'Backend service unavailable. Please try again later.',
        },
        { status: 503 },
      );
    }
  } catch (error) {
    console.error('Search API error:', error);
    return NextResponse.json(
      {
        success: false,
        message: 'Internal server error',
      },
      { status: 500 },
    );
  }
}

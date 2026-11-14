import { NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '@/lib/server/backend';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const query = searchParams.get('q');
    const limit = searchParams.get('limit') || '8';

    if (!query || query.length < 1) {
      return NextResponse.json(
        { 
          success: false, 
          message: 'Query must be at least 1 character long' 
        },
        { status: 400 }
      );
    }

    // Search through the products index
    const searchUrl = `/products?search=${encodeURIComponent(query)}&perPage=${limit}`;
    
    try {
      const response = await backendFetch(searchUrl, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
      });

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
        ...(product.sellPack && { sellPack: true, packSize: product.packSize, packPrice: product.packPrice, packSellingPrice: product.packSellingPrice, packHasDiscount: product.packHasDiscount }),
      }));

      return NextResponse.json({
        success: true,
        query: query,
        products: products,
        total: data.pagination?.totalCount || products.length
      }, {
        status: 200,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET',
          'Access-Control-Allow-Headers': 'Content-Type',
        },
      });

    } catch (fetchError) {
      console.error('Backend fetch error:', fetchError);
      
      return NextResponse.json(
        { 
          success: false, 
          message: 'Backend service unavailable. Please try again later.' 
        },
        { status: 503 }
      );
    }

  } catch (error) {
    console.error('Search API error:', error);
    return NextResponse.json(
      { 
        success: false, 
        message: 'Internal server error' 
      },
      { status: 500 }
    );
  }
}

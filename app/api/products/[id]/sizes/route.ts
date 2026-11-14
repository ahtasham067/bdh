import { NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '@/lib/server/backend';
import { sizeForEditor } from '@/lib/server/size-editor';

// GET /api/products/[id]/sizes - Get product sizes
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const authHeader = request.headers.get('Authorization') || request.headers.get('authorization');
    
    const headers: HeadersInit = {};
    
    if (authHeader) {
      headers['Authorization'] = authHeader;
    }
    
    const response = await backendFetch(`/products/${id}/sizes`, {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      return NextResponse.json(
        { message: 'Failed to fetch product sizes' },
        { status: response.status }
      );
    }

    const data = await response.json();
    return NextResponse.json(data);
  } catch (error) {
    console.error('Error fetching product sizes:', error);
    return NextResponse.json(
      { message: 'An error occurred' },
      { status: 500 }
    );
  }
}

// POST /api/products/[id]/sizes - Create product size
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();
    
    const authHeader = request.headers.get('Authorization') || request.headers.get('authorization');
    
    const headers: HeadersInit = {
      'Content-Type': 'application/json',
    };
    
    if (authHeader) {
      headers['Authorization'] = authHeader;
    }
    
    // F-1: the size editor already sends { product_size: {...} }; only unwrapped bodies get wrapped.
    const wrapped = body && typeof body === 'object' && 'product_size' in body ? body : { product_size: body };

    const response = await backendFetch(`/products/${id}/sizes`, {
      method: 'POST',
      headers,
      body: JSON.stringify(wrapped),
    });

    if (!response.ok) {
      const error = await response.json();
      return NextResponse.json(error, { status: response.status });
    }

    const data = await response.json();
    return NextResponse.json(await sizeForEditor(id, data), { status: 201 });
  } catch (error) {
    console.error('Error creating product size:', error);
    return NextResponse.json(
      { message: 'An error occurred' },
      { status: 500 }
    );
  }
}

// PUT /api/products/[id]/sizes/reorder - Reorder sizes
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();
    
    const authHeader = request.headers.get('Authorization') || request.headers.get('authorization');
    
    const headers: HeadersInit = {
      'Content-Type': 'application/json',
    };
    
    if (authHeader) {
      headers['Authorization'] = authHeader;
    }
    
    const response = await backendFetch(`/products/${id}/sizes/reorder`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const error = await response.json();
      return NextResponse.json(error, { status: response.status });
    }

    const data = await response.json();
    return NextResponse.json(data);
  } catch (error) {
    console.error('Error reordering product sizes:', error);
    return NextResponse.json(
      { message: 'An error occurred' },
      { status: 500 }
    );
  }
}

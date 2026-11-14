import { NextRequest, NextResponse } from 'next/server';
import { backendFetch, passThrough } from '@/lib/server/backend';
import { sizeForEditor } from '@/lib/server/size-editor';

// GET /api/products/[id]/sizes/[sizeId] - Single size (admin)
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; sizeId: string }> }
) {
  const { id, sizeId } = await params;
  return passThrough(request, `/products/${encodeURIComponent(id)}/sizes/${encodeURIComponent(sizeId)}`);
}

// PUT /api/products/[id]/sizes/[sizeId] - Update size or set default
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; sizeId: string }> }
) {
  try {
    const { id, sizeId } = await params;
    
    const authHeader = request.headers.get('Authorization') || request.headers.get('authorization');
    
    const headers: HeadersInit = {
      'Content-Type': 'application/json',
    };
    
    if (authHeader) {
      headers['Authorization'] = authHeader;
    }
    
    // Check if this is a set_default request (no body) or update request (with body)
    const body = await request.text();
    
    if (!body || body.trim() === '') {
      // This is a set_default request
      const response = await backendFetch(`/products/${id}/sizes/${sizeId}/set_default`, {
        method: 'PUT',
        headers,
      });

      if (!response.ok) {
        const error = await response.json();
        return NextResponse.json(error, { status: response.status });
      }

      const data = await response.json();
      return NextResponse.json(data);
    } else {
      // This is an update request
      const response = await backendFetch(`/products/${id}/sizes/${sizeId}`, {
        method: 'PUT',
        headers,
        body: body,
      });

      if (!response.ok) {
        const error = await response.json();
        return NextResponse.json(error, { status: response.status });
      }

      const data = await response.json();
      return NextResponse.json(await sizeForEditor(id, data));
    }
  } catch (error) {
    console.error('Error updating size:', error);
    return NextResponse.json(
      { message: 'An error occurred' },
      { status: 500 }
    );
  }
}

// DELETE /api/products/[id]/sizes/[sizeId] - Delete size
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; sizeId: string }> }
) {
  try {
    const { id, sizeId } = await params;
    
    const authHeader = request.headers.get('Authorization') || request.headers.get('authorization');
    
    const headers: HeadersInit = {};
    
    if (authHeader) {
      headers['Authorization'] = authHeader;
    }
    
    const response = await backendFetch(`/products/${id}/sizes/${sizeId}`, {
      method: 'DELETE',
      headers,
    });

    if (!response.ok) {
      const error = await response.json();
      return NextResponse.json(error, { status: response.status });
    }

    const data = await response.json();
    return NextResponse.json(data);
  } catch (error) {
    console.error('Error deleting product size:', error);
    return NextResponse.json(
      { message: 'An error occurred' },
      { status: 500 }
    );
  }
}

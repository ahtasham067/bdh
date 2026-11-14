import { NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '@/lib/server/backend';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { searchParams } = new URL(request.url);
    
    // Build URL with query parameters
    const url = new URL(`/products/${id}`, 'http://backend.internal');
    searchParams.forEach((value, key) => {
      url.searchParams.append(key, value);
    });
    
    const response = await backendFetch(`${url.pathname}${url.search}`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        // An admin can open a draft product.
        Authorization: request.headers.get('Authorization') || '',
      },
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: 'Product not found' },
        { status: response.status }
      );
    }

    const data = await response.json();
    return NextResponse.json(data);
  } catch (error) {
    console.error('Error fetching product:', error);
    return NextResponse.json(
      { message: 'An error occurred' },
      { status: 500 }
    );
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const contentType = request.headers.get('content-type') || '';

    let fetchOptions: RequestInit;

    if (contentType.startsWith('multipart/form-data')) {
      const incomingForm = await request.formData();
      const outgoingForm = new FormData();

      for (const [key, value] of incomingForm.entries()) {
        if (value instanceof File) {
          const buffer = Buffer.from(await value.arrayBuffer());
          outgoingForm.append(key, new Blob([buffer], { type: value.type }), value.name);
        } else {
          outgoingForm.append(key, value);
        }
      }

      fetchOptions = {
        method: 'PATCH',
        headers: {
          'Authorization': request.headers.get('Authorization') || '',
        },
        body: outgoingForm,
      };
    } else {
      const body = await request.json();
      fetchOptions = {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': request.headers.get('Authorization') || '',
        },
        body: JSON.stringify({ product: body }),
      };
    }

    const response = await backendFetch(`/products/${id}`, fetchOptions);

    if (!response.ok) {
      let error;
      try {
        error = await response.json();
      } catch {
        error = { message: `Backend responded with status ${response.status}` };
      }
      return NextResponse.json(error, { status: response.status });
    }

    const data = await response.json();
    return NextResponse.json(data);
  } catch (error) {
    console.error('Error updating product:', error);
    return NextResponse.json(
      { message: 'An error occurred' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const response = await backendFetch(`/products/${id}`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': request.headers.get('Authorization') || '',
      },
    });

    if (!response.ok) {
      const error = await response.json();
      return NextResponse.json(error, { status: response.status });
    }

    const data = await response.json();
    return NextResponse.json(data);
  } catch (error) {
    console.error('Error deleting product:', error);
    return NextResponse.json(
      { message: 'An error occurred' },
      { status: 500 }
    );
  }
}

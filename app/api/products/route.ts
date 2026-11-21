import { NextRequest, NextResponse } from 'next/server';
import { backendFetch, passThrough } from '@/lib/server/backend';
import { capPerPage } from '@/lib/server/page-size';

// Allow up to 10MB uploads
export const maxDuration = 60;

// The product list, as the storefront and the admin ask for it (filters, sort, include_sizes); an
// admin's token lets drafts through. Without an admin token a page holds at most 100 products
// (lib/server/page-size.ts); the search string is rebuilt only then, so every other request reaches
// the backend exactly as it came.
export async function GET(request: NextRequest) {
  const params = new URLSearchParams(request.nextUrl.search);
  const search = (await capPerPage(request, params)) ? `?${params.toString()}` : request.nextUrl.search;
  return passThrough(request, `/products${search}`);
}

export async function POST(request: NextRequest) {
  try {
    const contentType = request.headers.get('content-type') || '';

    let fetchOptions: RequestInit;

    if (contentType.startsWith('multipart/form-data')) {
      const incomingForm = await request.formData();
      const outgoingForm = new FormData();

      for (const [key, value] of incomingForm.entries()) {
        if (value instanceof File) {
          // Re-create the File as a Blob so Node fetch serialises it correctly
          const buffer = Buffer.from(await value.arrayBuffer());
          outgoingForm.append(key, new Blob([buffer], { type: value.type }), value.name);
        } else {
          outgoingForm.append(key, value);
        }
      }

      fetchOptions = {
        method: 'POST',
        headers: {
          Authorization: request.headers.get('Authorization') || '',
        },
        body: outgoingForm,
      };
    } else {
      const body = await request.json();
      fetchOptions = {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: request.headers.get('Authorization') || '',
        },
        body: JSON.stringify({ product: body }),
      };
    }

    const response = await backendFetch(`/products`, fetchOptions);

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
    return NextResponse.json(data, { status: 201 });
  } catch (error) {
    console.error('Error creating product:', error);
    return NextResponse.json({ message: 'An error occurred' }, { status: 500 });
  }
}

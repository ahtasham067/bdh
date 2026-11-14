import { NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '@/lib/server/backend';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    
    // Build query parameters
    const params = new URLSearchParams();
    
    if (searchParams.get('search')) {
      params.append('search', searchParams.get('search')!);
    }
    
    const url = `/categories${params.toString() ? `?${params.toString()}` : ''}`;
    
    const authHeader = request.headers.get('Authorization') || request.headers.get('authorization');
    const headers: HeadersInit = {
      'Content-Type': 'application/json',
    };
    
    if (authHeader) {
      headers['Authorization'] = authHeader;
    }
    
    const response = await backendFetch(url, {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      return NextResponse.json(
        { message: 'Failed to fetch categories' },
        { status: response.status }
      );
    }

    const data = await response.json();
    return NextResponse.json(data);
  } catch (error) {
    console.error('Error fetching categories:', error);
    return NextResponse.json(
      { message: 'An error occurred' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    // Get the request body as FormData to handle file uploads
    const formData = await request.formData();
    
    // Get auth header
    const authHeader = request.headers.get('Authorization') || request.headers.get('authorization');
    
    // Create new FormData to forward to backend
    const backendFormData = new FormData();
    
    // Transfer all form data to backend FormData
    for (const [key, value] of formData.entries()) {
      backendFormData.append(key, value);
    }
    
    const response = await backendFetch(`/categories`, {
      method: 'POST',
      headers: {
        'Authorization': authHeader || '',
      },
      body: backendFormData,
    });

    if (!response.ok) {
      const error = await response.json();
      return NextResponse.json(error, { status: response.status });
    }

    const data = await response.json();
    return NextResponse.json(data, { status: 201 });
  } catch (error) {
    console.error('Error creating category:', error);
    return NextResponse.json(
      { message: 'An error occurred' },
      { status: 500 }
    );
  }
}

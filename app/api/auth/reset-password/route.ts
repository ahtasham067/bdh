import { NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '@/lib/server/backend';
import { limitRequest, RATE_RULES } from '@/lib/server/rate-limit';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    // Reset attempts per address.
    const limited = await limitRequest(request, RATE_RULES.password);
    if (limited) return limited;

    const response = await backendFetch(`/auth/reset-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    const data = await response.json();

    return NextResponse.json(data, { status: response.status });
  } catch (error) {
    return NextResponse.json(
      { message: 'An error occurred while resetting password. Please try again.' },
      { status: 500 }
    );
  }
}



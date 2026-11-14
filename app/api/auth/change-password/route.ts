import { NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '@/lib/server/backend';
import { limitRequest, RATE_RULES } from '@/lib/server/rate-limit';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    // Password changes per address (the current password is checked each time).
    const limited = await limitRequest(request, RATE_RULES.password);
    if (limited) return limited;
    const token = request.headers.get('authorization');

    const response = await backendFetch(`/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: token } : {}),
      },
      body: JSON.stringify(body),
    });

    const data = await response.json();

    return NextResponse.json(data, { status: response.status });
  } catch (error) {
    return NextResponse.json(
      { message: 'An error occurred while changing password. Please try again.' },
      { status: 500 }
    );
  }
}



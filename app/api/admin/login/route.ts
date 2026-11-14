import { NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '@/lib/server/backend';
import { clearRate, hitRate, isRateBlocked, limitRequest, RATE_RULES, tooManyRequests } from '@/lib/server/rate-limit';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    // Brute-force protection: attempts per address, and failed attempts per admin username.
    const account = `admin:${String(body?.username ?? '')}`;
    const limited = await limitRequest(request, RATE_RULES.loginIp);
    if (limited) return limited;
    if (await isRateBlocked(RATE_RULES.loginAccount, account)) return tooManyRequests(RATE_RULES.loginAccount);

    const response = await backendFetch(`/admin/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      if (response.status === 401) await hitRate(RATE_RULES.loginAccount, account);
      const error = await response.json();
      return NextResponse.json(error, { status: response.status });
    }

    await clearRate(RATE_RULES.loginAccount, account);
    const data = await response.json();
    return NextResponse.json(data);
  } catch (error) {
    console.error('Error during admin login:', error);
    return NextResponse.json(
      { message: 'An error occurred' },
      { status: 500 }
    );
  }
}

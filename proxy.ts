import { NextResponse, type NextRequest } from 'next/server';
import { appRequestEntry, appRequestLine } from '@/lib/server/app-request-log';

// Logs the mobile app's platform and version (lib/server/app-request-log.ts). The matcher only lets in
// API requests that carry `X-App-Platform`, so the website's own requests never run this. It changes
// nothing about the request or the answer.
export function proxy(request: NextRequest) {
  const entry = appRequestEntry(request.headers, request.method, request.nextUrl.pathname);
  if (entry) console.info(appRequestLine(entry));
  return NextResponse.next();
}

export const config = {
  matcher: [{ source: '/api/:path*', has: [{ type: 'header', key: 'x-app-platform' }] }],
};

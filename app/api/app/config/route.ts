import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// The mobile app's update prompts and the server's switches (lib/server/app-config.ts).
export async function GET(request: NextRequest) {
  return passThrough(request, `/app/config${request.nextUrl.search}`);
}

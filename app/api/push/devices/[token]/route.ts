import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';
import { limitRequest, RATE_RULES } from '@/lib/server/rate-limit';

// The mobile app stops a phone's pushes (logout, or notifications turned off; docs/PUSH.md). The token
// comes URL-encoded (ExponentPushToken[…] holds brackets); Next hands it over decoded, and it is encoded
// again for the backend. Always 200 from the backend, so nobody learns which tokens exist.
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const limited = await limitRequest(request, RATE_RULES.pushDevicesIp);
  if (limited) return limited;
  return passThrough(request, `/push/devices/${encodeURIComponent((await params).token)}`);
}

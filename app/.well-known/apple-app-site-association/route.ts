import { appleAppSiteAssociation } from '@/lib/server/app-links';

// /.well-known/apple-app-site-association (milestone M0f): which website addresses the iOS app opens
// (lib/server/app-links.ts). JSON at this exact address, without a redirect, as Apple requires; read per
// request so the answer follows APPLE_TEAM_ID. Without it, 404: links open in the browser.
export const dynamic = 'force-dynamic';

export function GET() {
  const association = appleAppSiteAssociation();
  if (!association) return new Response(null, { status: 404 });
  return Response.json(association);
}

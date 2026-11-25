import { IOS_BUNDLE_ID } from '@/lib/pwa';

// Links that open the app (the mobile app's contract, milestone M0f). iOS asks the site which of its
// addresses the app may open: /.well-known/apple-app-site-association (app/.well-known/…/route.ts),
// built here from APPLE_TEAM_ID (Apple Developer → Membership details → Team ID, 10 letters and
// digits; public, it is in the file). Unset, the route answers 404 and every link stays in the browser.
// Android's App Links read public/.well-known/assetlinks.json, a static file with the signing keys'
// fingerprints.
//
// The paths are the app's deep links (docs/APP SCREENS_AND_FLOWS "Deep links"): the screens whose
// website address the app opens itself. Any query (?search=, ?brand=, ?token=) and fragment (a guest's
// #t=) go with them. Every other address stays on the website.

export interface AppLinkComponent {
  '/': string;
  comment: string;
}

export const APP_LINK_COMPONENTS: readonly AppLinkComponent[] = [
  { '/': '/', comment: 'Home' },
  { '/': '/products', comment: 'Search results, with ?search= and ?brand=' },
  { '/': '/products/*', comment: 'A product' },
  { '/': '/categories/*', comment: 'A category, with ?brand= and ?search=' },
  { '/': '/brands/*', comment: 'A brand, with ?category= and ?search=' },
  { '/': '/order-confirmation/*', comment: "An order confirmation; a guest's #t= token stays in the fragment" },
  { '/': '/reset-password', comment: 'The password reset email, with ?token=' },
  { '/': '/cart', comment: 'Cart' },
  { '/': '/wishlist', comment: 'Wishlist' },
  { '/': '/orders', comment: 'My orders' },
  { '/': '/contact', comment: 'Contact us' },
];

/** An Apple Team ID: 10 capital letters and digits. */
const TEAM_ID = /^[A-Z0-9]{10}$/;

let warned = false;

/** The apple-app-site-association document, or null while APPLE_TEAM_ID is unset or unusable. */
export function appleAppSiteAssociation(env: Record<string, string | undefined> = process.env) {
  const teamId = env.APPLE_TEAM_ID?.trim();
  if (!teamId) return null;
  if (!TEAM_ID.test(teamId)) {
    // Says once per server that it is unusable (its name, never its value).
    if (!warned) {
      warned = true;
      console.warn('[app-links] APPLE_TEAM_ID is not a Team ID like ABCDE12345: ignored.');
    }
    return null;
  }
  return { applinks: { details: [{ appIDs: [`${teamId}.${IOS_BUNDLE_ID}`], components: APP_LINK_COMPONENTS }] } };
}

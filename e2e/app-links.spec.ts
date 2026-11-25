import { expect, test } from '@playwright/test';
import { IOS_BUNDLE_ID } from '../lib/pwa';

// Links that open the app (milestone M0f). iOS reads /.well-known/apple-app-site-association: JSON at
// that exact address, never a redirect. The test stack sets a made-up APPLE_TEAM_ID
// (scripts/parity/lib/stack.ts). Android's assetlinks.json is checked in pwa.spec.ts.
const TEAM_ID = 'ABCDE12345';

test('the apple-app-site-association names the app and opens exactly its deep links', async ({ request }) => {
  const response = await request.get('/.well-known/apple-app-site-association', { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('application/json');
  const file = (await response.json()) as { applinks: { details: { appIDs: string[]; components: { '/': string }[] }[] } };
  expect(file.applinks.details).toHaveLength(1);
  const [details] = file.applinks.details;
  expect(details.appIDs).toEqual([`${TEAM_ID}.${IOS_BUNDLE_ID}`]);
  expect(details.components.map((component) => component['/'])).toEqual([
    '/',
    '/products',
    '/products/*',
    '/categories/*',
    '/brands/*',
    '/order-confirmation/*',
    '/reset-password',
    '/cart',
    '/wishlist',
    '/orders',
    '/contact',
  ]);
});

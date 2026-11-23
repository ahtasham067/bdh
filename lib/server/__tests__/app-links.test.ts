import { APP_LINK_COMPONENTS, appleAppSiteAssociation } from '../app-links';

// The iOS app links file (milestone M0f): built from APPLE_TEAM_ID, for the app's deep links only.

test('without APPLE_TEAM_ID there is no file (the route answers 404)', () => {
  expect(appleAppSiteAssociation({})).toBeNull();
  expect(appleAppSiteAssociation({ APPLE_TEAM_ID: '   ' })).toBeNull();
});

test('a value that is no Team ID is ignored, and named once in the log without its value', () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  for (const value of ['abcde12345', 'ABCDE1234', 'ABCDE123456', 'ABCDE-1234']) {
    expect(appleAppSiteAssociation({ APPLE_TEAM_ID: value })).toBeNull();
  }
  expect(warn).toHaveBeenCalledTimes(1);
  expect(String(warn.mock.calls[0][0])).toContain('APPLE_TEAM_ID');
  expect(String(warn.mock.calls[0][0])).not.toContain('abcde12345');
  warn.mockRestore();
});

test('with a Team ID: the app pk.bdh.app, for exactly the deep links', () => {
  const file = appleAppSiteAssociation({ APPLE_TEAM_ID: ' ABCDE12345 ' });
  expect(file).toEqual({ applinks: { details: [{ appIDs: ['ABCDE12345.pk.bdh.app'], components: APP_LINK_COMPONENTS }] } });
  expect(APP_LINK_COMPONENTS.map((component) => component['/'])).toEqual([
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
  // Never the admin, the API or the account pages.
  for (const component of APP_LINK_COMPONENTS) expect(component['/']).not.toMatch(/^\/(admin|api|account|checkout)/);
  // Every query and fragment is allowed (no '?' or '#' rule narrows a path).
  for (const component of APP_LINK_COMPONENTS) expect(Object.keys(component).sort()).toEqual(['/', 'comment']);
});

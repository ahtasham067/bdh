import { appRequestEntry, appRequestLine, isAppRequest, loggedPath } from '../app-request-log';

const headers = (values: Record<string, string>) => new Headers(values);

test('only requests with X-App-Platform are the app’s', () => {
  expect(appRequestEntry(headers({}), 'GET', '/api/products')).toBeNull();
  expect(appRequestEntry(headers({ 'x-app-version': '1.0.0' }), 'GET', '/api/products')).toBeNull();
});

test('platform and version are checked, never logged as sent', () => {
  expect(appRequestEntry(headers({ 'X-App-Platform': 'iOS', 'X-App-Version': '1.2.0' }), 'GET', '/api/products')).toEqual({
    platform: 'ios',
    version: '1.2.0',
    method: 'GET',
    path: '/api/products',
  });
  expect(appRequestEntry(headers({ 'x-app-platform': 'android' }), 'POST', '/api/cart/quote')).toMatchObject({ platform: 'android', version: 'missing' });
  const odd = appRequestEntry(headers({ 'x-app-platform': 'windows phone', 'x-app-version': '1.2.0"} injected' }), 'get', '/api/me');
  expect(odd).toMatchObject({ platform: 'other', version: 'invalid', method: 'OTHER' });
});

test('the path keeps the route, not ids, tokens or queries', () => {
  expect(loggedPath('/api/orders/123/guest')).toBe('/api/orders/:id/guest');
  expect(loggedPath('/api/products/by-slug/cafe-creme-pencil')).toBe('/api/products/by-slug/cafe-creme-pencil');
  expect(loggedPath('/api/push/devices/ExponentPushToken%5Babc123%5D')).toBe('/api/push/devices/:value');
  expect(loggedPath(`/api/products/${'x'.repeat(80)}`)).toBe('/api/products/:value');
});

test('one JSON line, so a value can never start a new log line', () => {
  const line = appRequestLine({ platform: 'other', version: 'invalid', method: 'GET', path: '/api/me' });
  expect(line).toBe('[app] {"platform":"other","version":"invalid","method":"GET","path":"/api/me"}');
  expect(line).not.toContain('\n');
});

test("isAppRequest: the app's header, whatever its value; never the website's requests", () => {
  expect(isAppRequest(new Headers())).toBe(false);
  expect(isAppRequest(new Headers({ 'x-app-version': '1.0.0' }))).toBe(false);
  for (const platform of ['ios', 'android', 'Android', 'windows phone', '']) expect(isAppRequest(new Headers({ 'X-App-Platform': platform }))).toBe(true);
});

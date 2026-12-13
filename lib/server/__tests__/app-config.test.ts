import { isAppVersion } from '@/lib/app-version';
import { appConfig } from '../app-config';

const flags = { push: false, onlinePayments: false, courierTracking: true };
const site = { NEXT_PUBLIC_SITE_URL: 'https://shop.example.com' };

beforeAll(() => {
  process.env.NEXT_PUBLIC_SITE_URL = site.NEXT_PUBLIC_SITE_URL;
});
afterAll(() => {
  delete process.env.NEXT_PUBLIC_SITE_URL;
});

test('app versions look like 1.2.0', () => {
  expect(['1.0.0', '12.3.45', '0.0.1'].every(isAppVersion)).toBe(true);
  expect(['1.0', '1.0.0-beta', 'v1.0.0', ' 1.0.0', '12345.0.0', ''].some(isAppVersion)).toBe(false);
});

test("each platform reads its own versions and store page; the shop's details and pages are fixed", () => {
  const env = {
    APP_IOS_LATEST_VERSION: '1.3.0',
    APP_IOS_MINIMUM_VERSION: '1.0.0',
    APP_IOS_STORE_URL: 'https://apps.apple.com/app/id123',
    APP_ANDROID_LATEST_VERSION: '1.2.0',
    APP_UPDATE_MESSAGE: '  Please update for safer checkout.  ',
  };
  expect(appConfig('ios', flags, env)).toEqual({
    minimumVersion: '1.0.0',
    latestVersion: '1.3.0',
    message: 'Please update for safer checkout.',
    storeUrl: 'https://apps.apple.com/app/id123',
    flags: { push: false, onlinePayments: false, courierTracking: true },
    contact: { phone: '0324 7888 628', whatsapp: 'https://wa.me/923247888628' },
    pages: {
      faq: 'https://shop.example.com/faq',
      howToOrder: 'https://shop.example.com/how-to-order',
      returnPolicy: 'https://shop.example.com/return-policy',
      privacyPolicy: 'https://shop.example.com/privacy-policy',
      accountDeletion: 'https://shop.example.com/account/delete',
    },
  });
  const android = appConfig('android', { push: true, onlinePayments: true, courierTracking: false }, env);
  expect(android).toMatchObject({ latestVersion: '1.2.0', message: 'Please update for safer checkout.' });
  expect(android).not.toHaveProperty('minimumVersion');
  expect(android).not.toHaveProperty('storeUrl');
  expect(android.flags).toEqual({ push: true, onlinePayments: true, courierTracking: false });
});

test('nothing set: no prompt, no store page, no message; push only while sending is set up (M0d)', () => {
  const config = appConfig('ios', flags, {});
  expect(Object.keys(config)).toEqual(['message', 'flags', 'contact', 'pages']);
  expect(config.message).toBeNull();
  expect(config.flags.push).toBe(false);
  expect(config.pages.accountDeletion).toBe('https://shop.example.com/account/delete');
});

test('unusable values are left out and named once in the log, never printed', () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  const env = { APP_IOS_MINIMUM_VERSION: 'latest', APP_IOS_STORE_URL: 'http://apps.apple.com/secret-path' };
  expect(appConfig('ios', flags, env)).not.toHaveProperty('minimumVersion');
  expect(appConfig('ios', flags, env)).not.toHaveProperty('storeUrl');
  expect(warn).toHaveBeenCalledTimes(2);
  expect(warn.mock.calls.join(' ')).toContain('APP_IOS_MINIMUM_VERSION');
  expect(warn.mock.calls.join(' ')).not.toContain('secret-path');
  warn.mockRestore();
});

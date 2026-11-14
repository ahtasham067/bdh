import { clientIp, effectiveLimit, rateKey, RATE_RULES, tooManyRequests } from '../rate-limit';

const request = (headers: Record<string, string>) => new Request('https://www.example.com/api/auth/user-login', { method: 'POST', headers });

describe('clientIp', () => {
  test("Vercel's x-real-ip first, else the first forwarded hop, else one shared counter", () => {
    expect(clientIp(request({ 'x-real-ip': '203.0.113.7', 'x-forwarded-for': '198.51.100.1, 10.0.0.1' }))).toBe('203.0.113.7');
    expect(clientIp(request({ 'x-forwarded-for': ' 198.51.100.1 , 10.0.0.1' }))).toBe('198.51.100.1');
    expect(clientIp(request({}))).toBe('unknown');
  });
});

describe('rateKey', () => {
  test('keys hold a hash of the subject, never the email or address itself', () => {
    const key = rateKey(RATE_RULES.loginAccount, 'Ali@Example.com');
    expect(key).toMatch(/^login-account:[0-9a-f]{32}$/);
    expect(key).not.toContain('example');
    // The same account whatever its case or spacing; another rule, another key.
    expect(rateKey(RATE_RULES.loginAccount, ' ali@example.com ')).toBe(key);
    expect(rateKey(RATE_RULES.resetRequestEmail, 'ali@example.com')).not.toBe(key);
  });
});

test('only per-address limits are scaled for the test stack', () => {
  expect(effectiveLimit(RATE_RULES.loginIp, {})).toBe(30);
  expect(effectiveLimit(RATE_RULES.loginIp, { RATE_LIMIT_IP_SCALE: '100' })).toBe(3000);
  expect(effectiveLimit(RATE_RULES.loginAccount, { RATE_LIMIT_IP_SCALE: '100' })).toBe(10);
  expect(effectiveLimit(RATE_RULES.loginIp, { RATE_LIMIT_IP_SCALE: 'lots' })).toBe(30);
});

test('a 429 says what to do, and when to try again', async () => {
  const response = tooManyRequests(RATE_RULES.loginAccount);
  expect(response.status).toBe(429);
  expect(response.headers.get('Retry-After')).toBe('900');
  expect(await response.json()).toEqual({ message: 'Too many attempts. Please wait a few minutes and try again.', error: 'Too Many Requests' });
});

test('guest orders: fewer per address (scaled on the test stack), a few placed per phone a day (never scaled)', () => {
  expect(RATE_RULES.guestOrderIp).toMatchObject({ limit: 10, windowSeconds: 3600, perIp: true });
  expect(RATE_RULES.guestOrderPhone).toMatchObject({ limit: 5, windowSeconds: 86_400 });
  expect(effectiveLimit(RATE_RULES.guestOrderIp, { RATE_LIMIT_IP_SCALE: '100' })).toBe(1000);
  expect(effectiveLimit(RATE_RULES.guestOrderPhone, { RATE_LIMIT_IP_SCALE: '100' })).toBe(5);
  expect(rateKey(RATE_RULES.guestOrderPhone, '03001234567')).not.toContain('0300');
});

test("a rule's own 429 message replaces the general one", async () => {
  const response = tooManyRequests(RATE_RULES.guestOrderPhone);
  expect(response.status).toBe(429);
  expect(response.headers.get('Retry-After')).toBe('86400');
  expect((await response.json()).message).toMatch(/^Too many orders from this phone number or network/);
  expect((await tooManyRequests(RATE_RULES.orderIp).json()).message).toBe('Too many attempts. Please wait a few minutes and try again.');
});


test('delivery quotes at a pin (each may cost a road-distance lookup) are counted per address', async () => {
  expect(RATE_RULES.quoteLocationIp).toMatchObject({ limit: 120, windowSeconds: 3600, perIp: true });
  expect(effectiveLimit(RATE_RULES.quoteLocationIp, { RATE_LIMIT_IP_SCALE: '100' })).toBe(12_000);
  expect((await tooManyRequests(RATE_RULES.quoteLocationIp).json()).message).toBe('Too many delivery price checks. Please wait a few minutes and try again.');
});

import { createGuestToken, GUEST_TOKEN_PATTERN, guestTokenMatches, hashGuestToken } from '../guest-token';

test('a token is 32 random bytes in base64url; only its SHA-256 is kept', () => {
  const { token, hash } = createGuestToken();
  expect(token).toMatch(GUEST_TOKEN_PATTERN);
  expect(hash).toMatch(/^[0-9a-f]{64}$/);
  expect(hash).toBe(hashGuestToken(token));
  expect(hash).not.toContain(token);
  expect(createGuestToken().token).not.toBe(token);
});

test('only the right token matches its hash', () => {
  const { token, hash } = createGuestToken();
  expect(guestTokenMatches(token, hash)).toBe(true);
  expect(guestTokenMatches(createGuestToken().token, hash)).toBe(false);
  for (const bad of [undefined, null, '', 'short', `${token}x`, 42, token.replace(/.$/, '!')]) expect(guestTokenMatches(bad, hash)).toBe(false);
  expect(guestTokenMatches(token, null)).toBe(false);
  expect(guestTokenMatches(token, 'abc')).toBe(false);
});

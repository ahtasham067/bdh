import 'server-only';

// Push notifications to the mobile app (milestone M0d; docs/PUSH.md): the Expo push token rules the
// device endpoints use (POST /api/push/devices, lib/server/backend/controllers/push.ts). Tokens are never
// logged whole (maskedPushToken).

export type PushEvent = 'placed' | 'confirmed' | 'on_the_way' | 'delivered' | 'delivery_charge_set';

/** An Expo push token, as the app gets it from expo-notifications. */
export const PUSH_TOKEN_PATTERN = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{1,200}\]$/;

export const validPushToken = (value: unknown): value is string => typeof value === 'string' && value.length <= 255 && PUSH_TOKEN_PATTERN.test(value);

/** A token for the logs: ExponentPushToken[abcd…], never the whole token. */
export function maskedPushToken(token: unknown): string {
  const match = typeof token === 'string' ? /^(Expo(?:nent)?PushToken)\[([^\]]*)/.exec(token) : null;
  return match ? `${match[1]}[${match[2].slice(0, 4)}…]` : '(not a push token)';
}

/** Text from Expo with every push token in it masked (Expo's messages name the token). */
export const withoutTokens = (text: string) => text.replace(/Expo(?:nent)?PushToken\[[^\]\s"]*\]?/g, (token) => maskedPushToken(token));

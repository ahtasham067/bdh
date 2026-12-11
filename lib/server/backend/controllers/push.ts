import 'server-only';
import { isAppVersion } from '@/lib/app-version';
import { cronBackendAuthorized } from '@/lib/server/cron-auth';
import { checkPushReceipts, maskedPushToken, validPushToken } from '@/lib/server/push';
import { bearerToken, unauthorized } from '../auth';
import { check, db } from '../data';
import { guestTokenMatches } from '../guest-token';
import { renderJson } from '../http';
import type { ActionContext } from '../router';

// The mobile app's push devices (milestone M0d; lib/server/push.ts, docs/PUSH.md). The app registers its
// Expo push token at launch and after a login, and removes it on logout or when notifications are
// turned off. Anyone may register (guests get pushes for their orders); with a customer's token the
// device follows that customer's orders. Rate-limited per address by the route handlers (app/api/push).

/** The most guest orders one registration may link (the app keeps its guests' order links). */
export const MAX_GUEST_ORDERS = 20;

export const PUSH_DEVICE_MESSAGES = {
  token: 'The push token is not an Expo push token.',
  platform: 'The platform must be ios or android.',
  appVersion: 'The app version must look like 1.2.0.',
  guestOrders: `Send at most ${MAX_GUEST_ORDERS} guest orders, each with its orderId and guestToken.`,
} as const;

const utcNow = () => new Date().toISOString().replace('Z', '');

interface GuestOrderInput {
  orderId: number;
  guestToken: string;
}

/** The guest orders asked for, or null when the list isn't one (at most MAX_GUEST_ORDERS objects). */
function guestOrdersParam(value: unknown): GuestOrderInput[] | null {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_GUEST_ORDERS) return null;
  const orders: GuestOrderInput[] = [];
  for (const item of value) {
    const entry = item as { orderId?: unknown; guestToken?: unknown } | null;
    const rawId = entry?.orderId;
    const id = typeof rawId === 'number' ? rawId : typeof rawId === 'string' && /^[1-9]\d{0,17}$/.test(rawId) ? Number(rawId) : NaN;
    if (!Number.isSafeInteger(id) || id <= 0 || typeof entry?.guestToken !== 'string' || entry.guestToken.length > 100) return null;
    orders.push({ orderId: id, guestToken: entry.guestToken });
  }
  return orders;
}

// POST /push/devices { token, platform, appVersion?, guestOrders?: [{ orderId, guestToken }] }: registers
// or refreshes the device (one row per token). With a customer's bearer token it is that customer's (a
// new login moves it); without one, nobody's. Each guest order is followed only with its own guest token
// (a wrong one links nothing and says nothing). Answers { registered: true, orders: <guest orders linked> }.
export async function register(ctx: ActionContext): Promise<Response> {
  let userId: number | null = null;
  if (bearerToken(ctx.request)) {
    const user = await ctx.auth.currentUser();
    // An expired token, an admin's or a closed account's: the app refreshes or logs in again.
    if (!user) return unauthorized();
    userId = user.id;
  }
  const params = ctx.params as Record<string, unknown>;
  const errors: string[] = [];
  const token = params.token;
  if (!validPushToken(token)) errors.push(PUSH_DEVICE_MESSAGES.token);
  const platform = params.platform;
  if (platform !== 'ios' && platform !== 'android') errors.push(PUSH_DEVICE_MESSAGES.platform);
  const appVersion = params.appVersion;
  if (appVersion !== undefined && appVersion !== null && !(typeof appVersion === 'string' && isAppVersion(appVersion))) {
    errors.push(PUSH_DEVICE_MESSAGES.appVersion);
  }
  const guestOrders = guestOrdersParam(params.guestOrders);
  if (guestOrders === null) errors.push(PUSH_DEVICE_MESSAGES.guestOrders);
  if (errors.length > 0) return renderJson({ message: errors.join(' '), errors }, 422);

  const now = utcNow();
  const device = check(
    await db()
      .from('push_devices')
      .upsert(
        {
          expo_token: token,
          platform,
          user_id: userId,
          app_version: typeof appVersion === 'string' ? appVersion : null,
          enabled: true,
          last_seen_at: now,
          updated_at: now,
        },
        { onConflict: 'expo_token' },
      )
      .select('id')
      .single(),
  ) as { id: number };

  let linked = 0;
  if (guestOrders && guestOrders.length > 0) {
    const ids = [...new Set(guestOrders.map((entry) => entry.orderId))];
    const rows = check(await db().from('orders').select('id, guest_token_hash').in('id', ids).is('user_id', null)) as {
      id: number;
      guest_token_hash: string | null;
    }[];
    const hashes = new Map(rows.map((row) => [row.id, row.guest_token_hash]));
    const proven = [...new Set(guestOrders.filter((entry) => guestTokenMatches(entry.guestToken, hashes.get(entry.orderId))).map((entry) => entry.orderId))];
    if (proven.length > 0) {
      check(
        await db()
          .from('push_order_subscriptions')
          .upsert(
            proven.map((orderId) => ({ device_id: device.id, order_id: orderId })),
            { onConflict: 'device_id,order_id', ignoreDuplicates: true },
          ),
      );
    }
    linked = proven.length;
  }
  console.info(
    `[push] ${maskedPushToken(token)} registered (${platform}${userId !== null ? ', a customer' : ''}${linked > 0 ? `, ${linked} guest orders` : ''})`,
  );
  return renderJson({ registered: true, orders: linked });
}

// DELETE /push/devices/:token (the token URL-encoded: ExponentPushToken[…] holds brackets): the device
// stops getting pushes (logout, or notifications turned off in the app), its guest orders with it.
// Always 200, so nobody learns which tokens exist.
export async function destroy(ctx: ActionContext): Promise<Response> {
  const token = ctx.params.token;
  if (validPushToken(token)) {
    const removed = check(await db().from('push_devices').delete().eq('expo_token', token).select('id')) as { id: number }[];
    if (removed.length > 0) console.info(`[push] ${maskedPushToken(token)} unsubscribed`);
  }
  return renderJson({});
}

// POST /push/receipts (the scheduled job: Supabase pg_cron every 30 minutes, and Vercel Cron daily; the
// cron secret): reads Expo's receipts for pushes sent at least 15 minutes ago and removes the phones
// Expo no longer knows (DeviceNotRegistered).
export async function receipts(ctx: ActionContext): Promise<Response> {
  if (!cronBackendAuthorized(ctx.request)) return renderJson({ error: 'Unauthorized' }, 401);
  const outcome = await checkPushReceipts();
  return renderJson(outcome ?? { push: false });
}

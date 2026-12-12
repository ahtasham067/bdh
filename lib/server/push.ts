import 'server-only';
import { after } from 'next/server';
import { formatCurrency } from '@/lib/currency';
import { supabaseAdmin } from '@/lib/server/supabase';

// Push notifications to the mobile app (milestone M0d; docs/PUSH.md). The app registers its Expo push
// token (POST /api/push/devices, lib/server/backend/controllers/push.ts); the shop's order updates then
// reach that phone through the Expo Push Service (expo-server-sdk, which wraps FCM and APNs):
//   placed      "Order #123 placed. Total ₨1,250 (cash on delivery)." (online: "(paid online)", once paid)
//   confirmed   "Order #123 is confirmed."
//   on_the_way  "Order #123 is on the way. Tracking number LE123456789." (the number once booked)
//   delivered   "Order #123 was delivered. Thank you!"
//   delivery_charge_set  "Delivery for order #123 is ₨150. Total ₨1,400."
// Each carries data { orderId, url } (a customer's /orders/<id>, a guest's /order-confirmation/<id>) and
// nothing personal beyond the order number and amounts. Phones show them on the app's Android channel
// "order-updates" (importance high, which the app creates), at high priority with the default sound, one
// per order (Android tag order-<id>: the latest replaces the earlier; iOS thread order-<id>), no badge. Only these order updates are pushed: no
// marketing, no quiet hours. A customer's order goes to the devices logged in as that customer; a guest
// order to the devices that subscribed to it with its guest token.
//
// Sends run after the answer (queueOrderPush → after()), never holding a request up, and never throw:
// the order stands whatever happens. Each (order, device, event) is claimed in push_messages before the
// send, so an event goes to a device once, however often its hook runs. Expo's ticket is kept on the
// row; its receipt is read at least 15 minutes later (checkPushReceipts, /api/cron/push-receipts every
// 30 minutes). A phone Expo reports as DeviceNotRegistered (on the ticket or the receipt) is removed.
//
// Server-only settings: EXPO_ACCESS_TOKEN (an Expo access token with push scope) turns sending on;
// unset, nothing is sent, GET /api/app/config says flags.push false and the log says so once.
// PUSH_API_BASE (the test stack only, refused on Vercel production) points the sender at a mock.
// Tokens are never logged whole (maskedPushToken).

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

const env = (name: string) => process.env[name]?.trim() || '';

export interface PushConfig {
  accessToken: string;
  /** The test stack's mock (PUSH_API_BASE); null for Expo's own service. */
  apiBase: string | null;
}

const reported = new Set<string>();

/** Said once per server instance: why nothing is pushed (names only, never values). */
function reportOnce(level: 'info' | 'error', text: string): void {
  if (reported.has(text)) return;
  reported.add(text);
  console[level](text);
}

/** The settings, or null when push sending isn't set up. */
export function pushConfig(): PushConfig | null {
  const accessToken = env('EXPO_ACCESS_TOKEN');
  const apiBase = env('PUSH_API_BASE').replace(/\/+$/, '') || null;
  if (!accessToken) {
    reportOnce('info', 'Push: order notifications are off (EXPO_ACCESS_TOKEN is not set).');
    return null;
  }
  // The mock is for the test stack: never on the live site.
  if (apiBase && env('VERCEL_ENV') === 'production') {
    reportOnce('error', 'Push: order notifications are off: PUSH_API_BASE (the test stack only) is set on production.');
    return null;
  }
  return { accessToken, apiBase };
}

export const pushEnabled = () => pushConfig() !== null;

/** The order as a push tells it. */
export interface PushOrder {
  id: number;
  userId: number | null;
  total: number;
  deliveryCharges: number;
  paidOnline: boolean;
  trackingNumber: string | null;
}

/** The notification's text, word for word as the app's contract has it (API_CONTRACT §2). */
export function pushText(event: PushEvent, order: Pick<PushOrder, 'id' | 'total' | 'deliveryCharges' | 'paidOnline' | 'trackingNumber'>): string {
  const id = order.id;
  switch (event) {
    case 'placed':
      return `Order #${id} placed. Total ${formatCurrency(order.total)} (${order.paidOnline ? 'paid online' : 'cash on delivery'}).`;
    case 'confirmed':
      return `Order #${id} is confirmed.`;
    case 'on_the_way':
      return `Order #${id} is on the way.${order.trackingNumber ? ` Tracking number ${order.trackingNumber}.` : ''}`;
    case 'delivered':
      return `Order #${id} was delivered. Thank you!`;
    case 'delivery_charge_set':
      return `Delivery for order #${id} is ${formatCurrency(order.deliveryCharges)}. Total ${formatCurrency(order.total)}.`;
  }
}

/** Where the app opens the order: a customer's order page, or a guest's confirmation page. */
export const orderLink = (orderId: number, guest: boolean) => (guest ? `/order-confirmation/${orderId}` : `/orders/${orderId}`);

/** The Android notification channel the app creates for order updates ("Order updates", importance high). */
export const PUSH_CHANNEL_ID = 'order-updates';

export interface PushMessage {
  to: string;
  body: string;
  data: { orderId: string; url: string };
  channelId: string;
  priority: 'high';
  sound: 'default';
  /** Android: one notification per order, the latest event replacing the earlier one. */
  tag: string;
  /** iOS: the order's notifications grouped together. */
  threadId: string;
}

/** The notification for one device: the order's text and link, shown on the order updates channel. */
export function pushMessage(token: string, body: string, orderId: number, guest: boolean): PushMessage {
  const thread = `order-${orderId}`;
  return {
    to: token,
    body,
    data: { orderId: String(orderId), url: orderLink(orderId, guest) },
    channelId: PUSH_CHANNEL_ID,
    priority: 'high',
    sound: 'default',
    tag: thread,
    threadId: thread,
  };
}

export type PushTicket = { status: 'ok'; id: string } | { status: 'error'; message?: string; details?: { error?: string } };
export type PushReceipt = { status: 'ok' } | { status: 'error'; message?: string; details?: { error?: string } };

/** The two calls of the Expo Push Service this file makes (expo-server-sdk; a fake in the unit tests). */
export interface PushClient {
  send(messages: PushMessage[]): Promise<PushTicket[]>;
  receipts(ticketIds: string[]): Promise<Record<string, PushReceipt>>;
}

/** The Expo SDK, loaded on first use: it reads its address (EXPO_BASE_URL) once, when loaded. */
async function expoClient(config: PushConfig): Promise<PushClient> {
  if (config.apiBase) process.env.EXPO_BASE_URL = config.apiBase;
  const { Expo } = await import('expo-server-sdk');
  const expo = new Expo({ accessToken: config.accessToken });
  return {
    async send(messages) {
      const tickets: PushTicket[] = [];
      for (const chunk of expo.chunkPushNotifications(messages)) tickets.push(...((await expo.sendPushNotificationsAsync(chunk)) as PushTicket[]));
      return tickets;
    },
    async receipts(ticketIds) {
      const found: Record<string, PushReceipt> = {};
      for (const chunk of expo.chunkPushNotificationReceiptIds(ticketIds)) Object.assign(found, await expo.getPushNotificationReceiptsAsync(chunk));
      return found;
    },
  };
}

/** A device an order's push goes to. */
export interface PushRecipient {
  deviceId: number;
  token: string;
  /** Subscribed to a guest order (the link opens its confirmation page). */
  guest: boolean;
}

/** A push sent, waiting for its receipt. */
export interface DueReceipt {
  id: number;
  ticketId: string;
  deviceId: number;
  createdAt: Date;
}

/** The database side (push_devices, push_order_subscriptions, push_messages; a fake in the unit tests). */
export interface PushStore {
  order(orderId: number): Promise<PushOrder | null>;
  recipients(order: PushOrder): Promise<PushRecipient[]>;
  /** Claims the event for these devices; returns the devices it was new for. */
  claim(orderId: number, event: PushEvent, deviceIds: number[]): Promise<number[]>;
  /** What Expo answered for a claimed push. */
  ticket(
    orderId: number,
    event: PushEvent,
    deviceId: number,
    result: { status: 'sent' | 'failed'; ticketId: string | null; error: string | null },
  ): Promise<void>;
  removeDevice(deviceId: number): Promise<void>;
  dueReceipts(sentBefore: Date, limit: number): Promise<DueReceipt[]>;
  receipt(messageId: number, result: { status: 'delivered' | 'failed' | null; error: string | null }): Promise<void>;
}

const utc = (date: Date) => date.toISOString().replace('Z', '');
const fromUtc = (value: string) => new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value}Z`);

function checked<T>(result: { data: T | null; error: { code?: string; message: string } | null }): T {
  if (result.error) throw new Error(`${result.error.code ?? ''} ${result.error.message}`.trim());
  return result.data as T;
}

interface OrderRow {
  id: number;
  user_id: number | null;
  total: number | string;
  delivery_charges: number | string;
  payment_status: string | null;
  shipments: { status: string; tracking_number: string | null; booked_at: string | null }[] | null;
}

export const supabasePushStore: PushStore = {
  async order(orderId) {
    const rows = checked(
      await supabaseAdmin()
        .from('orders')
        .select('id, user_id, total, delivery_charges, payment_status, shipments(status, tracking_number, booked_at)')
        .eq('id', orderId)
        .limit(1),
    ) as unknown as OrderRow[];
    const row = rows[0];
    if (!row) return null;
    const booked = (row.shipments ?? [])
      .filter((shipment) => shipment.status === 'booked' && shipment.tracking_number)
      .sort((a, b) => String(b.booked_at ?? '').localeCompare(String(a.booked_at ?? '')))[0];
    return {
      id: row.id,
      userId: row.user_id,
      total: Number(row.total),
      deliveryCharges: Number(row.delivery_charges),
      paidOnline: row.payment_status === 'paid',
      trackingNumber: booked?.tracking_number ?? null,
    };
  },
  async recipients(order) {
    if (order.userId !== null) {
      const rows = checked(await supabaseAdmin().from('push_devices').select('id, expo_token').eq('user_id', order.userId).eq('enabled', true)) as {
        id: number;
        expo_token: string;
      }[];
      return rows.map((row) => ({ deviceId: row.id, token: row.expo_token, guest: false }));
    }
    const rows = checked(
      await supabaseAdmin().from('push_order_subscriptions').select('push_devices(id, expo_token, enabled)').eq('order_id', order.id),
    ) as unknown as { push_devices: { id: number; expo_token: string; enabled: boolean } | null }[];
    return rows
      .map((row) => row.push_devices)
      .filter((device): device is { id: number; expo_token: string; enabled: boolean } => Boolean(device?.enabled))
      .map((device) => ({ deviceId: device.id, token: device.expo_token, guest: true }));
  },
  async claim(orderId, event, deviceIds) {
    if (deviceIds.length === 0) return [];
    const rows = checked(
      await supabaseAdmin()
        .from('push_messages')
        .upsert(
          deviceIds.map((deviceId) => ({ order_id: orderId, device_id: deviceId, event })),
          { onConflict: 'order_id,device_id,event', ignoreDuplicates: true },
        )
        .select('device_id'),
    ) as { device_id: number }[];
    return rows.map((row) => row.device_id);
  },
  async ticket(orderId, event, deviceId, result) {
    checked(
      await supabaseAdmin()
        .from('push_messages')
        .update({ status: result.status, ticket_id: result.ticketId, error: result.error?.slice(0, 500) ?? null })
        .eq('order_id', orderId)
        .eq('device_id', deviceId)
        .eq('event', event),
    );
  },
  async removeDevice(deviceId) {
    checked(await supabaseAdmin().from('push_devices').delete().eq('id', deviceId));
  },
  async dueReceipts(sentBefore, limit) {
    const rows = checked(
      await supabaseAdmin()
        .from('push_messages')
        .select('id, ticket_id, device_id, created_at')
        .eq('status', 'sent')
        .is('receipt_checked_at', null)
        .not('ticket_id', 'is', null)
        .lt('created_at', utc(sentBefore))
        .order('created_at', { ascending: true })
        .limit(limit),
    ) as { id: number; ticket_id: string; device_id: number; created_at: string }[];
    return rows.map((row) => ({ id: row.id, ticketId: row.ticket_id, deviceId: row.device_id, createdAt: fromUtc(row.created_at) }));
  },
  async receipt(messageId, result) {
    checked(
      await supabaseAdmin()
        .from('push_messages')
        .update({
          ...(result.status && { status: result.status }),
          ...(result.error !== null && { error: result.error.slice(0, 500) }),
          receipt_checked_at: utc(new Date()),
        })
        .eq('id', messageId),
    );
  },
};

/** The live dependencies; the unit tests replace them. */
export const pushDeps: { client: (config: PushConfig) => Promise<PushClient>; store: PushStore } = {
  client: expoClient,
  store: supabasePushStore,
};

const NOT_REGISTERED = 'DeviceNotRegistered';

/** Why Expo refused a push or a receipt, for the record (tokens masked). */
function refusal(answer: { message?: string; details?: { error?: string } } | undefined): string {
  if (!answer) return 'Expo sent no ticket for this push.';
  const code = answer.details?.error;
  return withoutTokens(`${code ? `${code}: ` : ''}${answer.message ?? 'refused'}`).slice(0, 500);
}

export type PushOutcome =
  | { status: 'off' }
  | { status: 'skipped'; reason: string }
  | { status: 'sent'; sent: number; failed: number; removed: number }
  | { status: 'error'; error: string };

/**
 * Pushes one of an order's events to its devices: each device once (the claim), the rest already had it.
 * Never throws: whatever happens is recorded on push_messages and logged.
 */
export async function sendOrderPush(rawOrderId: number | string, event: PushEvent): Promise<PushOutcome> {
  const config = pushConfig();
  if (!config) return { status: 'off' };
  const orderId = Number(rawOrderId);
  if (!Number.isSafeInteger(orderId) || orderId <= 0) return { status: 'skipped', reason: 'No such order.' };
  const { store } = pushDeps;
  try {
    const order = await store.order(orderId);
    if (!order) return { status: 'skipped', reason: 'No such order.' };
    const recipients = await store.recipients(order);
    if (recipients.length === 0) return { status: 'skipped', reason: 'No device follows this order.' };
    const claimed = new Set(
      await store.claim(
        orderId,
        event,
        recipients.map((recipient) => recipient.deviceId),
      ),
    );
    const targets = recipients.filter((recipient) => claimed.has(recipient.deviceId));
    if (targets.length === 0) return { status: 'skipped', reason: 'Sent already.' };

    const body = pushText(event, order);
    const messages = targets.map((target) => pushMessage(target.token, body, orderId, target.guest));
    let tickets: PushTicket[];
    try {
      tickets = await (await pushDeps.client(config)).send(messages);
    } catch (error) {
      const reason = withoutTokens(`The push service refused the send: ${error instanceof Error ? error.message : String(error)}`).slice(0, 500);
      console.error(`Push: order ${orderId} ${event} was not sent: ${reason}`);
      for (const target of targets) await store.ticket(orderId, event, target.deviceId, { status: 'failed', ticketId: null, error: reason });
      return { status: 'sent', sent: 0, failed: targets.length, removed: 0 };
    }

    let sent = 0;
    let failed = 0;
    let removed = 0;
    for (const [index, target] of targets.entries()) {
      const ticket = tickets[index];
      if (ticket?.status === 'ok') {
        sent += 1;
        await store.ticket(orderId, event, target.deviceId, { status: 'sent', ticketId: ticket.id, error: null });
        continue;
      }
      failed += 1;
      if (ticket?.details?.error === NOT_REGISTERED) {
        removed += 1;
        await store.removeDevice(target.deviceId);
        console.info(`Push: ${maskedPushToken(target.token)} is no longer registered with Expo: removed.`);
        continue;
      }
      const error = refusal(ticket);
      console.error(`Push: order ${orderId} ${event} to ${maskedPushToken(target.token)} refused: ${error}`);
      await store.ticket(orderId, event, target.deviceId, { status: 'failed', ticketId: null, error });
    }
    console.info(`Push: order ${orderId} ${event}: ${sent} sent${failed > 0 ? `, ${failed} refused` : ''}.`);
    return { status: 'sent', sent, failed, removed };
  } catch (error) {
    const reason = withoutTokens(error instanceof Error ? error.message : String(error));
    console.error(`Push: order ${orderId} ${event} was not sent: ${reason}`);
    return { status: 'error', error: reason };
  }
}

/**
 * Pushes an order's events after the answer, in this order (online orders: placed, then confirmed).
 * Nothing when push isn't set up. Outside a request (a script, a unit test) the sends just run.
 */
export function queueOrderPush(orderId: number | string, events: PushEvent[]): void {
  if (events.length === 0 || !pushEnabled()) return;
  const run = async () => {
    for (const event of events) await sendOrderPush(orderId, event);
  };
  try {
    after(run);
  } catch {
    void run();
  }
}

/** Expo keeps a receipt about a day; it is read once at least this old. */
export const RECEIPT_DELAY_MS = 15 * 60 * 1000;
export const RECEIPT_KEPT_MS = 24 * 60 * 60 * 1000;

export interface ReceiptsOutcome {
  checked: number;
  delivered: number;
  failed: number;
  removed: number;
  waiting: number;
}

/**
 * Reads Expo's receipts for the pushes sent at least 15 minutes ago: delivered, or why not; a phone that
 * is no longer registered (DeviceNotRegistered) is removed, with its subscriptions and messages.
 */
export async function checkPushReceipts(now = new Date(), limit = 1000): Promise<ReceiptsOutcome | null> {
  const config = pushConfig();
  if (!config) return null;
  const { store } = pushDeps;
  const due = await store.dueReceipts(new Date(now.getTime() - RECEIPT_DELAY_MS), limit);
  const outcome: ReceiptsOutcome = { checked: 0, delivered: 0, failed: 0, removed: 0, waiting: 0 };
  if (due.length === 0) return outcome;
  const receipts = await (await pushDeps.client(config)).receipts(due.map((row) => row.ticketId));
  const gone = new Set<number>();
  for (const row of due) {
    if (gone.has(row.deviceId)) continue;
    const receipt = receipts[row.ticketId];
    if (!receipt) {
      // Not ready yet, or past the day Expo keeps it: the latter is closed as unknown.
      if (now.getTime() - row.createdAt.getTime() > RECEIPT_KEPT_MS) {
        outcome.checked += 1;
        await store.receipt(row.id, { status: null, error: 'Expo kept no receipt for this push.' });
      } else outcome.waiting += 1;
      continue;
    }
    outcome.checked += 1;
    if (receipt.status === 'ok') {
      outcome.delivered += 1;
      await store.receipt(row.id, { status: 'delivered', error: null });
    } else if (receipt.details?.error === NOT_REGISTERED) {
      outcome.removed += 1;
      gone.add(row.deviceId);
      await store.removeDevice(row.deviceId);
      console.info(`Push: device ${row.deviceId} is no longer registered with Expo: removed.`);
    } else {
      outcome.failed += 1;
      await store.receipt(row.id, { status: 'failed', error: refusal(receipt) });
    }
  }
  return outcome;
}

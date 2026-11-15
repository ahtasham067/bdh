import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { formatCurrency } from '@/lib/currency';
import { normalizePakistaniMobile } from '@/lib/phone';
import { STORE_CONTACT } from '@/lib/store-contact';
import { supabaseAdmin } from '@/lib/server/supabase';

// WhatsApp order confirmation (added after the port), on Meta's WhatsApp Cloud API. After a customer's
// or a guest's order (never staff's phone orders), app/api/orders/route.ts calls
// sendOrderConfirmation() after answering: an approved template message ("utility") to the order's
// phone number with the order number and total, and two quick-reply buttons, Confirm and Cancel. Each
// button carries a payload "confirm:<order id>:<mac>" signed with a key derived from the app secret, so
// nobody can make one up. The customer's tap comes back to app/api/whatsapp/webhook, signed by Meta
// (X-Hub-Signature-256): Confirm turns the pending order into Approved, Cancel marks it declined for
// the shop to call; either way the customer gets a short reply. Only the order's own number counts.
//
// Server-only settings (all four needed, or nothing is sent and orders stay Pending for the admin):
// WHATSAPP_TOKEN (a permanent System User token), WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_APP_SECRET (the
// Meta app's secret, for signatures) and WHATSAPP_VERIFY_TOKEN (any string, for the webhook's set-up
// check). WHATSAPP_TEMPLATE_NAME / WHATSAPP_TEMPLATE_LANG name the approved template;
// WHATSAPP_API_BASE points the test stack at a mock.

/** Meta's Graph API version for the messages endpoint. */
const GRAPH_API_VERSION = 'v26.0';

/** The largest webhook body read (Meta's are a few KB). */
export const MAX_WEBHOOK_BYTES = 256 * 1024;

export interface WhatsAppConfig {
  token: string;
  phoneNumberId: string;
  appSecret: string;
  verifyToken: string;
  templateName: string;
  templateLanguage: string;
  apiBase: string;
}

const env = (name: string) => process.env[name]?.trim() || '';

/** The settings, or null when WhatsApp confirmation isn't set up. */
export function whatsappConfig(): WhatsAppConfig | null {
  const config = {
    token: env('WHATSAPP_TOKEN'),
    phoneNumberId: env('WHATSAPP_PHONE_NUMBER_ID'),
    appSecret: env('WHATSAPP_APP_SECRET'),
    verifyToken: env('WHATSAPP_VERIFY_TOKEN'),
    templateName: env('WHATSAPP_TEMPLATE_NAME') || 'order_confirmation',
    templateLanguage: env('WHATSAPP_TEMPLATE_LANG') || 'en',
    apiBase: (env('WHATSAPP_API_BASE') || 'https://graph.facebook.com').replace(/\/+$/, ''),
  };
  return config.token && config.phoneNumberId && config.appSecret && config.verifyToken ? config : null;
}

export const whatsappEnabled = () => whatsappConfig() !== null;

/** A Pakistani mobile as WhatsApp's id for it: 0300 1234567 → 923001234567; null for anything else. */
export function whatsappNumber(phone: unknown): string | null {
  const mobile = normalizePakistaniMobile(phone);
  return mobile ? `92${mobile.slice(1)}` : null;
}

export type ConfirmationAction = 'confirm' | 'cancel';

/** The key the buttons' payloads are signed with: derived from the app secret, used for nothing else. */
const payloadKey = (secret: string) => createHmac('sha256', secret).update('bdh-whatsapp-order-confirmation').digest();

const payloadMac = (secret: string, action: ConfirmationAction, orderId: string) =>
  createHmac('sha256', payloadKey(secret)).update(`${action}:${orderId}`).digest('base64url').slice(0, 22);

/** A button's payload: "confirm:42:<mac>". */
export function confirmationPayload(secret: string, action: ConfirmationAction, orderId: number | string): string {
  return `${action}:${orderId}:${payloadMac(secret, action, String(orderId))}`;
}

/** Whether two strings are equal, in a time that doesn't tell how much of them matched. */
export const sameText = (a: string, b: string) => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

/** The action and order of a button's payload, when this shop signed it; null otherwise. */
export function readConfirmationPayload(secret: string, payload: unknown): { action: ConfirmationAction; orderId: number } | null {
  if (typeof payload !== 'string' || payload.length > 100) return null;
  const match = /^(confirm|cancel):([1-9]\d{0,11}):([A-Za-z0-9_-]{22})$/.exec(payload);
  if (!match) return null;
  const action = match[1] as ConfirmationAction;
  return sameText(payloadMac(secret, action, match[2]), match[3]) ? { action, orderId: Number(match[2]) } : null;
}

/** Whether a webhook body carries Meta's signature with the app secret (X-Hub-Signature-256). */
export function validSignature(secret: string, rawBody: string, header: string | null): boolean {
  if (!header || !header.startsWith('sha256=')) return false;
  return sameText(createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex'), header.slice('sha256='.length).toLowerCase());
}

export interface ConfirmationOrder {
  id: number;
  name: string;
  total: number;
  to: string;
}

/**
 * The template message for an order. The template (approved in WhatsApp Manager, category Utility)
 * has three body variables, {{1}} the customer's name, {{2}} the order number, {{3}} the total, and
 * two quick-reply buttons, Confirm and Cancel, in that order.
 */
export function confirmationMessage(config: Pick<WhatsAppConfig, 'appSecret' | 'templateName' | 'templateLanguage'>, order: ConfirmationOrder) {
  const button = (index: number, action: ConfirmationAction) => ({
    type: 'button',
    sub_type: 'quick_reply',
    index: String(index),
    parameters: [{ type: 'payload', payload: confirmationPayload(config.appSecret, action, order.id) }],
  });
  return {
    messaging_product: 'whatsapp',
    to: order.to,
    type: 'template',
    template: {
      name: config.templateName,
      language: { code: config.templateLanguage },
      components: [
        {
          type: 'body',
          parameters: [
            { type: 'text', text: order.name.slice(0, 60) || 'there' },
            { type: 'text', text: `#${order.id}` },
            { type: 'text', text: formatCurrency(order.total) },
          ],
        },
        button(0, 'confirm'),
        button(1, 'cancel'),
      ],
    },
  };
}

/** The reply to a tap (inside WhatsApp's 24-hour window, so plain text is allowed). */
export function replyText(action: ConfirmationAction, orderId: number, changed: boolean): string {
  if (action === 'confirm') {
    return changed
      ? `Thank you! Your order #${orderId} is confirmed. We'll deliver it as planned.`
      : `Your order #${orderId} is already confirmed. Thank you!`;
  }
  return `Your order #${orderId} is on hold. We'll call you shortly; you can also call or WhatsApp us on ${STORE_CONTACT.phoneDisplay}.`;
}

async function sendMessage(config: WhatsAppConfig, body: unknown): Promise<{ id: string | null; error: string | null }> {
  // The token goes in a header, never in a logged address.
  const response = await fetch(`${config.apiBase}/${GRAPH_API_VERSION}/${encodeURIComponent(config.phoneNumberId)}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.token}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  const data = (await response.json().catch(() => null)) as { messages?: { id?: unknown }[] } | null;
  if (!response.ok) return { id: null, error: `${response.status} ${JSON.stringify(data).slice(0, 300)}` };
  const id = data?.messages?.[0]?.id;
  return { id: typeof id === 'string' ? id.slice(0, 200) : null, error: null };
}

interface OrderRow {
  id: number;
  status: string;
  total: number | string;
  whatsapp_status: string | null;
  users: { name: string | null; phone_number: string | null } | null;
  shipping_addresses: { id: number; name: string | null; phone: string | null }[];
}

async function loadOrder(orderId: number): Promise<OrderRow | null> {
  const { data, error } = await supabaseAdmin()
    .from('orders')
    .select('id, status, total, whatsapp_status, users(name, phone_number), shipping_addresses(id, name, phone)')
    .eq('id', orderId)
    .limit(1);
  if (error) throw new Error(`${error.code} ${error.message}`);
  return (data?.[0] as unknown as OrderRow | undefined) ?? null;
}

/** The order's contact: the shipping address it was placed with, else the customer's account. */
function contactOf(order: OrderRow): { name: string; to: string | null } {
  const address = [...order.shipping_addresses].sort((a, b) => a.id - b.id)[0];
  return {
    name: (address?.name ?? order.users?.name ?? '').trim(),
    to: whatsappNumber(address?.phone) ?? whatsappNumber(order.users?.phone_number),
  };
}

async function markOrder(orderId: number, columns: Record<string, string | null>): Promise<void> {
  const { error } = await supabaseAdmin().from('orders').update(columns).eq('id', orderId);
  if (error) throw new Error(`${error.code} ${error.message}`);
}

/**
 * Asks the customer of order `orderId` to confirm it on WhatsApp. Nothing when WhatsApp isn't set up,
 * or the order isn't pending, or a message went out already; a failure is recorded on the order
 * (whatsapp_status 'failed') and logged, never thrown: the order is placed either way.
 */
export async function sendOrderConfirmation(orderId: number | string): Promise<void> {
  const config = whatsappConfig();
  const id = Number(orderId);
  if (!config || !Number.isSafeInteger(id)) return;
  try {
    const order = await loadOrder(id);
    if (!order || order.status !== 'pending' || order.whatsapp_status) return;
    const contact = contactOf(order);
    if (!contact.to) {
      await markOrder(id, { whatsapp_status: 'failed' });
      return;
    }
    const sent = await sendMessage(config, confirmationMessage(config, { id, name: contact.name, total: Number(order.total), to: contact.to }));
    if (sent.error) console.error(`WhatsApp: the confirmation of order ${id} was refused:`, sent.error);
    await markOrder(id, { whatsapp_status: sent.error ? 'failed' : 'sent', whatsapp_message_id: sent.id });
  } catch (error) {
    console.error(`WhatsApp: the confirmation of order ${id} was not sent:`, error);
    await markOrder(id, { whatsapp_status: 'failed' }).catch(() => undefined);
  }
}

/** A customer's tap, as read from the webhook. */
export interface WhatsAppAnswer {
  action: ConfirmationAction;
  orderId: number;
  from: string;
}

/** The button taps in a webhook body this shop signed (anything else in it is ignored). */
export function answersIn(secret: string, body: unknown): WhatsAppAnswer[] {
  const answers: WhatsAppAnswer[] = [];
  const entries = (body as { entry?: unknown })?.entry;
  for (const entry of Array.isArray(entries) ? entries.slice(0, 50) : []) {
    const changes = (entry as { changes?: unknown })?.changes;
    for (const change of Array.isArray(changes) ? changes.slice(0, 50) : []) {
      const messages = (change as { value?: { messages?: unknown } })?.value?.messages;
      for (const message of Array.isArray(messages) ? messages.slice(0, 50) : []) {
        const item = message as { from?: unknown; type?: unknown; button?: { payload?: unknown }; interactive?: { button_reply?: { id?: unknown } } };
        const payload = item.type === 'button' ? item.button?.payload : item.type === 'interactive' ? item.interactive?.button_reply?.id : null;
        const read = readConfirmationPayload(secret, payload);
        if (read && typeof item.from === 'string' && /^\d{6,15}$/.test(item.from)) answers.push({ ...read, from: item.from });
      }
    }
  }
  return answers;
}

/**
 * Applies a tap: Confirm approves a pending order, Cancel marks it declined (it stays pending for the
 * shop to call). Only from the order's own number; a repeat changes nothing. The reply to send, or null.
 */
export async function applyAnswer(answer: WhatsAppAnswer): Promise<{ to: string; text: string } | null> {
  const order = await loadOrder(answer.orderId);
  if (!order || contactOf(order).to !== answer.from) return null;
  const now = new Date().toISOString();
  if (answer.action === 'confirm') {
    const { data, error } = await supabaseAdmin()
      .from('orders')
      .update({ status: 'approved', whatsapp_status: 'confirmed', whatsapp_confirmed_at: now, updated_at: now })
      .eq('id', answer.orderId)
      .eq('status', 'pending')
      .select('id');
    if (error) throw new Error(`${error.code} ${error.message}`);
    const changed = (data ?? []).length > 0;
    // A repeat tap, or an order the shop approved already: said once more; anything else: nothing.
    if (!changed && order.whatsapp_status !== 'confirmed' && order.status !== 'approved') return null;
    return { to: answer.from, text: replyText('confirm', answer.orderId, changed) };
  }
  if (order.status !== 'pending' || order.whatsapp_status === 'declined') return null;
  await markOrder(answer.orderId, { whatsapp_status: 'declined', updated_at: now });
  return { to: answer.from, text: replyText('cancel', answer.orderId, true) };
}

/** Sends the replies to taps (best effort: a failure is only logged). */
export async function sendReplies(replies: { to: string; text: string }[]): Promise<void> {
  const config = whatsappConfig();
  if (!config) return;
  for (const reply of replies) {
    try {
      const sent = await sendMessage(config, { messaging_product: 'whatsapp', to: reply.to, type: 'text', text: { body: reply.text } });
      if (sent.error) console.error('WhatsApp: a reply was refused:', sent.error);
    } catch (error) {
      console.error('WhatsApp: a reply was not sent:', error);
    }
  }
}

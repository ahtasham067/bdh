import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { formatCurrency } from '@/lib/currency';
import { normalizePakistaniMobile } from '@/lib/phone';
import { STORE_CONTACT } from '@/lib/store-contact';
import { supabaseAdmin } from '@/lib/server/supabase';

// WhatsApp order confirmation (added after the port), on Meta's WhatsApp Cloud API. After a customer's
// or a guest's order (never staff's phone orders), app/api/orders/route.ts calls
// sendOrderConfirmation() after answering: an approved template message ("utility") to the order's
// phone number with the order number, the delivery charge and the total, and two quick-reply buttons,
// Confirm and Cancel; for an order whose delivery charge the shop still sets, once it is set. Each
// button carries a payload "confirm:<order id>:<mac>" signed with a key derived from the app secret, so
// nobody can make one up. The customer's tap comes back to app/api/whatsapp/webhook, signed by Meta
// (X-Hub-Signature-256): Confirm turns the pending order into Approved, Cancel marks it declined for
// the shop to call; either way the customer gets a short reply. Only the order's own number counts.
//
// Server-only settings. Sending needs WHATSAPP_TOKEN (a permanent System User token),
// WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_APP_SECRET (the Meta app's secret: Meta signs its webhooks with
// it, and the buttons' payloads are signed with a key derived from it); without all three nothing is
// sent, orders stay Pending for the admin, and the server log says so once. WHATSAPP_VERIFY_TOKEN (any
// string) is only for the webhook's set-up check. WHATSAPP_TEMPLATE_NAME / WHATSAPP_TEMPLATE_LANG name
// the approved template (the language code exactly as WhatsApp Manager shows it: en, en_US…);
// WHATSAPP_API_VERSION the Graph API version; WHATSAPP_API_BASE points the test stack at a mock.
//
// Every send is recorded on the order (whatsapp_status, whatsapp_error, whatsapp_attempts,
// whatsapp_last_attempt_at) and logged without the token or the full number; a refusal Meta may lift
// (rate limits, its own outages, a network error) is tried again, up to 3 times. Meta's later delivery
// reports (status webhooks: delivered, read, failed) land in whatsapp_delivery, and a failure in
// whatsapp_status 'failed' with its reason, so the admin sees it and can send again.

/** Meta's Graph API version for the messages endpoint, unless WHATSAPP_API_VERSION names another (vNN.N). */
export const DEFAULT_GRAPH_API_VERSION = 'v26.0';

/** The settings sending needs; WHATSAPP_VERIFY_TOKEN is for the webhook's set-up check only. */
const SEND_SETTINGS = ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_APP_SECRET'] as const;

/** Tries per confirmation, and the waits between them (ms), when Meta's refusal may pass. */
export const SEND_ATTEMPTS = 3;
const RETRY_DELAYS = [1000, 3000];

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
  apiVersion: string;
}

const env = (name: string) => process.env[name]?.trim() || '';

let reported = false;

/** Said once per server instance: why no confirmation goes out (names only, never values). */
function reportMissing(missing: string[]): void {
  if (reported) return;
  reported = true;
  const partly = missing.length < SEND_SETTINGS.length || env('WHATSAPP_VERIFY_TOKEN') !== '';
  if (partly) console.warn(`WhatsApp: order confirmations are off: ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} not set.`);
  else console.info(`WhatsApp: order confirmations are off (${SEND_SETTINGS.join(', ')} are not set).`);
}

/** The settings, or null when WhatsApp confirmation isn't set up. */
export function whatsappConfig(): WhatsAppConfig | null {
  const version = env('WHATSAPP_API_VERSION');
  const config = {
    token: env('WHATSAPP_TOKEN'),
    phoneNumberId: env('WHATSAPP_PHONE_NUMBER_ID'),
    appSecret: env('WHATSAPP_APP_SECRET'),
    verifyToken: env('WHATSAPP_VERIFY_TOKEN'),
    templateName: env('WHATSAPP_TEMPLATE_NAME') || 'order_confirmation',
    templateLanguage: env('WHATSAPP_TEMPLATE_LANG') || 'en',
    apiBase: (env('WHATSAPP_API_BASE') || 'https://graph.facebook.com').replace(/\/+$/, ''),
    apiVersion: /^v\d{1,3}\.\d{1,2}$/.test(version) ? version : DEFAULT_GRAPH_API_VERSION,
  };
  const missing = SEND_SETTINGS.filter((name) => env(name) === '');
  if (missing.length === 0) return config;
  reportMissing(missing);
  return null;
}

export const whatsappEnabled = () => whatsappConfig() !== null;

/** A number for the logs: 923001234567 → 92300****567. */
export function maskedNumber(to: string): string {
  return to.length > 8 ? `${to.slice(0, 5)}${'*'.repeat(to.length - 8)}${to.slice(-3)}` : '****';
}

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
  deliveryCharges: number;
  total: number;
  to: string;
  /** Collected from the shop (added with courier delivery): the charge variable says so instead of "Free". */
  pickup?: boolean;
}

/** The template's body variables and quick replies (docs/WHATSAPP.md has the exact template). */
export const TEMPLATE_SHAPE = { bodyVariables: 4, quickReplies: 2 } as const;

/**
 * The template message for an order. The template (approved in WhatsApp Manager, category Utility)
 * has four body variables, {{1}} the customer's name, {{2}} the order number, {{3}} the delivery
 * charge ("Free" or the amount), {{4}} the total, and two quick-reply buttons, Confirm and Cancel, in
 * that order.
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
            { type: 'text', text: order.pickup ? 'Pickup from our shop' : order.deliveryCharges > 0 ? formatCurrency(order.deliveryCharges) : 'Free' },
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
    return changed ? `Thank you! Your order #${orderId} is confirmed. We'll deliver it as planned.` : `Your order #${orderId} is already confirmed. Thank you!`;
  }
  return `Your order #${orderId} is on hold. We'll call you shortly; you can also call or WhatsApp us on ${STORE_CONTACT.phoneDisplay}.`;
}

/** Why a message didn't go out, for the order (`message`) and whether trying again may help. */
export interface SendFailure {
  status: number | null;
  code: number | null;
  message: string;
  retryable: boolean;
}

/**
 * Meta's error codes worth another try: its own throttling and outages
 * (developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes). Anything else (a template
 * not approved or in another language, a bad token, a number that isn't on WhatsApp) fails the same way
 * again until someone fixes it.
 */
const RETRYABLE_CODES = new Set([1, 2, 4, 17, 341, 80007, 130429, 131000, 131016, 131056]);

const oneLine = (text: unknown) => (typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '');

/** Meta's error answer as a failure: "Meta error 132001: Template name does not exist in the translation …". */
export function graphFailure(status: number, body: unknown): SendFailure {
  const error = (body as { error?: Record<string, unknown> } | null)?.error ?? {};
  const code = typeof error.code === 'number' ? error.code : null;
  const subcode = typeof error.error_subcode === 'number' ? error.error_subcode : null;
  const details = oneLine((error.error_data as { details?: unknown } | undefined)?.details);
  const said = [oneLine(error.message), details].filter(Boolean).join(' ');
  const label = code === null ? `Meta answered ${status}` : `Meta error ${code}${subcode === null ? '' : `/${subcode}`}`;
  const trace = oneLine(error.fbtrace_id);
  return {
    status,
    code,
    message: `${label}: ${said || 'no reason given'}${trace ? ` (trace ${trace})` : ''}`.slice(0, 500),
    retryable: status >= 500 || status === 429 || (code !== null && RETRYABLE_CODES.has(code)),
  };
}

type SendResult = { id: string | null; failure: null } | { id: null; failure: SendFailure };

async function sendMessage(config: WhatsAppConfig, body: unknown): Promise<SendResult> {
  let response: Response;
  try {
    // The token goes in a header, never in a logged address.
    response = await fetch(`${config.apiBase}/${config.apiVersion}/${encodeURIComponent(config.phoneNumberId)}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.token}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    const reason = timedOut ? 'Meta did not answer within 8 seconds' : `Could not reach Meta (${error instanceof Error ? error.message : String(error)})`;
    return { id: null, failure: { status: null, code: null, message: reason.slice(0, 500), retryable: true } };
  }
  const data = (await response.json().catch(() => null)) as { messages?: { id?: unknown }[] } | null;
  if (!response.ok) return { id: null, failure: graphFailure(response.status, data) };
  const id = data?.messages?.[0]?.id;
  return { id: typeof id === 'string' ? id.slice(0, 200) : null, failure: null };
}

/** Waits between tries; tests replace it so they don't wait. */
export const retryTiming = { wait: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)) };

interface OrderRow {
  id: number;
  status: string;
  total: number | string;
  whatsapp_status: string | null;
  whatsapp_attempts: number | null;
  delivery_charges: string | number;
  delivery_charge_pending: boolean | null;
  delivery_type?: string | null;
  users: { name: string | null; phone_number: string | null } | null;
  shipping_addresses: { id: number; name: string | null; phone: string | null }[];
}

async function loadOrder(orderId: number): Promise<OrderRow | null> {
  const { data, error } = await supabaseAdmin()
    .from('orders')
    .select(
      'id, status, total, delivery_charges, delivery_charge_pending, delivery_type, whatsapp_status, whatsapp_attempts, users(name, phone_number), shipping_addresses(id, name, phone)',
    )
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

async function markOrder(orderId: number, columns: Record<string, string | number | null>): Promise<void> {
  const { error } = await supabaseAdmin().from('orders').update(columns).eq('id', orderId);
  if (error) throw new Error(`${error.code} ${error.message}`);
}

/** What became of a confirmation: sent, failed (with the reason stored on the order), or not tried (why). */
export type ConfirmationResult =
  | { status: 'sent'; messageId: string | null; attempts: number }
  | { status: 'failed'; error: string; attempts: number }
  | { status: 'skipped'; reason: string };

/** The WhatsApp states the admin may send again from: sent (no answer yet) or failed. */
const RESENDABLE = new Set<string | null>([null, 'sent', 'failed']);

/**
 * Asks the customer of order `orderId` to confirm it on WhatsApp. Nothing when WhatsApp isn't set up,
 * or the order isn't pending, or a message went out already (unless `resend`: the admin's "Resend
 * confirmation", never after the customer answered). Every try is counted on the order; a failure is
 * recorded there with its reason (whatsapp_status 'failed', whatsapp_error) and logged, never thrown:
 * the order is placed either way.
 */
export async function sendOrderConfirmation(orderId: number | string, { resend = false }: { resend?: boolean } = {}): Promise<ConfirmationResult> {
  const config = whatsappConfig();
  const id = Number(orderId);
  if (!config) return { status: 'skipped', reason: "WhatsApp isn't set up on this site." };
  if (!Number.isSafeInteger(id)) return { status: 'skipped', reason: 'No such order.' };
  let attempts = 0;
  try {
    const order = await loadOrder(id);
    if (!order) return { status: 'skipped', reason: 'No such order.' };
    if (order.status !== 'pending') return { status: 'skipped', reason: 'Only a pending order is confirmed on WhatsApp.' };
    // Outside the delivery area: the customer confirms the final bill, once the shop has set the charge.
    if (order.delivery_charge_pending) {
      return { status: 'skipped', reason: 'The delivery charge is still to be set: the confirmation goes out once it is.' };
    }
    if (resend ? !RESENDABLE.has(order.whatsapp_status) : order.whatsapp_status !== null) {
      return { status: 'skipped', reason: resend ? 'The customer has already answered on WhatsApp.' : 'A confirmation was sent already.' };
    }
    attempts = order.whatsapp_attempts ?? 0;
    const contact = contactOf(order);
    if (!contact.to) {
      const error = "The order's phone number isn't a Pakistani mobile number, so WhatsApp can't reach it.";
      console.error(`WhatsApp: order ${id} confirmation not sent: ${error}`);
      attempts += 1;
      await markOrder(id, {
        whatsapp_status: 'failed',
        whatsapp_error: error,
        whatsapp_attempts: attempts,
        whatsapp_last_attempt_at: new Date().toISOString(),
      });
      return { status: 'failed', error, attempts };
    }
    const message = confirmationMessage(config, {
      id,
      name: contact.name,
      deliveryCharges: Number(order.delivery_charges),
      pickup: order.delivery_type === 'pickup',
      total: Number(order.total),
      to: contact.to,
    });
    let failure: SendFailure | null = null;
    for (let attempt = 1; attempt <= SEND_ATTEMPTS; attempt += 1) {
      if (attempt > 1) await retryTiming.wait(RETRY_DELAYS[attempt - 2] ?? 3000);
      attempts += 1;
      const sent = await sendMessage(config, message);
      await markOrder(id, { whatsapp_attempts: attempts, whatsapp_last_attempt_at: new Date().toISOString() });
      if (!sent.failure) {
        console.info(`WhatsApp: order ${id} confirmation sent to ${maskedNumber(contact.to)} (message ${sent.id ?? 'without an id'}, try ${attempt}).`);
        await markOrder(id, { whatsapp_status: 'sent', whatsapp_message_id: sent.id, whatsapp_error: null, whatsapp_delivery: 'sent' });
        return { status: 'sent', messageId: sent.id, attempts };
      }
      failure = sent.failure;
      console.error(
        `WhatsApp: order ${id} confirmation to ${maskedNumber(contact.to)} refused (try ${attempt} of ${SEND_ATTEMPTS}, template ${config.templateName}/${config.templateLanguage}): ${failure.message}`,
      );
      if (!failure.retryable) break;
    }
    const error = failure?.message ?? 'The message was not sent.';
    await markOrder(id, { whatsapp_status: 'failed', whatsapp_error: error, whatsapp_delivery: null });
    return { status: 'failed', error, attempts };
  } catch (error) {
    console.error(`WhatsApp: the confirmation of order ${id} was not sent:`, error);
    const reason = `The confirmation could not be sent: ${error instanceof Error ? error.message : String(error)}`.slice(0, 500);
    await markOrder(id, { whatsapp_status: 'failed', whatsapp_error: reason }).catch(() => undefined);
    return { status: 'failed', error: reason, attempts };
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

/** Meta's later report on a message the shop sent (a status webhook). */
export interface WhatsAppStatus {
  messageId: string;
  status: 'sent' | 'delivered' | 'read' | 'failed';
  /** Why it failed, for the order. */
  error: string | null;
}

const REPORTED = new Set(['sent', 'delivered', 'read', 'failed']);

/** The delivery reports in a webhook body (`value.statuses`); anything else in it is ignored. */
export function statusesIn(body: unknown): WhatsAppStatus[] {
  const found: WhatsAppStatus[] = [];
  const entries = (body as { entry?: unknown })?.entry;
  for (const entry of Array.isArray(entries) ? entries.slice(0, 50) : []) {
    const changes = (entry as { changes?: unknown })?.changes;
    for (const change of Array.isArray(changes) ? changes.slice(0, 50) : []) {
      const statuses = (change as { value?: { statuses?: unknown } })?.value?.statuses;
      for (const item of Array.isArray(statuses) ? statuses.slice(0, 50) : []) {
        const report = item as { id?: unknown; status?: unknown; errors?: unknown };
        if (typeof report.id !== 'string' || report.id.length > 200 || typeof report.status !== 'string' || !REPORTED.has(report.status)) continue;
        const first = Array.isArray(report.errors) ? (report.errors[0] as Record<string, unknown> | undefined) : undefined;
        const error =
          report.status === 'failed'
            ? graphFailure(200, { error: { code: first?.code, message: first?.message ?? first?.title, error_data: first?.error_data } }).message.replace(
                /^Meta answered 200: /,
                'Meta: ',
              )
            : null;
        found.push({ messageId: report.id, status: report.status as WhatsAppStatus['status'], error });
      }
    }
  }
  return found;
}

/**
 * Records a delivery report on the order its message belongs to: delivered and read only move forward;
 * failed marks the confirmation failed with Meta's reason (unless the customer answered already).
 */
export async function applyStatus(report: WhatsAppStatus): Promise<void> {
  const orders = () => supabaseAdmin().from('orders');
  if (report.status === 'sent') return;
  if (report.status === 'failed') {
    const { data, error } = await orders()
      .update({ whatsapp_delivery: 'failed', whatsapp_status: 'failed', whatsapp_error: report.error })
      .eq('whatsapp_message_id', report.messageId)
      .eq('whatsapp_status', 'sent')
      .select('id');
    if (error) throw new Error(`${error.code} ${error.message}`);
    for (const row of data ?? []) console.error(`WhatsApp: order ${row.id} confirmation was not delivered: ${report.error}`);
    return;
  }
  const earlier =
    report.status === 'delivered' ? 'whatsapp_delivery.is.null,whatsapp_delivery.eq.sent' : 'whatsapp_delivery.is.null,whatsapp_delivery.in.(sent,delivered)';
  const { error } = await orders().update({ whatsapp_delivery: report.status }).eq('whatsapp_message_id', report.messageId).or(earlier);
  if (error) throw new Error(`${error.code} ${error.message}`);
}

/**
 * Applies a tap: Confirm approves a pending order, Cancel marks it declined (it stays pending for the
 * shop to call). Only from the order's own number; a repeat changes nothing. The reply to send, or null;
 * `approved` when this tap made the order Approved (it is then booked with the courier).
 */
export async function applyAnswer(answer: WhatsAppAnswer): Promise<{ to: string; text: string; approved?: boolean } | null> {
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
    return { to: answer.from, text: replyText('confirm', answer.orderId, changed), ...(changed && { approved: true }) };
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
      if (sent.failure) console.error(`WhatsApp: a reply to ${maskedNumber(reply.to)} was refused: ${sent.failure.message}`);
    } catch (error) {
      console.error('WhatsApp: a reply was not sent:', error);
    }
  }
}

// --- Set-up check (admin Settings) ----------------------------------------------------------------
// What the admin's Settings shows about WhatsApp: which settings are missing (names only), the shop's
// number as Meta sees it, and, with WHATSAPP_BUSINESS_ACCOUNT_ID, whether the template is approved in
// the configured language with the variables and buttons the code sends (TEMPLATE_SHAPE). Fields as
// Meta's Graph reference documents them (phone number node; WABA message_templates edge).

export interface TemplateCheck {
  found: boolean;
  status: string | null;
  language: string;
  bodyVariables: number | null;
  quickReplies: number | null;
}

export interface WhatsAppHealth {
  /** Every setting sending needs is set. */
  configured: boolean;
  /** The settings not set (names only). */
  missing: string[];
  number: {
    displayPhoneNumber: string | null;
    verifiedName: string | null;
    status: string | null;
    qualityRating: string | null;
    codeVerification: string | null;
  } | null;
  template: TemplateCheck | null;
  /** What to fix, in words; empty when everything is ready. */
  problems: string[];
}

/** The positional variables ({{1}}, {{2}}…) a template body uses, each once. */
export function bodyVariableCount(text: unknown): number {
  if (typeof text !== 'string') return 0;
  return new Set([...text.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((match) => match[1])).size;
}

/** The template of `language` among Meta's answer (GET /{WABA}/message_templates?name=), checked. */
export function templateCheck(data: unknown, name: string, language: string): TemplateCheck {
  const list = (data as { data?: unknown } | null)?.data;
  const entry = (Array.isArray(list) ? list : []).find(
    (item) => (item as { name?: unknown }).name === name && (item as { language?: unknown }).language === language,
  ) as { status?: unknown; components?: unknown } | undefined;
  if (!entry) return { found: false, status: null, language, bodyVariables: null, quickReplies: null };
  const components = Array.isArray(entry.components) ? (entry.components as { type?: unknown; text?: unknown; buttons?: unknown }[]) : [];
  const body = components.find((component) => String(component.type).toUpperCase() === 'BODY');
  const buttons = components.find((component) => String(component.type).toUpperCase() === 'BUTTONS');
  const quickReplies = Array.isArray(buttons?.buttons)
    ? (buttons.buttons as { type?: unknown }[]).filter((button) => String(button.type).toUpperCase() === 'QUICK_REPLY').length
    : 0;
  return { found: true, status: typeof entry.status === 'string' ? entry.status : null, language, bodyVariables: bodyVariableCount(body?.text), quickReplies };
}

/** The problems a template check shows, in words. */
export function templateProblems(check: TemplateCheck, name: string): string[] {
  if (!check.found) return [`The template "${name}" was not found in the language "${check.language}". Create it in WhatsApp Manager (docs/WHATSAPP.md).`];
  const problems: string[] = [];
  if (check.status !== 'APPROVED') problems.push(`The template "${name}" is ${check.status ?? 'not approved'}: it must be APPROVED before it can be sent.`);
  if (check.bodyVariables !== TEMPLATE_SHAPE.bodyVariables) {
    problems.push(`The template's body has ${check.bodyVariables} variables; it needs ${TEMPLATE_SHAPE.bodyVariables} (name, order, delivery charge, total).`);
  }
  if (check.quickReplies !== TEMPLATE_SHAPE.quickReplies) {
    problems.push(`The template has ${check.quickReplies} quick-reply buttons; it needs ${TEMPLATE_SHAPE.quickReplies} (Confirm, then Cancel).`);
  }
  return problems;
}

async function graphGet(config: WhatsAppConfig, path: string): Promise<{ ok: boolean; data: unknown }> {
  try {
    const response = await fetch(`${config.apiBase}/${config.apiVersion}/${path}`, {
      headers: { Authorization: `Bearer ${config.token}` },
      signal: AbortSignal.timeout(8000),
    });
    return { ok: response.ok, data: await response.json().catch(() => null) };
  } catch (error) {
    return { ok: false, data: { error: { message: error instanceof Error ? error.message : String(error) } } };
  }
}

const graphMessage = (data: unknown) => {
  const error = (data as { error?: { message?: unknown; code?: unknown } } | null)?.error;
  return typeof error?.message === 'string' ? `${error.message}${error.code ? ` (code ${error.code})` : ''}` : 'no answer';
};

export async function whatsappHealth(): Promise<WhatsAppHealth> {
  const missing = [...SEND_SETTINGS, 'WHATSAPP_VERIFY_TOKEN'].filter((name) => env(name) === '');
  const config = whatsappConfig();
  const health: WhatsAppHealth = { configured: config !== null, missing, number: null, template: null, problems: [] };
  if (missing.length > 0) health.problems.push(`Not set in the server's environment: ${missing.join(', ')}.`);
  if (!config) return health;

  const number = await graphGet(
    config,
    `${encodeURIComponent(config.phoneNumberId)}?fields=display_phone_number,verified_name,status,quality_rating,code_verification_status`,
  );
  if (number.ok) {
    const data = number.data as Record<string, unknown>;
    const text = (key: string) => (typeof data?.[key] === 'string' ? (data[key] as string) : null);
    health.number = {
      displayPhoneNumber: text('display_phone_number'),
      verifiedName: text('verified_name'),
      status: text('status'),
      qualityRating: text('quality_rating'),
      codeVerification: text('code_verification_status'),
    };
    if (health.number.status && health.number.status !== 'CONNECTED')
      health.problems.push(`The number's status is ${health.number.status}: it must be CONNECTED to send.`);
  } else {
    health.problems.push(`Meta didn't answer for the number (WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_TOKEN): ${graphMessage(number.data)}.`);
  }

  const account = env('WHATSAPP_BUSINESS_ACCOUNT_ID');
  if (account) {
    const templates = await graphGet(config, `${encodeURIComponent(account)}/message_templates?name=${encodeURIComponent(config.templateName)}`);
    if (templates.ok) {
      health.template = templateCheck(templates.data, config.templateName, config.templateLanguage);
      health.problems.push(...templateProblems(health.template, config.templateName));
    } else {
      health.problems.push(`Meta didn't answer for the templates (WHATSAPP_BUSINESS_ACCOUNT_ID): ${graphMessage(templates.data)}.`);
    }
  }
  return health;
}

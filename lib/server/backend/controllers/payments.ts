import 'server-only';
import { randomBytes } from 'node:crypto';
import { MAX_PAYMENT_ATTEMPTS, onlineMethodOf, PAYMENT_RESULT_PATH, type PaymentStatus } from '@/lib/payments';
import { cronBackendAuthorized } from '@/lib/server/cron-auth';
import { methodOffered, paymentProvider, type PaymentProvider } from '@/lib/server/payments';
import { APP_PAYMENT_OPEN_PATH, APP_PAYMENT_RETURN_PATH, FROM_APP, sealForm } from '@/lib/server/payments/app';
import { NO_BROWSER, whenPaid } from '@/lib/server/payments/paid';
import {
  APP_PAYMENT_HEADER,
  CUSTOMER_IP_HEADER,
  PaymentProviderError,
  SITE_ORIGIN_HEADER,
  type PaymentNotice,
  type ProviderTransaction,
  type StatusContext,
} from '@/lib/server/payments/types';
import { rubyToI } from '@/lib/server/rails-compat/integer';
import { siteUrl } from '@/lib/site';
import { check, db } from '../data';
import { guestTokenMatches } from '../guest-token';
import { authorize, requireAdmin } from '../auth';
import { RecordNotFound, renderJson } from '../http';
import type { ActionContext } from '../router';

// Online payments (added after the port; docs/PAYMENTS.md). The order is created first (POST /orders,
// with payment_status pending_payment and its stock reserved); then:
//   POST /payments/start   { orderId, guestToken? }  a new attempt: the form for PayFast's hosted page (the
//                                                    mobile app: a link that opens it, payments/app.ts)
//   POST /payments/notify  { params }                PayFast's server-to-server notice (CHECKOUT_URL)
//   POST /payments/return  { params, guestToken? }   the customer back from PayFast (the result page)
//   POST /payments/app-return { params }             the app's customer back from PayFast, in a browser
//   POST /payments/status  { orderId, guestToken?, check? }  where the order's payment stands (check: PayFast
//                                                    is asked about an attempt still open first)
//   POST /payments/cancel  { orderId, guestToken? }  the customer gives up: the order is released
//   POST /payments/expire  (the cron; x-cron-secret) orders past their deadline are released
// An order is paid only once PayFast's own status API confirms the transaction, its basket, its full
// amount and its success, whichever of the notice or the return asks first; a return URL alone never
// pays anything. Only an order's customer (their session) or its guest (the token of their link) can
// start, read or cancel its payment; anyone else gets the same 404 as for an order that doesn't exist.
// A signed "not finished" code (001 pending, 002 time out, 79 to review) leaves the attempt open. At
// the deadline, an attempt nothing was heard about is looked up at PayFast by its basket before the
// order is released (a lost notice and a closed tab), and paid if PayFast confirms it in full.

interface PayableOrder {
  id: number;
  user_id: number | null;
  status: string;
  payment_method: string | null;
  payment_status: PaymentStatus | null;
  payment_expires_at: string | null;
  total: string | number;
  guest_token_hash: string | null;
  shipping_addresses: Array<{ email: string | null; phone: string | null }>;
}

interface PaymentRow {
  id: number;
  order_id: number;
  method: string;
  basket_id: string;
  amount: string | number;
  status: string;
  provider_code: string | null;
  created_at: string;
}

const ORDER_COLUMNS = 'id, user_id, status, payment_method, payment_status, payment_expires_at, total, guest_token_hash, shipping_addresses(email, phone)';
const PAYMENT_COLUMNS = 'id, order_id, method, basket_id, amount, status, provider_code, created_at';

const MESSAGES = {
  off: 'Online payment is not available right now. Please choose cash on delivery.',
  paid: 'This order is already paid.',
  closed: 'This order can no longer be paid online. Please place it again.',
  attempts: 'Too many payment attempts for this order. Please call or WhatsApp us, or place the order again with cash on delivery.',
  unavailable: 'PayFast could not be reached. Please try again in a minute, or choose cash on delivery.',
  methodOff: "This way to pay isn't offered right now. Please call or WhatsApp us, or place the order again with cash on delivery.",
} as const;

/** The wait for PayFast when an attempt is looked up (someone may be waiting on the answer). */
const LOOKUP_MS = 5_000;

/** A timestamp without time zone, stored in UTC, as a Date. */
const utc = (value: string) => new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value}Z`);
const utcNow = () => new Date().toISOString().replace('Z', '');

/** One line per payment event in the server's log: references and outcomes only, never keys or card data. */
function logEvent(entry: {
  orderId: number | null;
  reference?: string | null;
  source: string;
  outcome: string;
  providerRef?: string | null;
  detail?: string | null;
}) {
  console.info(JSON.stringify({ event: 'payment', ...entry, at: new Date().toISOString() }));
}

async function recordEvent(entry: {
  paymentId?: number | null;
  orderId: number | null;
  source: string;
  outcome: string;
  providerRef?: string | null;
  detail?: string | null;
  reference?: string | null;
}) {
  logEvent(entry);
  await db()
    .from('payment_events')
    .insert({
      payment_id: entry.paymentId ?? null,
      order_id: entry.orderId,
      source: entry.source,
      outcome: entry.outcome,
      provider_ref: entry.providerRef?.slice(0, 100) ?? null,
      detail: entry.detail?.slice(0, 200) ?? null,
    });
}

/** The body's `params` (a notice's fields) as URLSearchParams, strings only. */
function noticeParams(value: unknown): URLSearchParams {
  const params = new URLSearchParams();
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (typeof entry === 'string' && key.length <= 40 && entry.length <= 500) params.set(key, entry);
    }
  }
  return params;
}

async function loadOrder(id: number): Promise<PayableOrder | null> {
  const rows = check(await db().from('orders').select(ORDER_COLUMNS).eq('id', id).limit(1)) as PayableOrder[];
  return rows[0] ?? null;
}

/** The order, if the caller may pay it: its customer's session, or its guest's token. Else 404. */
async function payerOrder(ctx: ActionContext, orderId: unknown, guestToken: unknown): Promise<PayableOrder> {
  const id = rubyToI(orderId);
  const order = id > 0 ? await loadOrder(id) : null;
  if (!order || !order.payment_status) throw new RecordNotFound('order');
  if (order.user_id !== null) {
    const user = await ctx.auth.currentUser();
    if (user && user.id === order.user_id) return order;
  } else if (guestTokenMatches(guestToken, order.guest_token_hash)) {
    return order;
  }
  throw new RecordNotFound('order');
}

async function attemptsOf(orderId: number): Promise<PaymentRow[]> {
  return check(await db().from('payments').select(PAYMENT_COLUMNS).eq('order_id', orderId).order('id')) as PaymentRow[];
}

/** The customer's address the route handler passed on, for PayFast's status API; none from PayFast's own calls. */
function statusContext(ctx: ActionContext): StatusContext {
  return { customerIp: ctx.request.headers.get(CUSTOMER_IP_HEADER) };
}

/** A Vercel deployment's own address (its *.vercel.app name), the only origins a Preview's payment returns to. */
const VERCEL_APP_ORIGIN = /^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.vercel\.app$/i;

/**
 * Where PayFast sends the customer back and its notice: the site (NEXT_PUBLIC_SITE_URL). On a Vercel
 * Preview, where the sandbox is tried, the deployment the customer is on instead: the production domain
 * never knows a sandbox payment, and the browser's session and payment are kept per address.
 */
export function paymentSite(ctx: Pick<ActionContext, 'request'>, env: Record<string, string | undefined> = process.env): string {
  if (env.VERCEL_ENV === 'preview') {
    const origin = ctx.request.headers.get(SITE_ORIGIN_HEADER);
    if (origin && VERCEL_APP_ORIGIN.test(origin)) return origin;
    const own = env.VERCEL_BRANCH_URL?.trim() || env.VERCEL_URL?.trim();
    if (own) return `https://${own}`;
  }
  return siteUrl();
}

/** A provider's refusal for the event log: our reason, and its own code and message when it gave them. */
function providerErrorDetail(error: unknown): string {
  if (!(error instanceof PaymentProviderError)) return 'status_failed';
  return error.detail ? `${error.reason}: ${error.detail}` : error.reason;
}

/** Why PayFast's record doesn't pay this attempt, or null when it confirms it in full; 'open' when not finished. */
function transactionProblem(transaction: ProviderTransaction, payment: PaymentRow): string | null {
  const expected = Number(payment.amount);
  if (!transaction.found) return 'transaction_not_found';
  if (transaction.reference !== payment.basket_id) return 'reference_mismatch';
  if (!transaction.paid) return transaction.open ? 'open' : `status_${transaction.code ?? 'unknown'}`;
  if (transaction.amount === null || Math.abs(transaction.amount - expected) > 0.001) return 'amount_mismatch';
  if (transaction.currency !== null && transaction.currency.toUpperCase() !== 'PKR') return 'currency_mismatch';
  return null;
}

/** "Not finished" in the event log; 79 (PayFast's "alternate success") is flagged for staff to check. */
const openDetail = (code: string | null) => (code === '79' ? 'code_79_needs_review' : `code_${code ?? 'none'}`).slice(0, 40);

/** Records a payment PayFast confirmed: the database checks the amount once more, under a lock. */
async function markPaid(
  payment: PaymentRow,
  transaction: ProviderTransaction,
  fallback: { transactionId: string | null; paymentName: string | null },
  source: 'notify' | 'return' | 'check',
): Promise<string> {
  const result = check(
    await db().rpc('mark_payment_paid', {
      p_payment_id: payment.id,
      p_amount: transaction.amount,
      p_txn_id: transaction.transactionId ?? fallback.transactionId,
      p_payment_name: (transaction.paymentName ?? fallback.paymentName)?.slice(0, 60) ?? null,
      p_code: transaction.code?.slice(0, 20) ?? null,
      p_source: source,
    }),
  ) as { result: string };
  logEvent({ orderId: payment.order_id, source, reference: payment.basket_id, outcome: result.result });
  return result.result;
}

/**
 * PayFast's record of an attempt nothing final was heard about (a lost notice, a closed tab), by its
 * basket. A payment PayFast confirms in full is recorded like any other, and its follow-ups (Purchase,
 * pushes, courier) run. Returns what came of it: paid, open (not finished), unpaid, or error.
 */
async function lookUp(provider: PaymentProvider, attempt: PaymentRow, context: StatusContext): Promise<string> {
  const base = { paymentId: attempt.id, orderId: attempt.order_id, source: 'check', reference: attempt.basket_id };
  let transaction: ProviderTransaction;
  try {
    transaction = await provider.fetchTransactionByReference(attempt.basket_id, { ...context, timeoutMs: LOOKUP_MS });
  } catch (error) {
    await recordEvent({ ...base, outcome: 'error', detail: providerErrorDetail(error) });
    return 'error';
  }
  const problem = transactionProblem(transaction, attempt);
  if (problem) {
    const outcome = problem === 'open' ? 'open' : 'unpaid';
    const detail = problem === 'open' ? openDetail(transaction.code) : problem.slice(0, 40);
    await recordEvent({ ...base, outcome, detail, providerRef: transaction.transactionId });
    return outcome;
  }
  const outcome = await markPaid(attempt, transaction, { transactionId: null, paymentName: null }, 'check');
  whenPaid({ outcome, orderId: String(attempt.order_id) }, NO_BROWSER);
  return outcome;
}

/**
 * Before an order is released at its deadline: each attempt nothing was heard about is looked up. Unless
 * PayFast confirms one in full (not paid, not found, PayFast unreachable), the release goes ahead, and a
 * later notice is still flagged paid_late.
 */
async function paidAtDeadline(attempts: PaymentRow[], context: StatusContext): Promise<boolean> {
  const provider = paymentProvider();
  if (!provider) return false;
  for (const attempt of attempts.filter((entry) => entry.status === 'initiated').reverse()) {
    if ((await lookUp(provider, attempt, context)) === 'paid') return true;
  }
  return false;
}

/**
 * Releases an order still awaiting payment after its deadline: expired, or failed when its last attempt
 * failed. First PayFast is asked about the attempts nothing was heard about (unless `check` is false:
 * such an order is then left for a later call). Returns the order as it now stands.
 */
async function expireIfOverdue(
  order: PayableOrder,
  options: { context?: StatusContext; check?: boolean; now?: Date } = {},
): Promise<{ order: PayableOrder; paid: boolean; released: boolean; checked: boolean }> {
  const now = options.now ?? new Date();
  if (order.payment_status !== 'pending_payment' || !order.payment_expires_at || utc(order.payment_expires_at) > now)
    return { order, paid: false, released: false, checked: false };
  const attempts = await attemptsOf(order.id);
  const checked = attempts.some((entry) => entry.status === 'initiated');
  if (checked) {
    if (options.check === false) return { order, paid: false, released: false, checked: false };
    if (await paidAtDeadline(attempts, options.context ?? {})) return { order: (await loadOrder(order.id)) ?? order, paid: true, released: false, checked };
  }
  const outcome = attempts.at(-1)?.status === 'failed' ? 'failed' : 'expired';
  check(await db().rpc('release_unpaid_order', { p_order_id: order.id, p_outcome: outcome, p_source: 'expire' }));
  logEvent({ orderId: order.id, source: 'expire', outcome });
  return { order: (await loadOrder(order.id)) ?? order, paid: false, released: true, checked };
}

/** Whether PayFast's last word on an attempt was that it isn't finished (its notice, the customer's return or a lookup). */
async function unfinished(paymentId: number): Promise<boolean> {
  const rows = check(
    await db()
      .from('payment_events')
      .select('outcome, detail')
      .eq('payment_id', paymentId)
      .in('outcome', ['open', 'unpaid'])
      .order('id', { ascending: false })
      .limit(10),
  ) as { outcome: string; detail: string | null }[];
  // PayFast knowing nothing of the basket (yet) takes back nothing it said before.
  return rows.find((row) => row.detail !== 'transaction_not_found')?.outcome === 'open';
}

/** Where an order's payment stands, for the checkout, the result pages and the mobile app. */
async function statusJson(order: PayableOrder) {
  const attempts = await attemptsOf(order.id);
  const last = attempts.at(-1);
  const awaiting = order.payment_status === 'pending_payment';
  return {
    orderId: String(order.id),
    paymentMethod: order.payment_method,
    paymentStatus: order.payment_status,
    total: Number(order.total),
    expiresAt: awaiting && order.payment_expires_at ? utc(order.payment_expires_at).toISOString() : null,
    canRetry: awaiting && attempts.length < MAX_PAYMENT_ATTEMPTS,
    lastAttempt: last ? { status: last.status } : null,
    // The bank hasn't finished the last attempt: a second payment isn't offered meanwhile.
    processing: awaiting && last?.status === 'initiated' && (await unfinished(last.id)),
  };
}

/**
 * A notice about an attempt (PayFast's own, or the one the customer's browser brings back): believed
 * only when signed, and a payment only once the status API confirms it. Returns what came of it.
 */
async function processNotice(
  provider: PaymentProvider,
  notice: PaymentNotice,
  source: 'notify' | 'return',
  context: StatusContext,
): Promise<{ outcome: string; orderId: number | null }> {
  const rows = check(await db().from('payments').select(PAYMENT_COLUMNS).eq('basket_id', notice.reference).limit(1)) as PaymentRow[];
  const payment = rows[0];
  if (!payment) {
    await recordEvent({ orderId: null, source, outcome: 'rejected', detail: 'unknown_reference', reference: notice.reference });
    return { outcome: 'rejected', orderId: null };
  }
  const base = { paymentId: payment.id, orderId: payment.order_id, source, reference: payment.basket_id, providerRef: notice.transactionId };
  if (!notice.signed) {
    await recordEvent({ ...base, outcome: 'rejected', detail: 'bad_hash' });
    return { outcome: 'rejected', orderId: payment.order_id };
  }
  if (!notice.saysPaid && notice.open) {
    // Signed, and not finished (001 pending, 002 time out at the bank, 79 to review): neither paid nor
    // failed. The attempt stays open; PayFast's status API decides, at the latest at the deadline.
    await recordEvent({ ...base, outcome: 'open', detail: openDetail(notice.code) });
    return { outcome: 'open', orderId: payment.order_id };
  }
  if (!notice.saysPaid) {
    // Signed (the hash covers the basket and the code): this attempt didn't go through. The order
    // stays open for another attempt until its deadline.
    check(
      await db()
        .from('payments')
        .update({ status: 'failed', provider_code: notice.code?.slice(0, 20) ?? null, completed_at: utcNow(), updated_at: utcNow() })
        .eq('id', payment.id)
        .eq('status', 'initiated'),
    );
    await recordEvent({ ...base, outcome: 'failed', detail: `code_${notice.code ?? 'none'}`.slice(0, 40) });
    return { outcome: 'failed', orderId: payment.order_id };
  }

  let transaction: ProviderTransaction;
  try {
    // No transaction id in the notice: PayFast's record of the basket instead.
    transaction = notice.transactionId
      ? await provider.fetchTransaction(notice.transactionId, context)
      : await provider.fetchTransactionByReference(payment.basket_id, context);
  } catch (error) {
    // Not refused: PayFast may say so again, or the return page asks once more.
    await recordEvent({ ...base, outcome: 'error', detail: providerErrorDetail(error) });
    return { outcome: 'pending', orderId: payment.order_id };
  }
  const problem = transactionProblem(transaction, payment);
  if (problem === 'open') {
    // PayFast's record isn't finished yet: asked again on the next notice, the return, or the deadline.
    await recordEvent({ ...base, outcome: 'open', detail: `status_${openDetail(transaction.code)}`.slice(0, 40) });
    return { outcome: 'pending', orderId: payment.order_id };
  }
  if (problem) {
    await recordEvent({ ...base, outcome: 'rejected', detail: problem.slice(0, 40) });
    return { outcome: 'rejected', orderId: payment.order_id };
  }
  const outcome = await markPaid(payment, transaction, { transactionId: notice.transactionId, paymentName: notice.paymentName }, source);
  return { outcome, orderId: payment.order_id };
}

// POST /payments/start { orderId, guestToken? }
export async function start(ctx: ActionContext): Promise<Response> {
  const provider = paymentProvider();
  if (!provider) return renderJson({ message: MESSAGES.off, code: 'payments_off' }, 409);
  const { order } = await expireIfOverdue(await payerOrder(ctx, ctx.params.orderId, ctx.params.guestToken), { context: statusContext(ctx) });
  if (order.payment_status === 'paid') return renderJson({ message: MESSAGES.paid, code: 'already_paid' }, 409);
  const method = onlineMethodOf(order.payment_method);
  if (order.payment_status !== 'pending_payment' || !method) return renderJson({ message: MESSAGES.closed, code: 'not_payable' }, 409);
  // The shop narrowed the ways to pay (PAYFAST_METHODS) since the order was placed.
  if (!methodOffered(order.payment_method)) return renderJson({ message: MESSAGES.methodOff, code: 'method_off' }, 409);
  const attempts = await attemptsOf(order.id);
  if (attempts.length >= MAX_PAYMENT_ATTEMPTS) return renderJson({ message: MESSAGES.attempts, code: 'too_many_attempts' }, 409);
  const amount = Number(order.total);
  if (!Number.isInteger(amount) || amount <= 0) return renderJson({ message: MESSAGES.closed, code: 'not_payable' }, 409);

  const reference = `BDH-${order.id}-${randomBytes(5).toString('hex').toUpperCase()}`;
  const payment = check(
    await db()
      .from('payments')
      .insert({ order_id: order.id, provider: provider.name, method, basket_id: reference, amount, currency: 'PKR' })
      .select('id')
      .single(),
  ) as { id: number };
  const contact = order.shipping_addresses[0] ?? { email: null, phone: null };
  const site = paymentSite(ctx);
  // The mobile app: a link opens PayFast's page, and a page of its own takes the customer back (payments/app.ts).
  const app = ctx.request.headers.has(APP_PAYMENT_HEADER);
  const back = `${site}${app ? APP_PAYMENT_RETURN_PATH : PAYMENT_RESULT_PATH}`;
  try {
    const form = await provider.start({
      reference,
      amount,
      description: `Bharawan Di Hatti order #${order.id}`,
      method,
      customer: { email: contact.email, phone: contact.phone?.replace(/\D/g, '') || null },
      urls: {
        success: `${back}/success`,
        failure: `${back}/failed`,
        notify: `${site}/api/payments/payfast/notify`,
      },
    });
    await recordEvent({ paymentId: payment.id, orderId: order.id, source: 'start', outcome: 'initiated', detail: app ? FROM_APP : null, reference });
    if (app) return renderJson({ reference, redirectUrl: `${site}${APP_PAYMENT_OPEN_PATH}?s=${sealForm(form, provider)}` });
    return renderJson({ action: form.action, fields: form.fields, reference });
  } catch (error) {
    const reason = error instanceof PaymentProviderError ? error.reason : 'start_failed';
    check(
      await db()
        .from('payments')
        .update({ status: 'failed', provider_code: reason.slice(0, 20), completed_at: utcNow(), updated_at: utcNow() })
        .eq('id', payment.id),
    );
    // PayFast's own code and message, when it gave them, so a sandbox run shows what to fix (never a key).
    await recordEvent({ paymentId: payment.id, orderId: order.id, source: 'start', outcome: 'error', detail: providerErrorDetail(error), reference });
    return renderJson({ message: MESSAGES.unavailable, code: 'provider_unavailable' }, 502);
  }
}

// POST /payments/notify { params }: PayFast's notice. 200 once handled (also a replay), 400 when refused.
export async function notify(ctx: ActionContext): Promise<Response> {
  const provider = paymentProvider();
  if (!provider) return renderJson({ received: false }, 404);
  const notice = provider.readNotice(noticeParams(ctx.params.params));
  if (!notice) {
    logEvent({ orderId: null, source: 'notify', outcome: 'rejected', detail: 'no_reference' });
    return renderJson({ received: false }, 400);
  }
  // PayFast's server calls: no customer behind it (customer_ip is the server's).
  const { outcome, orderId } = await processNotice(provider, notice, 'notify', {});
  if (outcome === 'rejected') return renderJson({ received: false }, 400);
  // A transient failure asks PayFast to try again.
  if (outcome === 'pending') return renderJson({ received: false }, 503);
  return renderJson({ received: true, outcome, orderId: orderId === null ? null : String(orderId) });
}

// POST /payments/return { params, guestToken? }: the customer's browser, back from PayFast. Only the
// order's own customer or guest; the payment is confirmed with PayFast's status API, never from the
// address the browser brings.
export async function returned(ctx: ActionContext): Promise<Response> {
  const provider = paymentProvider();
  if (!provider) return renderJson({ message: MESSAGES.off, code: 'payments_off' }, 409);
  const notice = provider.readNotice(noticeParams(ctx.params.params));
  if (!notice) throw new RecordNotFound('payment');
  const rows = check(await db().from('payments').select('order_id').eq('basket_id', notice.reference).limit(1)) as { order_id: number }[];
  if (!rows[0]) throw new RecordNotFound('payment');
  // The owner check comes first: nobody learns anything about another customer's order.
  let order = await payerOrder(ctx, rows[0].order_id, ctx.params.guestToken);
  let outcome = 'none';
  const context = statusContext(ctx);
  if (order.payment_status === 'pending_payment' || notice.saysPaid) {
    outcome = (await processNotice(provider, notice, 'return', context)).outcome;
    order = (await loadOrder(order.id)) ?? order;
  }
  order = (await expireIfOverdue(order, { context })).order;
  return renderJson({ ...(await statusJson(order)), outcome });
}

// POST /payments/app-return { params }: the app's customer, back from PayFast in a browser that has no
// session. Handled like PayFast's own notice; only the order's number goes back, for the link that opens the
// app, which then asks for the status itself.
export async function appReturned(ctx: ActionContext): Promise<Response> {
  const provider = paymentProvider();
  const notice = provider?.readNotice(noticeParams(ctx.params.params));
  if (!provider || !notice) return renderJson({ outcome: 'none', orderId: null });
  const { outcome, orderId } = await processNotice(provider, notice, 'return', statusContext(ctx));
  return renderJson({ outcome, orderId: orderId === null ? null : String(orderId) });
}

// POST /payments/status { orderId, guestToken?, check? }. With `check: true` (the app, back from PayFast's
// page or opened again) PayFast is asked about the last attempt while it is open, so the answer doesn't
// wait for its notice; `outcome` then says what PayFast answered.
export async function status(ctx: ActionContext): Promise<Response> {
  const context = statusContext(ctx);
  let { order } = await expireIfOverdue(await payerOrder(ctx, ctx.params.orderId, ctx.params.guestToken), { context });
  const provider = paymentProvider();
  if (ctx.params.check === true && provider && order.payment_status === 'pending_payment') {
    const last = (await attemptsOf(order.id)).at(-1);
    if (last?.status === 'initiated') {
      const outcome = await lookUp(provider, last, context);
      order = (await loadOrder(order.id)) ?? order;
      return renderJson({ ...(await statusJson(order)), outcome });
    }
  }
  return renderJson(await statusJson(order));
}

// POST /payments/cancel { orderId, guestToken? }: the customer won't pay; the stock goes back.
export async function cancel(ctx: ActionContext): Promise<Response> {
  const order = await payerOrder(ctx, ctx.params.orderId, ctx.params.guestToken);
  if (order.payment_status === 'pending_payment') {
    check(await db().rpc('release_unpaid_order', { p_order_id: order.id, p_outcome: 'cancelled', p_source: 'cancel' }));
    logEvent({ orderId: order.id, source: 'cancel', outcome: 'cancelled' });
  }
  return renderJson(await statusJson((await loadOrder(order.id)) ?? order));
}

/**
 * Releases up to `limit` orders past their payment deadline, PayFast asked first about attempts nothing
 * was heard about (at most `checks` such orders; the others wait for a later call). How many were
 * released, and the orders PayFast's record paid instead.
 */
export async function releaseOverdue(limit = 25, options: { checks?: number } = {}): Promise<{ released: number; paid: string[] }> {
  const rows = check(
    await db()
      .from('orders')
      .select(ORDER_COLUMNS)
      .eq('payment_status', 'pending_payment')
      .lt('payment_expires_at', utcNow())
      .order('payment_expires_at')
      .limit(limit),
  ) as PayableOrder[];
  let checksLeft = options.checks ?? Number.POSITIVE_INFINITY;
  let released = 0;
  const paid: string[] = [];
  for (const order of rows) {
    const result = await expireIfOverdue(order, { check: checksLeft > 0 });
    if (result.paid) paid.push(String(order.id));
    if (result.released) released += 1;
    // An order that needed PayFast's word uses one check, whatever came of it.
    if (result.checked) checksLeft -= 1;
  }
  return { released, paid };
}

// POST /payments/expire: the cron (app/api/cron/payments-expire), with the secret in x-cron-secret.
export async function expire(ctx: ActionContext): Promise<Response> {
  if (!cronBackendAuthorized(ctx.request)) return renderJson({ error: 'Unauthorized' }, 401);
  const { released, paid } = await releaseOverdue(100);
  return renderJson({ released, paid: paid.length });
}

/** For the admin's order page: the attempts, newest first (references and outcomes only). */
export async function paymentAttempts(orderId: number) {
  const rows = check(
    await db()
      .from('payments')
      .select('basket_id, method, amount, status, provider_txn_id, provider_payment_name, created_at, completed_at, refund_amount, refund_note, refunded_at')
      .eq('order_id', orderId)
      .order('id', { ascending: false }),
  ) as Array<{
    basket_id: string;
    method: string;
    amount: string | number;
    status: string;
    provider_txn_id: string | null;
    provider_payment_name: string | null;
    created_at: string;
    completed_at: string | null;
    refund_amount: string | number | null;
    refund_note: string | null;
    refunded_at: string | null;
  }>;
  return rows.map((row) => ({
    reference: row.basket_id,
    method: row.method,
    amount: Number(row.amount),
    status: row.status,
    providerReference: row.provider_txn_id,
    paidWith: row.provider_payment_name,
    startedAt: utc(row.created_at).toISOString(),
    completedAt: row.completed_at ? utc(row.completed_at).toISOString() : null,
    // A refund recorded by staff (made in PayFast's portal); null when none.
    refund:
      row.refund_amount !== null
        ? { amount: Number(row.refund_amount), note: row.refund_note, at: row.refunded_at ? utc(row.refunded_at).toISOString() : null }
        : null,
  }));
}

export const REFUND_MESSAGES = {
  notPaid: 'Only a paid attempt can have a refund recorded.',
  amount: 'Enter the amount refunded in rupees: more than 0, at most what was paid, with at most 2 decimals.',
  note: 'Keep the note to 500 characters.',
} as const;

// POST /orders/:id/payments/:reference/refund { amount, note } (added later; docs/PAYMENTS.md): staff
// record a refund they made in PayFast's merchant portal on the paid attempt, so the order's page shows
// it. Nothing here moves money. A second call corrects the record.
export async function recordRefund(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  const admin = await ctx.auth.currentAdmin();
  authorize(admin, 'order.update');
  const orderId = rubyToI(ctx.params.id);
  const reference = typeof ctx.params.reference === 'string' ? ctx.params.reference : '';
  const rows = check(await db().from('payments').select('id, amount, status').eq('order_id', orderId).eq('basket_id', reference).limit(1)) as {
    id: number;
    amount: string | number;
    status: string;
  }[];
  const payment = rows[0];
  if (!payment) throw new RecordNotFound(`payment ${reference}`);
  const invalid = (message: string) => renderJson({ message, errors: [message] }, 422);
  if (!['paid', 'paid_duplicate', 'paid_late'].includes(payment.status)) return invalid(REFUND_MESSAGES.notPaid);
  const raw = typeof ctx.params.amount === 'number' ? String(ctx.params.amount) : typeof ctx.params.amount === 'string' ? ctx.params.amount.trim() : '';
  const amount = /^\d{1,7}(\.\d{1,2})?$/.test(raw) ? Number(raw) : Number.NaN;
  if (!(amount > 0) || amount > Number(payment.amount)) return invalid(REFUND_MESSAGES.amount);
  const note = typeof ctx.params.note === 'string' ? ctx.params.note.trim() : '';
  if (note.length > 500) return invalid(REFUND_MESSAGES.note);

  check(
    await db()
      .from('payments')
      .update({
        refund_amount: amount.toFixed(2),
        refund_note: note || null,
        refunded_at: utcNow(),
        refund_recorded_by: admin?.id ?? null,
        updated_at: utcNow(),
      })
      .eq('id', payment.id),
  );
  check(
    await db()
      .from('payment_events')
      .insert({ payment_id: payment.id, order_id: orderId, source: 'admin', outcome: 'refund_recorded', detail: `${amount.toFixed(2)} PKR` }),
  );
  return renderJson({ attempts: await paymentAttempts(orderId) });
}

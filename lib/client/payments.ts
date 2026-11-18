import { authFetch, readSession } from '@/lib/client/auth-session';
import { responseErrorMessage } from '@/lib/client/errors';
import type { PaymentStatus } from '@/lib/payments';

// The browser's side of an online payment (docs/PAYMENTS.md): start an attempt and post the customer to
// PayFast's hosted page; afterwards, ask the server where the payment stands. The order, and for a guest
// the token of their order link, are kept in this tab's sessionStorage while the customer is at PayFast,
// so no token travels in an address. Nothing about the payment itself is decided here.

const KEY = 'bdhPayment';

/** The order a payment is under way for (this tab only), with what Meta's Purchase needs once it is paid. */
export interface PendingPayment {
  orderId: string;
  /** A guest's order: the token of their order link. */
  guestToken?: string;
  /** The order's lines and total as the server priced them (for the Purchase event, sent once paid). */
  purchase?: {
    lines: { productId: number | null; unitPrice: number; quantity: number }[];
    subtotal: number;
    deliveryCharges: number | null;
    total: number | null;
  };
  /** The cart before checkout cleared it: given back if the customer cancels the order. */
  cart?: unknown[];
}

export function rememberPayment(payment: PendingPayment): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(payment));
  } catch {
    // Private mode: the result page asks the customer to open their order instead.
  }
}

export function pendingPayment(): PendingPayment | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    if (value && typeof value === 'object' && typeof (value as PendingPayment).orderId === 'string') return value as PendingPayment;
  } catch {
    // Unreadable: none.
  }
  return null;
}

export function forgetPayment(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to forget.
  }
}

/** Where an order's payment stands (POST /api/payments/status and /return). */
export interface PaymentState {
  orderId: string;
  paymentMethod: string | null;
  paymentStatus: PaymentStatus | null;
  total: number;
  expiresAt: string | null;
  canRetry: boolean;
  lastAttempt: { status: string } | null;
  /** /return only: what the notice brought back came to (paid, failed, rejected, pending...). */
  outcome?: string;
}

/** A payment call with the customer's session (if any) or the guest's token in the body. */
async function paymentCall(path: string, body: Record<string, unknown>): Promise<Response> {
  const init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  return readSession('customer') && !body.guestToken ? authFetch('customer', path, init) : fetch(path, init);
}

async function stateFrom(response: Response, action: string): Promise<PaymentState> {
  if (!response.ok) throw new Error(await responseErrorMessage(response, { action }));
  return (await response.json()) as PaymentState;
}

export async function paymentStatus(payment: PendingPayment): Promise<PaymentState> {
  return stateFrom(await paymentCall('/api/payments/status', { orderId: payment.orderId, guestToken: payment.guestToken }), 'check your payment');
}

/** The fields PayFast added to the result page's address, sent to the server to be verified there. */
export async function confirmReturn(params: Record<string, string>, payment: PendingPayment | null): Promise<PaymentState> {
  return stateFrom(await paymentCall('/api/payments/return', { params, guestToken: payment?.guestToken }), 'check your payment');
}

export async function cancelPayment(payment: PendingPayment): Promise<PaymentState> {
  return stateFrom(await paymentCall('/api/payments/cancel', { orderId: payment.orderId, guestToken: payment.guestToken }), 'cancel the order');
}

/**
 * Starts an attempt and sends the browser to PayFast's hosted page (a form posted to it). Resolves with
 * a message for the customer when it couldn't; otherwise the page is already leaving.
 */
export async function goToPayment(payment: PendingPayment): Promise<string | null> {
  rememberPayment(payment);
  const response = await paymentCall('/api/payments/start', { orderId: payment.orderId, guestToken: payment.guestToken });
  if (!response.ok) return responseErrorMessage(response, { action: 'start the payment' });
  const { action, fields } = (await response.json()) as { action?: unknown; fields?: unknown };
  if (typeof action !== 'string' || !/^https?:\/\//.test(action) || !fields || typeof fields !== 'object')
    return 'The payment page could not be opened. Please try again.';
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = action;
  form.style.display = 'none';
  for (const [name, value] of Object.entries(fields as Record<string, unknown>)) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = String(value);
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
  return null;
}

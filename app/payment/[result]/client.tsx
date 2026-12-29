'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { inkButton } from '@/components/ink/button';
import { CheckIcon, ClockIcon, CloseIcon } from '@/components/ink/icons';
import { Notice } from '@/components/ink/notice';
import { StoreShell } from '@/components/ink/store-shell';
import { formatCurrency } from '@/lib/currency';
import { restoreCart } from '@/lib/client/cart';
import { trackPurchase } from '@/lib/client/meta-pixel';
import {
  cancelPayment,
  confirmReturn,
  forgetPayment,
  goToPayment,
  paymentStatus,
  pendingPayment,
  type PaymentState,
  type PendingPayment,
} from '@/lib/client/payments';
import { RELEASED_PAYMENT_STATUSES } from '@/lib/payments';
import { cn } from '@/lib/utils';

// The page PayFast sends the customer back to (docs/PAYMENTS.md). It never decides anything itself:
// it hands what PayFast added to the address to the server, which confirms the payment with PayFast's
// status API, and shows the server's answer. Then it removes those fields from the address (Meta's
// Pixel sends nothing while they are there).

type Result = 'success' | 'failed' | 'cancelled';

/** How often, and how many times, an unconfirmed payment is asked about again (PayFast's notice may lag). */
const POLL_MS = 3000;
const POLLS = 10;

const PURCHASE_SENT = 'bdhPurchaseSent';

/** The fields PayFast added to the address, as strings (at most 30 short ones). */
function returnedFields(): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const [key, value] of new URLSearchParams(window.location.search)) {
    if (Object.keys(fields).length < 30 && key.length <= 40 && value.length <= 500) fields[key] = value;
  }
  return fields;
}

/** Meta's Purchase, once per order, only once the server says it is paid. */
function sendPurchaseOnce(payment: PendingPayment | null, state: PaymentState) {
  if (!payment?.purchase || payment.orderId !== state.orderId) return;
  try {
    const sent = new Set<string>(JSON.parse(localStorage.getItem(PURCHASE_SENT) ?? '[]'));
    if (sent.has(state.orderId)) return;
    sent.add(state.orderId);
    localStorage.setItem(PURCHASE_SENT, JSON.stringify([...sent].slice(-20)));
  } catch {
    // Without storage the Purchase may be sent again on a reload; Meta dedupes it by its event id.
  }
  trackPurchase(state.orderId, payment.purchase);
}

/** The order's page: a guest's carries the token of their link in the fragment (never sent to a server). */
const orderLink = (state: PaymentState, payment: PendingPayment | null) =>
  `/order-confirmation/${state.orderId}${payment?.guestToken ? `#t=${payment.guestToken}` : ''}`;

export default function PaymentResultPage({ result }: { result: Result }) {
  const [state, setState] = useState<PaymentState | null>(null);
  // This tab's payment (sessionStorage; none while rendering on the server, where nothing shows it yet).
  const [payment] = useState<PendingPayment | null>(() => (typeof window === 'undefined' ? null : pendingPayment()));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);
  // PayFast said the bank hasn't finished this attempt (pending): no second payment is asked for.
  const [bankPending, setBankPending] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const pending = payment;
    const fields = returnedFields();
    // PayFast's fields leave the address at once (they stay out of history, shares and analytics).
    if (window.location.search) window.history.replaceState(window.history.state, '', window.location.pathname);

    let polls = 0;
    // PayFast said "not finished yet" (pending at the bank): waited for whichever page it came back to.
    let open = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = (next: PaymentState) => {
      if (next.outcome === 'open') {
        open = true;
        setBankPending(true);
      }
      setState(next);
      if (next.paymentStatus === 'paid') {
        sendPurchaseOnce(pending, next);
        setChecking(false);
        return;
      }
      // Still awaiting payment and no failure reported: PayFast's confirmation may still be on its way.
      // A notice the server refused (it doesn't match PayFast's own record) is not waited for.
      const waiting =
        next.paymentStatus === 'pending_payment' && next.lastAttempt?.status === 'initiated' && (result === 'success' || open) && next.outcome !== 'rejected';
      if (waiting && pending && polls < POLLS) {
        polls += 1;
        timer = setTimeout(() => {
          paymentStatus(pending).then(show, () => setChecking(false));
        }, POLL_MS);
      } else {
        setChecking(false);
      }
    };
    const first = fields.basket_id || fields.BASKET_ID ? confirmReturn(fields, pending) : pending ? paymentStatus(pending) : Promise.resolve(null);
    first.then(
      (next) => (next ? show(next) : setChecking(false)),
      (failure: unknown) => {
        setError(failure instanceof Error ? failure.message : 'We could not check your payment. Please try again.');
        setChecking(false);
      },
    );
    return () => clearTimeout(timer);
  }, [result, payment]);

  const retry = async () => {
    if (!payment) return;
    setBusy(true);
    setError('');
    const problem = await goToPayment(payment);
    if (problem) {
      setError(problem);
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (!payment) return;
    setBusy(true);
    setError('');
    try {
      const next = await cancelPayment(payment);
      setState(next);
      // The cart as it was before checkout, so nothing has to be added again.
      if (Array.isArray(payment.cart) && payment.cart.length > 0) restoreCart(payment.cart);
      forgetPayment();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'We could not cancel the order. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const status = state?.paymentStatus ?? null;
  const stillProcessing = bankPending && state?.lastAttempt?.status === 'initiated';
  const released = status !== null && RELEASED_PAYMENT_STATUSES.includes(status);
  const view: 'checking' | 'paid' | 'retry' | 'released' | 'unknown' = checking
    ? 'checking'
    : status === 'paid'
      ? 'paid'
      : status === 'pending_payment'
        ? 'retry'
        : released
          ? 'released'
          : 'unknown';

  const tone = {
    checking: { box: 'bg-pastel-butter', icon: <ClockIcon size={28} />, title: result === 'success' ? 'Confirming your payment…' : 'Checking your payment…' },
    paid: { box: 'bg-pastel-pink', icon: <CheckIcon size={28} />, title: 'Payment received' },
    retry: {
      box: 'bg-pastel-butter',
      icon: stillProcessing ? <ClockIcon size={28} /> : <CloseIcon size={28} />,
      title: stillProcessing
        ? 'Payment still processing'
        : result === 'cancelled' || state?.lastAttempt?.status === 'cancelled'
          ? 'Payment cancelled'
          : 'Payment not completed',
    },
    released: { box: 'bg-tint-blue', icon: <CloseIcon size={28} />, title: status === 'cancelled' ? 'Order cancelled' : 'Payment not received' },
    unknown: { box: 'bg-tint-blue', icon: <ClockIcon size={28} />, title: 'We could not find this payment' },
  }[view];

  return (
    <StoreShell>
      <section>
        <div className="ink-container pt-4 lg:pt-[30px]">
          <div
            role="status"
            aria-live="polite"
            className={cn(
              'flex flex-col items-start gap-3 rounded-panel px-5 py-8 shadow-(--shadow-card) sm:px-8 lg:py-10 xl:rounded-[30px] xl:px-12',
              tone.box,
            )}
          >
            <span className="flex size-14 items-center justify-center rounded-full bg-surface text-ink">{tone.icon}</span>
            <h1 className="font-display text-[28px] font-black leading-[1.1] tracking-[-0.02em] sm:text-[36px]">{tone.title}</h1>
            {state && (
              <p className="text-[17px] text-ink-soft">
                Order <span className="font-bold text-ink">#{state.orderId}</span> · {formatCurrency(state.total)}
              </p>
            )}
          </div>
        </div>
      </section>

      <div className="ink-container flex max-w-3xl flex-col gap-6 pb-20 pt-10">
        {view === 'checking' && (
          <p className="text-[17px] text-ink-soft">We are confirming your payment with PayFast. This takes a few seconds; please keep this page open.</p>
        )}

        {view === 'paid' && state && (
          <>
            <p className="text-[17px] text-ink-soft">
              Thank you. PayFast confirmed your payment of {formatCurrency(state.total)}, and your order is approved: we are getting it ready.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Link href={orderLink(state, payment)} onClick={() => forgetPayment()} className={inkButton({ tone: 'solid', size: 'lg' })}>
                View your order
              </Link>
              <Link href="/products" className={inkButton({ tone: 'outline', size: 'lg' })}>
                Continue shopping
              </Link>
            </div>
          </>
        )}

        {view === 'retry' && state && (
          <>
            {state.outcome === 'rejected' && (
              <Notice tone="error">
                We could not confirm this payment with PayFast. If money left your account, contact us with your order number before paying again.
              </Notice>
            )}
            {stillProcessing ? (
              <p className="text-[17px] text-ink-soft">
                PayFast says your bank hasn&apos;t finished this payment yet, so please don&apos;t pay again. Your order is approved once PayFast confirms the
                payment; if it doesn&apos;t go through, the order is cancelled after its deadline.
              </p>
            ) : (
              <p className="text-[17px] text-ink-soft">
                {state.outcome === 'rejected' ? 'Nothing is recorded as paid for this order yet.' : 'No money was taken for this attempt.'} Your order is still
                held for you
                {state.expiresAt
                  ? ` until ${new Date(state.expiresAt).toLocaleTimeString('en-PK', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Karachi' })}`
                  : ''}
                : try again, or cancel it.
              </p>
            )}
            <div className="flex flex-col gap-3 sm:flex-row">
              {stillProcessing ? null : state.canRetry && payment ? (
                <button type="button" onClick={retry} disabled={busy} className={inkButton({ tone: 'solid', size: 'lg' })}>
                  {busy ? 'Opening PayFast…' : 'Try paying again'}
                </button>
              ) : (
                <Notice tone="info">Too many attempts for this order. Please call or WhatsApp us, or cancel it and order again.</Notice>
              )}
              {payment && (
                <button type="button" onClick={cancel} disabled={busy} className={inkButton({ tone: 'outline', size: 'lg' })}>
                  Cancel the order
                </button>
              )}
            </div>
          </>
        )}

        {view === 'released' && (
          <>
            <p className="text-[17px] text-ink-soft">
              {status === 'cancelled'
                ? 'Your order was cancelled and nothing was charged. Your cart is as you left it.'
                : 'The payment was not completed in time, so the order was cancelled and nothing was charged. If money left your account, contact us with your order number and we will sort it out.'}
            </p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Link href="/cart" className={inkButton({ tone: 'solid', size: 'lg' })}>
                Go to your cart
              </Link>
              <Link href="/products" className={inkButton({ tone: 'outline', size: 'lg' })}>
                Continue shopping
              </Link>
            </div>
          </>
        )}

        {view === 'unknown' && (
          <>
            <p className="text-[17px] text-ink-soft">
              This page needs the browser tab you paid from. If you paid, your order shows it: open it from your orders, or from the link you were given.
            </p>
            <Link href="/orders" className={inkButton({ tone: 'solid', size: 'lg', className: 'self-start' })}>
              Your orders
            </Link>
          </>
        )}

        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </StoreShell>
  );
}

'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { inkButton, inkLink } from '@/components/ink/button';
import { CheckIcon } from '@/components/ink/icons';
import { Notice } from '@/components/ink/notice';
import { OrderStatusPill, PaymentStatusPill } from '@/components/ink/pill';
import { goToPayment } from '@/lib/client/payments';
import { paymentMethodLabel } from '@/lib/client/orders';
import { RELEASED_PAYMENT_STATUSES } from '@/lib/payments';

const RELEASED: readonly string[] = RELEASED_PAYMENT_STATUSES;
import { RoundingRow } from '@/components/ink/rounding-row';
import { ShellMessage, StoreShell } from '@/components/ink/store-shell';
import { useStoreSettings } from '@/hooks/use-store-settings';
import { formatCurrency } from '@/lib/currency';
import { lineTotal } from '@/lib/money';
import { formatDeliverySlot } from '@/lib/delivery-slots';
import { NORMAL_DELIVERY_SLOT, PICKUP_SLOT } from '@/lib/delivery-type';
import { PickupDetails } from '@/components/ink/delivery-type-picker';
import { authFetch, getAccessToken } from '@/lib/client/auth-session';
import { errorMessage, thrownErrorMessage } from '@/lib/client/errors';
import { ParcelTracking, type ParcelShipment } from '@/components/ink/parcel-tracking';
import { trackHref } from '@/lib/tracking-stages';

// Print styles
const printStyles = `
  @media print {
    body { margin: 0; padding: 20px; }
    header, footer, .print\\:hidden, button, [data-announcement] { display: none !important; }
    main { margin: 0; padding: 0; }
    .max-w-4xl { max-width: 100%; }
    .grid { display: block !important; }
    .lg\\:col-span-2 { width: 100%; }
    .lg\\:col-span-1 { width: 100%; margin-top: 30px; }
    .sticky { position: static !important; }
    .flex { break-inside: avoid; }
  }
`;

interface Order {
  id: string;
  userId: number;
  userPhoneNumber?: string;
  items: any[];
  shippingAddress: any;
  paymentMethod: string;
  deliverySlot?: string;
  /** The instructions given with the order, when there are any. */
  instructions?: string;
  total: number;
  subtotal: number;
  deliveryCharges?: number;
  /** Outside the delivery area: the shop still sets the delivery charge (the total leaves it out). */
  deliveryChargePending?: boolean;
  /** 'pickup': collected from the shop's Outlet 1 (orders placed since courier delivery). */
  deliveryType?: 'delivery' | 'pickup';
  /** The parcel, once the shop has booked it with the courier. */
  shipment?: ParcelShipment;
  /** Only when the total was rounded to whole rupees (lib/bill.ts): what was added to or taken off. */
  roundingAdjustment?: number;
  tax?: number;
  status?: string;
  createdAt: string;
  /** Placed without an account (only on a guest's own order). */
  guest?: boolean;
  /** An online payment's status (lib/payments.ts); absent for cash on delivery. */
  paymentStatus?: string;
}

/** The token of a guest's order link (/order-confirmation/<id>#t=<token>); fragments never reach a server. */
function guestToken(): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.hash.slice(1)).get('t');
}

export default function OrderConfirmationPage() {
  const params = useParams();
  const orderId = params.orderId as string;
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<{ message: string; status?: number } | null>(null);
  const settings = useStoreSettings();
  const [attempt, setAttempt] = useState(0);
  const [guest, setGuest] = useState(false);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState('');

  // An order still awaiting its online payment: off to PayFast again (a new attempt).
  const payNow = async () => {
    setPaying(true);
    setPayError('');
    const problem = await goToPayment({ orderId, guestToken: guestToken() ?? undefined });
    if (problem) {
      setPayError(problem);
      setPaying(false);
    }
  };

  useEffect(() => {
    const loadOrder = { action: 'see this order' };
    const fetchOrder = async () => {
      setLoading(true);
      setLoadError(null);
      try {
        // A guest's order: the token of its link, sent in the body.
        const linkToken = guestToken();
        if (linkToken) {
          setGuest(true);
          const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/guest`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: linkToken }),
          });
          const data = await response.json().catch(() => null);
          if (response.ok) setOrder(data);
          else if (response.status !== 404) setLoadError({ message: errorMessage(response.status, data, loadOrder), status: response.status });
          return;
        }

        const token = await getAccessToken('customer');
        // Not logged in: the API would only answer 401, so ask to log in without the request.
        if (!token) {
          setLoadError({ message: errorMessage(401, null, loadOrder), status: 401 });
          return;
        }

        const response = await authFetch('customer', `/api/orders/${orderId}`, {
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        });
        const data = await response.json().catch(() => null);
        if (response.ok) {
          setOrder(data);
        } else if (response.status !== 404) {
          // A 404 is the "Order not found" state below; anything else can pass with another try.
          setLoadError({ message: errorMessage(response.status, data, loadOrder), status: response.status });
        }
      } catch (error) {
        setLoadError({ message: thrownErrorMessage(error, loadOrder) });
      } finally {
        setLoading(false);
      }
    };

    fetchOrder();
  }, [orderId, attempt]);

  if (loading) {
    return (
      <StoreShell>
        <ShellMessage>Loading order confirmation...</ShellMessage>
      </StoreShell>
    );
  }

  if (loadError) {
    return (
      <StoreShell>
        <div className="ink-container flex min-h-[40vh] flex-col items-center justify-center gap-5 py-16">
          <Notice tone="error" className="w-full max-w-[560px]">
            {loadError.message}{' '}
            {loadError.status === 401 && !guest ? (
              <Link href={`/login?redirect=${encodeURIComponent(`/order-confirmation/${orderId}`)}`} className={inkLink}>
                Log in
              </Link>
            ) : (
              <button type="button" onClick={() => setAttempt((count) => count + 1)} className={inkLink}>
                Try again
              </button>
            )}
          </Notice>
          {!guest && (
            <Link href="/orders" className={inkButton({ tone: 'outline', size: 'lg' })}>
              Go to my orders
            </Link>
          )}
        </div>
      </StoreShell>
    );
  }

  if (!order) {
    return (
      <StoreShell>
        <div className="ink-container flex min-h-[40vh] flex-col items-center justify-center gap-5 py-16 text-center">
          <h1 className="font-display text-[26px] font-black">Order not found</h1>
          <Link href="/products" className={inkButton({ tone: 'solid', size: 'lg' })}>
            Back to shopping
          </Link>
        </div>
      </StoreShell>
    );
  }

  return (
    <>
      <style>{printStyles}</style>
      <StoreShell mainClassName="print:bg-surface">
        {/* A pink banner on the page's blue, like the page heads (components/ink/page-head.tsx). */}
        <section>
          <div className="ink-container pt-4 lg:pt-[30px]">
            <div className="flex flex-col items-start gap-3 rounded-panel bg-pastel-pink px-5 py-8 shadow-(--shadow-card) sm:px-8 lg:py-10 xl:rounded-[30px] xl:px-12 print:bg-transparent print:px-0 print:shadow-none">
              <span className="flex size-14 items-center justify-center rounded-full bg-surface text-tint-green-ink">
                <CheckIcon size={28} />
              </span>
              <h1 className="font-display text-[28px] font-black leading-[1.1] tracking-[-0.02em] sm:text-[36px]">
                {order.paymentStatus === 'pending_payment'
                  ? 'Order awaiting payment'
                  : RELEASED.includes(order.paymentStatus ?? '')
                    ? 'Order cancelled'
                    : 'Order confirmed!'}
              </h1>
              <p className="text-[17px] text-ink-soft">
                {order.paymentStatus === 'pending_payment'
                  ? 'Pay online to confirm it: the order is held for you for a short while.'
                  : RELEASED.includes(order.paymentStatus ?? '')
                    ? 'It was not paid online in time, so nothing was charged.'
                    : 'Thank you for your order'}
              </p>
              <div className="flex flex-wrap items-center gap-3 text-[16px] text-ink-soft">
                <span>
                  Order ID: <span className="font-bold text-ink">{order.id}</span>
                </span>
                <OrderStatusPill status={order.status} />
                <PaymentStatusPill status={order.paymentStatus} />
              </div>
              {order.paymentStatus === 'pending_payment' && (
                <div className="flex flex-col gap-2 print:hidden">
                  <button type="button" onClick={payNow} disabled={paying} className={inkButton({ tone: 'solid', size: 'lg' })}>
                    {paying ? 'Opening PayFast…' : `Pay ${formatCurrency(order.total)} now`}
                  </button>
                  {payError && <Notice tone="error">{payError}</Notice>}
                </div>
              )}
              {settings?.whatsappConfirmation && order.status === 'pending' && !order.paymentStatus && (
                <p className="max-w-[60ch] text-[16px] text-ink">
                  We&apos;ll send you a WhatsApp message to confirm your order. Tap <span className="font-bold">Confirm</span> and we&apos;ll get it ready.
                </p>
              )}
            </div>
          </div>
        </section>

        <div className="ink-container flex flex-col gap-8 pb-20 pt-10">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
            <div className="flex flex-col gap-6">
              <Card>
                <CardHeader>
                  <CardTitle>Order items</CardTitle>
                </CardHeader>
                <CardContent>
                  <ul className="flex flex-col">
                    {order.items.map((item: any, index: number) => (
                      <li
                        key={`${item.id}-${index}`}
                        className="flex items-center justify-between gap-4 border-b border-line py-4 first:pt-0 last:border-b-0 last:pb-0"
                      >
                        <div className="flex flex-col gap-1">
                          <p className="text-[16px] font-bold">{item.name}</p>
                          <p className="text-[14px] text-ink-muted">Quantity: {item.quantity}</p>
                        </div>
                        <p className="shrink-0 font-display text-[17px] font-black">{formatCurrency(lineTotal(item.price, item.quantity))}</p>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>{order.deliveryType === 'pickup' ? 'Pickup from shop' : 'Shipping address'}</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-1 text-[16px] leading-[1.5] text-ink-soft">
                  {order.deliveryType === 'pickup' && <PickupDetails storeHours={settings?.storeHours} />}
                  {/* Some older orders were saved without an address; a pickup has the customer's details only. */}
                  {order.shippingAddress ? (
                    <>
                      <p className="font-bold text-ink">{order.shippingAddress.name}</p>
                      {order.deliveryType !== 'pickup' && (
                        <p>
                          {order.shippingAddress.address}
                          {order.shippingAddress.city && `, ${order.shippingAddress.city}`}
                          {order.shippingAddress.zipCode && ` ${order.shippingAddress.zipCode}`}
                        </p>
                      )}
                      {order.guest ? (
                        <>
                          <p>Phone: {order.shippingAddress.phone}</p>
                          {order.shippingAddress.email && <p>Email: {order.shippingAddress.email}</p>}
                        </>
                      ) : (
                        <>
                          {order.userPhoneNumber && <p>Phone: {order.userPhoneNumber}</p>}
                          <p>Email: {order.shippingAddress.email}</p>
                        </>
                      )}
                    </>
                  ) : (
                    <p>No shipping address was saved with this order. Please contact us if you need to change the delivery details.</p>
                  )}
                </CardContent>
              </Card>

              {order.instructions && (
                <Card>
                  <CardHeader>
                    <CardTitle>Your order instructions</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {/* Plain text as typed (React escapes it), line breaks kept. */}
                    <p className="whitespace-pre-wrap break-words text-[16px] leading-[1.5] text-ink-soft">{order.instructions}</p>
                  </CardContent>
                </Card>
              )}

              {order.shipment && (
                <Card>
                  <CardHeader>
                    <CardTitle>Your parcel</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ParcelTracking shipment={order.shipment} />
                  </CardContent>
                </Card>
              )}
            </div>

            <aside className="flex h-fit flex-col gap-5 rounded-card bg-surface shadow-(--shadow-card) p-5 sm:p-6 lg:sticky lg:top-28">
              <h2 className="font-display text-[18px] font-black">Order summary</h2>
              <dl className="flex flex-col gap-3 text-[16px]">
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-soft">Subtotal</dt>
                  <dd className="font-bold">{formatCurrency(order.subtotal)}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-soft">Delivery charges</dt>
                  <dd className="font-bold">
                    {order.deliveryType === 'pickup' && Number(order.deliveryCharges ?? 0) === 0
                      ? 'Free (pickup)'
                      : order.deliveryChargePending
                        ? 'To be confirmed by the shop'
                        : Number(order.deliveryCharges ?? 0) === 0
                          ? 'Free'
                          : formatCurrency(Number(order.deliveryCharges))}
                  </dd>
                </div>
                <RoundingRow amount={order.roundingAdjustment} />
                <div className="flex items-center justify-between gap-4 border-t-2 border-line-strong pt-4">
                  <dt className="font-bold">Total</dt>
                  <dd className="font-display text-[22px] font-black">
                    {formatCurrency(order.total)}
                    {order.deliveryChargePending && <span className="ml-1 font-sans text-[15px] font-normal text-ink-muted">+ delivery</span>}
                  </dd>
                </div>
              </dl>
              {order.deliveryChargePending && (
                <p role="status" className="rounded-[14px] bg-tint-amber px-3 py-2 text-[15px] text-ink">
                  Delivery charges will be discussed. The shopkeeper will tell you.
                </p>
              )}
              <dl className="flex flex-col gap-3 text-[15px]">
                <div className="flex flex-col gap-0.5 rounded-[14px] bg-tint-blue px-4 py-3">
                  <dt className="font-bold">Payment method</dt>
                  <dd className="text-ink-soft">{paymentMethodLabel(order.paymentMethod)}</dd>
                </div>
                {order.deliverySlot && (
                  <div className="flex flex-col gap-0.5 rounded-[14px] bg-tint-violet px-4 py-3">
                    <dt className="font-bold">
                      {order.deliverySlot === NORMAL_DELIVERY_SLOT || order.deliverySlot === PICKUP_SLOT ? 'Delivery' : 'Delivery time slot'}
                    </dt>
                    <dd className="text-ink-soft">{formatDeliverySlot(order.deliverySlot)}</dd>
                  </div>
                )}
              </dl>
            </aside>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row">
            {order.guest ? (
              <p className="text-[16px] text-ink-soft">Keep this page&apos;s link to check your order later.</p>
            ) : (
              <Link href="/orders" className={inkButton({ tone: 'solid', size: 'lg' })}>
                View my orders
              </Link>
            )}
            <Link href="/products" className={inkButton({ tone: 'outline', size: 'lg' })}>
              Continue shopping
            </Link>
            {order.deliveryType !== 'pickup' && (
              <Link href={trackHref(order.shipment?.trackingNumber)} className={inkButton({ tone: 'outline', size: 'lg' })}>
                Track your order
              </Link>
            )}
          </div>

          <div className="flex flex-col gap-3 rounded-card bg-surface shadow-(--shadow-card) p-6">
            <h2 className="font-display text-[18px] font-black">What happens next?</h2>
            <ul className="flex flex-col gap-2.5 text-[16px] text-ink-soft">
              {[
                order.guest ? "Keep this page's link: it is how you can see your order again" : 'You will receive a confirmation email shortly',
                'Our team will prepare your order for delivery',
                "You'll receive delivery updates via SMS or email",
                order.paymentStatus === 'paid'
                  ? 'Your payment was received online: nothing to pay on delivery'
                  : order.paymentStatus
                    ? 'Pay online to confirm the order'
                    : `Pay via ${paymentMethodLabel(order.paymentMethod).toLowerCase()} when your order arrives`,
              ].map((step) => (
                <li key={step} className="flex items-start gap-3">
                  <span className="mt-0.5 flex size-[22px] shrink-0 items-center justify-center rounded-full bg-pastel-butter text-pastel-navy">
                    <CheckIcon size={14} />
                  </span>
                  {step}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </StoreShell>
    </>
  );
}

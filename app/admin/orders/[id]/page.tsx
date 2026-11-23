'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { AdminMessage, AdminShell, AdminTitle, useAdminAllowed } from '@/components/ink/admin';
import { CourierCard } from '@/components/admin/courier-card';
import { Copy, MessageSquareText } from 'lucide-react';
import { inkButton, inkLink } from '@/components/ink/button';
import { WhatsAppIcon } from '@/components/ink/icons';
import { Field, NativeSelect } from '@/components/ink/form';
import { Input } from '@/components/ui/input';
import { Notice } from '@/components/ink/notice';
import { InkPill, OrderStatusPill, PaymentStatusPill } from '@/components/ink/pill';
import { ProductImage } from '@/components/ink/product-image';
import { useStoreSettings } from '@/hooks/use-store-settings';
import { authFetch } from '@/lib/client/auth-session';
import { directionsUrl, formatKm, googleMapsUrl } from '@/lib/client/delivery-location';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import { riderMessage, whatsappShareUrl } from '@/lib/client/rider-message';
import { formatOrderDay, formatOrderTime, normalizeOrderStatus, ORDER_STATUSES, paymentMethodLabel, saveOrderStatus } from '@/lib/client/orders';
import { isDeliveredStatus } from '@/lib/order-status';
import { bill, formatAdjustment, ROUNDING_LABEL } from '@/lib/bill';
import { formatCurrency } from '@/lib/currency';
import { toPaisa } from '@/lib/money';
import { formatDeliverySlot } from '@/lib/delivery-slots';
import { deliveryOptionLabel, type DeliveryOption } from '@/lib/delivery-options';
import { STORE_PIN } from '@/lib/store-contact';
import { cn } from '@/lib/utils';

// An order as it was placed (GET /api/admin/orders/:id): names, choices and prices are the order's
// own, so later product edits don't change what this page shows.

const LOAD_ORDER = {
  action: 'load this order',
  byStatus: {
    403: "You don't have permission to view this order.",
    404: 'This order could not be found.',
    500: "We couldn't load this order. Please try again.",
  },
};

interface OrderItem {
  id: number;
  productId: number | null;
  name: string;
  baseName: string;
  sizeName: string | null;
  color: string | null;
  purchase: 'single' | 'pack' | 'bulk';
  packSize: number | null;
  quantity: number;
  pieces: number;
  /** Staff's extra discount on a manual order's line: rupees off each unit, or a percentage, and the rupees it took. */
  extraDiscount?: { type: 'flat' | 'percent'; value: number; amount: number };
  unitPrice: number;
  originalPrice: number | null;
  lineTotal: number;
  sku: string | null;
  image: string | null;
  product: { exists: boolean; archived: boolean; slug: string | null };
}

interface OrderDetail {
  id: number;
  status: string;
  paymentMethod: string;
  deliverySlot: string;
  createdAt: string;
  updatedAt: string;
  subtotal: number;
  discount: number | null;
  deliveryCharges: number;
  /** total − (subtotal + delivery): only the total is rounded to whole rupees (lib/bill.ts). */
  roundingAdjustment: number;
  total: number;
  itemCount: number;
  pieceCount: number;
  customer: {
    id: number;
    name: string | null;
    email: string | null;
    phone: string | null;
    address: string | null;
    customerSince: string;
    /** When the customer closed the account: its email is a placeholder and its phone gone. */
    closedAt?: string;
  } | null;
  shippingAddress: { name: string; email: string | null; phone: string; address: string; city: string | null; zipCode: string | null } | null;
  /** Placed without an account: the shipping address holds the guest's details. */
  guest?: boolean;
  /** The pin delivery was priced by (pricing by distance), and its distance from the shop. */
  deliveryLocation?: { latitude: number; longitude: number; distanceKm: number | null; distanceSource?: 'road' | 'straight' | null } | null;
  /** Outside the delivery area: the shop sets the charge here; when it did. */
  deliveryChargePending?: boolean;
  deliveryChargeSetAt?: string | null;
  /** Normal or urgent delivery, within or outside the city, and the place searched for (newer orders). */
  deliveryOption?: DeliveryOption | null;
  deliveryZone?: 'within' | 'outside' | null;
  deliveryPlace?: string | null;
  /** The customer's WhatsApp confirmation (newer checkout orders, when WhatsApp is set up). */
  whatsapp?: WhatsAppState | null;
  /** Whether the site can send WhatsApp confirmations ("Resend confirmation"). */
  whatsappEnabled?: boolean;
  /** The customer's instructions for the order, as plain text; null when none were given. */
  instructions?: string | null;
  /** An online payment (PayFast): its status, when it was paid, and each attempt; null for cash on delivery. */
  payment?: {
    status: string;
    paidAt: string | null;
    attempts?: {
      reference: string;
      method: string;
      amount: number;
      status: string;
      providerReference: string | null;
      paidWith: string | null;
      startedAt: string;
      completedAt: string | null;
      /** A refund recorded by staff (made in PayFast's portal). */
      refund?: { amount: number; note: string | null; at: string | null } | null;
    }[];
  } | null;
  items: OrderItem[];
}

type PaymentAttempt = NonNullable<NonNullable<OrderDetail['payment']>['attempts']>[number];

/**
 * Records a refund made in PayFast's merchant portal on a paid attempt (POST
 * /api/admin/orders/:id/payments/:reference/refund): how much and a note. Nothing here moves money.
 */
function RefundRecorder({ orderId, attempt, onSaved }: { orderId: number; attempt: PaymentAttempt; onSaved: (attempts: PaymentAttempt[]) => void }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  if (!['paid', 'paid_duplicate', 'paid_late'].includes(attempt.status)) return null;

  const save = async () => {
    setError('');
    setSaving(true);
    try {
      const response = await authFetch('admin', `/api/admin/orders/${orderId}/payments/${encodeURIComponent(attempt.reference)}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: amount.trim(), note }),
      });
      if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, { action: 'record the refund' }));
      onSaved(((await response.json()) as { attempts: PaymentAttempt[] }).attempts);
      setOpen(false);
    } catch (failure) {
      setError(thrownErrorMessage(failure, { action: 'record the refund' }));
    } finally {
      setSaving(false);
    }
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={cn(inkLink, 'self-start text-[14px]')}>
        {attempt.refund ? 'Correct the refund record' : 'Record a refund'}
      </button>
    );
  }
  const id = `refund-${attempt.reference}`;
  return (
    <div className="mt-2 flex flex-col gap-3">
      <p className="text-[13px] text-ink-muted">Make the refund in PayFast&apos;s merchant portal first; this only records it here.</p>
      <Field label="Amount refunded (₨)" htmlFor={`${id}-amount`}>
        <Input id={`${id}-amount`} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} className="max-w-[200px]" />
      </Field>
      <Field label="Note" htmlFor={`${id}-note`} hint="Optional: why, and PayFast's refund reference.">
        <Input id={`${id}-note`} value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} />
      </Field>
      {error && <p className="text-[14px] font-bold text-sale">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={save} disabled={saving} className={inkButton({ tone: 'solid', size: 'card' })}>
          {saving ? 'Saving...' : 'Save refund'}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={inkButton({ tone: 'control', size: 'card' })}>
          Cancel
        </button>
      </div>
    </div>
  );
}

const ATTEMPT_LABELS: Record<string, string> = {
  initiated: 'Started',
  paid: 'Paid',
  failed: 'Failed',
  cancelled: 'Cancelled',
  expired: 'Expired',
  paid_duplicate: 'Paid twice: refund it in the PayFast portal',
  paid_late: 'Paid after the order was cancelled: refund it, or call the customer',
};

const card = 'flex min-w-0 flex-col gap-4 rounded-card border border-line bg-surface p-4 sm:p-5';

/** The order's WhatsApp confirmation: where it stands, why it failed, the tries and Meta's delivery report. */
interface WhatsAppState {
  status: 'sent' | 'failed' | 'confirmed' | 'declined' | null;
  confirmedAt: string | null;
  error?: string | null;
  attempts?: number;
  lastAttemptAt?: string | null;
  delivery?: 'sent' | 'delivered' | 'read' | 'failed' | null;
}

/** Where the customer's WhatsApp confirmation stands, for the admin. */
function whatsappLabel(whatsapp: WhatsAppState): string {
  if (whatsapp.status === 'confirmed') return `Confirmed by the customer${whatsapp.confirmedAt ? `, ${formatOrderTime(whatsapp.confirmedAt)}` : ''}`;
  if (whatsapp.status === 'declined') return 'The customer tapped Cancel: please call them';
  if (whatsapp.status === 'failed') return "Couldn't be sent: please confirm by phone";
  if (whatsapp.delivery === 'read') return 'Read by the customer, waiting for an answer';
  if (whatsapp.delivery === 'delivered') return 'Delivered to the customer, waiting for an answer';
  return 'Sent, waiting for the customer';
}

/**
 * The order's WhatsApp confirmation, and "Resend confirmation" while the order is pending and the
 * customer hasn't answered (POST /api/admin/orders/:id/whatsapp, which answers once Meta has).
 */
function WhatsAppConfirmation({
  orderId,
  orderStatus,
  whatsapp,
  enabled,
  onChange,
}: {
  orderId: number;
  orderStatus: string;
  whatsapp: WhatsAppState | null;
  enabled: boolean;
  onChange: (whatsapp: WhatsAppState | null) => void;
}) {
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const answered = whatsapp?.status === 'confirmed' || whatsapp?.status === 'declined';
  const canResend = enabled && normalizeOrderStatus(orderStatus) === 'pending' && !answered;
  if (!whatsapp && !canResend) {
    return enabled ? null : (
      <Detail label="WhatsApp confirmation">
        <span className="text-ink-muted">Off: WhatsApp isn&apos;t set up on this site.</span>
      </Detail>
    );
  }
  const resend = async () => {
    setSending(true);
    setNotice(null);
    try {
      const response = await authFetch('admin', `/api/admin/orders/${orderId}/whatsapp`, { method: 'POST' });
      if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, { action: 'send the confirmation' }));
      const data: { result: 'sent' | 'failed'; error: string | null; whatsapp: WhatsAppState | null } = await response.json();
      onChange(data.whatsapp);
      setNotice(
        data.result === 'sent'
          ? { tone: 'success', text: 'Confirmation sent on WhatsApp.' }
          : { tone: 'error', text: data.error ?? "The confirmation couldn't be sent." },
      );
    } catch (failure) {
      setNotice({ tone: 'error', text: thrownErrorMessage(failure, { action: 'send the confirmation' }) });
    } finally {
      setSending(false);
    }
  };
  return (
    <div className="flex min-w-0 flex-col gap-2 min-[480px]:col-span-2 lg:col-span-1">
      <Detail label="WhatsApp confirmation">
        {whatsapp ? whatsappLabel(whatsapp) : 'Not sent yet'}
        {whatsapp?.error && whatsapp.status === 'failed' && <span className="mt-1 block text-[14px] text-sale">Reason: {whatsapp.error}</span>}
        {whatsapp && (whatsapp.attempts ?? 0) > 0 && (
          <span className="mt-1 block text-[13px] text-ink-muted">
            {whatsapp.attempts} {whatsapp.attempts === 1 ? 'try' : 'tries'}
            {whatsapp.lastAttemptAt ? `, last ${formatOrderTime(whatsapp.lastAttemptAt)}` : ''}
          </span>
        )}
      </Detail>
      {canResend && (
        <button type="button" onClick={resend} disabled={sending} className={inkButton({ tone: 'outline', size: 'card', className: 'w-fit' })}>
          <WhatsAppIcon size={16} aria-hidden="true" />
          {sending ? 'Sending...' : whatsapp ? 'Resend confirmation' : 'Send confirmation'}
        </button>
      )}
      {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
    </div>
  );
}
const heading = 'font-display text-[17px] font-semibold leading-tight';

/** Rupees with at most 2 decimals, 0 or more (the backend's rule). */
const CHARGE_PATTERN = /^\d{1,6}(\.\d{1,2})?$/;

/**
 * The delivery charge of an order placed outside the delivery area, set by staff once agreed with the
 * customer (POST /api/admin/orders/:id/delivery-charge), or corrected later; the backend works the bill
 * out again (only the total rounded). Not for orders paid online, delivered or cancelled.
 */
function DeliveryChargeEditor({
  order,
  onSaved,
}: {
  order: OrderDetail;
  onSaved: (saved: Pick<OrderDetail, 'deliveryCharges' | 'roundingAdjustment' | 'total'>) => void;
}) {
  const pending = order.deliveryChargePending === true;
  const [open, setOpen] = useState(pending);
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState('');
  if (order.payment || ['delivered', 'cancelled'].includes(order.status)) return null;
  const valid = CHARGE_PATTERN.test(amount.trim());
  const preview = valid ? bill(order.subtotal, amount.trim()) : null;

  const save = async () => {
    setError('');
    setSaved('');
    if (!valid) {
      setError('Enter the delivery charge in rupees, 0 or more, with at most 2 decimals.');
      return;
    }
    setSaving(true);
    try {
      const response = await authFetch('admin', `/api/admin/orders/${order.id}/delivery-charge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deliveryCharges: amount.trim() }),
      });
      if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, { action: 'set the delivery charge' }));
      const data = (await response.json()) as { deliveryCharges: number; roundingAdjustment: number; total: number };
      onSaved(data);
      setSaved(`Saved. The total is now ${formatCurrency(data.total)}.`);
      setAmount('');
      setOpen(false);
    } catch (failure) {
      setError(thrownErrorMessage(failure, { action: 'set the delivery charge' }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-4">
      {pending && (
        <Notice tone="warning" title="Delivery charge to be confirmed">
          The customer is outside the delivery area. Agree the charge with them, then enter it here: the total is worked out again.
        </Notice>
      )}
      {saved && <Notice tone="success">{saved}</Notice>}
      {open ? (
        <div className="flex flex-col gap-3">
          <Field
            label="Delivery charge (₨)"
            htmlFor="set-delivery-charge"
            hint={preview?.total != null ? `New total: ${formatCurrency(preview.total)}` : undefined}
          >
            <Input id="set-delivery-charge" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} className="max-w-[200px]" />
          </Field>
          {error && <p className="text-[14px] font-bold text-sale">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={save} disabled={saving} className={inkButton({ tone: 'solid', size: 'card' })}>
              {saving ? 'Saving...' : 'Set delivery charge'}
            </button>
            {!pending && (
              <button type="button" onClick={() => setOpen(false)} className={inkButton({ tone: 'control', size: 'card' })}>
                Cancel
              </button>
            )}
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className={cn(inkLink, 'self-start text-[14px]')}>
          Correct the delivery charge
        </button>
      )}
    </div>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-[14px] text-ink-muted">{label}</dt>
      <dd className="break-words text-[15px] text-ink">{children}</dd>
    </div>
  );
}

/** The delivery details for the rider: open WhatsApp with them, or copy them. */
function RiderShare({ message }: { message: string }) {
  const [copied, setCopied] = useState('');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied('Copied. Paste it into the chat with the rider.');
    } catch {
      setCopied("Couldn't copy here. Use Share on WhatsApp instead.");
    }
  };
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-4">
      <p className="text-[14px] font-bold text-ink">Send to the rider</p>
      <div className="flex flex-wrap gap-2">
        <a href={whatsappShareUrl(message)} target="_blank" rel="noreferrer" className={inkButton({ tone: 'solid', size: 'md' })}>
          <WhatsAppIcon size={18} aria-hidden="true" />
          Share on WhatsApp
        </a>
        <button type="button" onClick={copy} className={inkButton({ tone: 'outline', size: 'md' })}>
          <Copy size={18} aria-hidden="true" />
          Copy message
        </button>
      </div>
      <p role="status" className="text-[14px] text-ink-muted">
        {copied}
      </p>
    </div>
  );
}

function SummaryRow({ label, value, strong = false, tone }: { label: string; value: ReactNode; strong?: boolean; tone?: string }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-4', strong && 'border-t border-line pt-3')}>
      <dt className={cn(strong ? 'font-bold text-ink' : 'text-ink-soft')}>{label}</dt>
      <dd className={cn('whitespace-nowrap', strong ? 'font-display text-[18px] font-semibold' : 'font-bold', tone)}>{value}</dd>
    </div>
  );
}

function ItemRow({ item, index }: { item: OrderItem; index: number }) {
  const discounted = item.originalPrice !== null && item.originalPrice > item.unitPrice;
  const unit = item.purchase === 'pack' ? 'pack' : 'piece';
  return (
    <li className="flex gap-3 border-b border-line py-4 first:pt-0 last:border-b-0 last:pb-0 sm:gap-4">
      <ProductImage
        name={item.baseName}
        image={item.image}
        index={index}
        alt={item.baseName}
        iconSize={34}
        sizes="80px"
        className="size-16 shrink-0 overflow-hidden rounded-[8px] sm:size-20"
      />
      <div className="flex min-w-0 grow flex-col gap-2">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="font-bold leading-snug">{item.baseName}</span>
            {item.product.exists && !item.product.archived && item.productId !== null ? (
              <Link href={`/admin/products/${item.productId}`} className={cn(inkLink, 'w-fit text-[14px]')}>
                View product
              </Link>
            ) : (
              <span className="text-[14px] text-ink-muted">
                {item.product.archived ? 'This product was deleted (archived).' : 'This product no longer exists.'}
              </span>
            )}
          </div>
          <span className="font-display text-[17px] font-bold" aria-label={`Line total ${formatCurrency(item.lineTotal)}`}>
            {formatCurrency(item.lineTotal)}
          </span>
        </div>

        <ul className="flex flex-wrap gap-1.5" aria-label="What was chosen">
          {item.sizeName && (
            <li>
              <InkPill tone="blue">Size: {item.sizeName}</InkPill>
            </li>
          )}
          {item.color && (
            <li>
              <InkPill tone="violet">Color: {item.color}</InkPill>
            </li>
          )}
          <li>
            <InkPill tone={item.purchase === 'single' ? 'stone' : 'amber'}>
              {item.purchase === 'pack' ? `Pack of ${item.packSize}` : item.purchase === 'bulk' ? 'Bulk' : 'Single piece'}
            </InkPill>
          </li>
          {item.sku && (
            <li>
              <InkPill tone="stone">SKU: {item.sku}</InkPill>
            </li>
          )}
        </ul>

        <p className="flex flex-wrap items-baseline gap-x-2 text-[15px] text-ink-soft">
          <span>
            {item.quantity} × <span className={cn('font-bold', discounted ? 'text-brand-strong' : 'text-ink')}>{formatCurrency(item.unitPrice)}</span> per{' '}
            {unit}
          </span>
          {discounted && (
            <span>
              <s aria-label={`Before discount ${formatCurrency(item.originalPrice!)}`}>{formatCurrency(item.originalPrice!)}</s>
            </span>
          )}
          {item.purchase === 'pack' && (
            <span className="text-[14px] text-ink-muted">
              ({item.pieces} {item.pieces === 1 ? 'piece' : 'pieces'})
            </span>
          )}
        </p>
        {item.extraDiscount && (
          <p className="text-[14px] font-bold text-brand-strong">
            Extra discount: {item.extraDiscount.type === 'percent' ? `${item.extraDiscount.value}%` : formatCurrency(item.extraDiscount.value)} (
            {formatCurrency(item.extraDiscount.amount)} off each {unit})
          </p>
        )}
      </div>
    </li>
  );
}

export default function AdminOrderPage() {
  const params = useParams();
  // Only for those who see orders: nobody else's browser asks for this one.
  const allowed = useAdminAllowed('order.show');
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const settings = useStoreSettings();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [statusError, setStatusError] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);

  useEffect(() => {
    if (!allowed) return;
    let active = true;
    (async () => {
      try {
        const response = await authFetch('admin', `/api/admin/orders/${encodeURIComponent(String(params.id))}`);
        if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, LOAD_ORDER));
        const loaded: OrderDetail = await response.json();
        if (active) setOrder(loaded);
      } catch (failure) {
        if (active) setError(thrownErrorMessage(failure, LOAD_ORDER));
      }
    })();
    return () => {
      active = false;
    };
  }, [params.id, attempt, allowed]);

  const changeStatus = async (next: string) => {
    if (!order) return;
    setStatusError('');
    setSavingStatus(true);
    try {
      await saveOrderStatus(order.id, next);
      setOrder({ ...order, status: next });
    } catch (failure) {
      setStatusError(thrownErrorMessage(failure, { action: 'update the order status' }));
    } finally {
      setSavingStatus(false);
    }
  };

  const address = order?.shippingAddress;
  const pin = order?.deliveryLocation ? { lat: order.deliveryLocation.latitude, lng: order.deliveryLocation.longitude } : null;
  const shop = settings?.storeLocation ?? STORE_PIN;

  return (
    <AdminShell requires="order.show">
      <AdminTitle
        back={{ href: '/admin/orders', label: 'All orders' }}
        title={order ? `Order #${order.id}` : 'Order'}
        lead={order ? `Placed ${formatOrderTime(order.createdAt)}` : undefined}
        actions={
          order && (
            <div className="flex items-center gap-3">
              <OrderStatusPill status={normalizeOrderStatus(order.status)} />
              {/* An online order moves along once paid (the backend refuses otherwise). */}
              {order.payment && order.payment.status !== 'paid' ? null : (
                <NativeSelect
                  aria-label={`Status of order ${order.id}`}
                  value={normalizeOrderStatus(order.status)}
                  onChange={(event) => changeStatus(event.target.value)}
                  // Delivered is final: the backend and the database refuse any change.
                  disabled={savingStatus || isDeliveredStatus(order.status)}
                  aria-describedby={isDeliveredStatus(order.status) ? 'status-final' : undefined}
                  className="min-w-[150px]"
                >
                  {ORDER_STATUSES.map((entry) => (
                    <option key={entry.value} value={entry.value}>
                      {entry.label}
                    </option>
                  ))}
                </NativeSelect>
              )}
              {isDeliveredStatus(order.status) && (
                <span id="status-final" className="text-[13px] text-ink-muted">
                  Delivered orders can&apos;t be changed.
                </span>
              )}
            </div>
          )
        }
      />

      {error ? (
        <Notice tone="error">
          {error}{' '}
          <button
            type="button"
            onClick={() => {
              setError('');
              setAttempt((count) => count + 1);
            }}
            className={inkLink}
          >
            Try again
          </button>
        </Notice>
      ) : !order ? (
        <AdminMessage>Loading order...</AdminMessage>
      ) : (
        <>
          {statusError && <Notice tone="error">{statusError}</Notice>}

          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
            <div className="flex min-w-0 flex-col gap-5">
              {order.instructions && (
                <section aria-labelledby="instructions-heading" className={cn(card, 'bg-tint-amber')}>
                  <h2 id="instructions-heading" className={cn(heading, 'flex items-center gap-2')}>
                    <MessageSquareText size={20} aria-hidden="true" className="text-tint-amber-ink" />
                    Order instructions
                  </h2>
                  {/* Plain text as the customer typed it (React escapes it), line breaks kept. */}
                  <p className="whitespace-pre-wrap break-words text-[16px] leading-[1.55] text-ink">{order.instructions}</p>
                </section>
              )}
              <section aria-labelledby="items-heading" className={card}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 id="items-heading" className={heading}>
                    Ordered items
                  </h2>
                  <span className="text-[14px] text-ink-muted">
                    {order.itemCount} {order.itemCount === 1 ? 'unit' : 'units'} · {order.pieceCount} {order.pieceCount === 1 ? 'piece' : 'pieces'}
                  </span>
                </div>
                <ul className="flex flex-col">
                  {order.items.map((item, index) => (
                    <ItemRow key={item.id} item={item} index={index} />
                  ))}
                </ul>
              </section>
            </div>

            <div className="flex min-w-0 flex-col gap-5 lg:sticky lg:top-6">
              <section aria-labelledby="summary-heading" className={card}>
                <h2 id="summary-heading" className={heading}>
                  Summary
                </h2>
                <dl className="flex flex-col gap-2.5 text-[15px]">
                  <SummaryRow label="Subtotal" value={formatCurrency(order.subtotal)} />
                  {order.discount !== null && order.discount > 0 && (
                    <SummaryRow label="Discount" value={`− ${formatCurrency(order.discount)}`} tone="text-brand-strong" />
                  )}
                  <SummaryRow
                    label="Delivery"
                    value={
                      order.deliveryChargePending
                        ? 'To be confirmed'
                        : `${order.deliveryCharges > 0 ? formatCurrency(order.deliveryCharges) : 'Free'}${
                            order.deliveryLocation?.distanceKm != null ? ` (${formatKm(order.deliveryLocation.distanceKm)} km)` : ''
                          }`
                    }
                  />
                  {toPaisa(order.roundingAdjustment ?? 0) !== 0 && (
                    <SummaryRow label={ROUNDING_LABEL} value={formatAdjustment(order.roundingAdjustment)} tone="text-ink-muted" />
                  )}
                  <SummaryRow label="Total" value={formatCurrency(order.total)} strong />
                </dl>
                {order.discount !== null && order.discount > 0 && (
                  <p className="text-[13px] text-ink-muted">The subtotal already has the discount taken off.</p>
                )}
                <DeliveryChargeEditor
                  order={order}
                  onSaved={(saved) => {
                    setOrder((current) => (current ? { ...current, ...saved, deliveryChargePending: false } : current));
                    // A charge set for the first time sends the WhatsApp confirmation just after the answer: read it again.
                    if (order.deliveryChargePending && order.whatsappEnabled) setTimeout(() => setAttempt((count) => count + 1), 3000);
                  }}
                />
                <dl className="grid grid-cols-1 gap-3 border-t border-line pt-4 min-[480px]:grid-cols-2 lg:grid-cols-1">
                  <Detail label="Payment">
                    <span className="flex flex-wrap items-center gap-2">
                      {paymentMethodLabel(order.paymentMethod)}
                      <PaymentStatusPill status={order.payment?.status} />
                    </span>
                  </Detail>
                  {order.payment?.paidAt && <Detail label="Paid">{formatOrderTime(order.payment.paidAt)}</Detail>}
                  <WhatsAppConfirmation
                    orderId={order.id}
                    orderStatus={order.status}
                    whatsapp={order.whatsapp ?? null}
                    enabled={order.whatsappEnabled === true}
                    onChange={(whatsapp) => setOrder((current) => (current ? { ...current, whatsapp } : current))}
                  />
                  {order.deliveryOption && (
                    <Detail label="Delivery">
                      {deliveryOptionLabel(order.deliveryOption)}
                      {order.deliveryZone ? (order.deliveryZone === 'within' ? ', within the city' : ', outside the city') : ''}
                      {order.deliveryChargePending ? ', outside the delivery area' : ''}
                    </Detail>
                  )}
                  <Detail label={order.deliveryOption === 'normal' ? 'Delivery time' : 'Delivery slot'}>{formatDeliverySlot(order.deliverySlot)}</Detail>
                  {order.updatedAt !== order.createdAt && <Detail label="Last updated">{formatOrderTime(order.updatedAt)}</Detail>}
                </dl>
                {order.payment?.attempts && order.payment.attempts.length > 0 && (
                  <div className="flex flex-col gap-2 border-t border-line pt-4">
                    <h3 className="text-[14px] font-bold text-ink">PayFast attempts</h3>
                    <ul aria-label="PayFast attempts" className="flex flex-col gap-2 text-[14px]">
                      {order.payment.attempts.map((attempt) => (
                        <li key={attempt.reference} className="flex flex-col gap-0.5 rounded-[8px] bg-paper px-3 py-2">
                          <span className="font-bold text-ink">{ATTEMPT_LABELS[attempt.status] ?? attempt.status}</span>
                          <span className="break-all text-ink-soft">
                            {attempt.reference}
                            {attempt.providerReference ? ` · PayFast ${attempt.providerReference}` : ''}
                            {attempt.paidWith ? ` · ${attempt.paidWith}` : ''}
                          </span>
                          <span className="text-ink-muted">
                            {formatCurrency(attempt.amount)} · started {formatOrderTime(attempt.startedAt)}
                            {attempt.completedAt ? `, ended ${formatOrderTime(attempt.completedAt)}` : ''}
                          </span>
                          {attempt.refund && (
                            <span className="font-bold text-tint-amber-ink">
                              Refunded {formatCurrency(attempt.refund.amount)}
                              {attempt.refund.at ? ` on ${formatOrderTime(attempt.refund.at)}` : ''}
                              {attempt.refund.note ? `: ${attempt.refund.note}` : ''}
                            </span>
                          )}
                          <RefundRecorder
                            orderId={order.id}
                            attempt={attempt}
                            onSaved={(attempts) =>
                              setOrder((current) => (current?.payment ? { ...current, payment: { ...current.payment, attempts } } : current))
                            }
                          />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>

              <section aria-labelledby="customer-heading" className={card}>
                <h2 id="customer-heading" className={heading}>
                  Customer
                </h2>
                {order.guest ? (
                  <dl className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-1">
                    <div>
                      <InkPill tone="violet">Guest</InkPill>
                      <p className="mt-1 text-[14px] text-ink-muted">Ordered without an account.</p>
                    </div>
                    <Detail label="Name">{address?.name || 'Not given'}</Detail>
                    <Detail label="Phone">
                      {address?.phone ? (
                        <a href={`tel:${address.phone}`} className={inkLink}>
                          {address.phone}
                        </a>
                      ) : (
                        'Not given'
                      )}
                    </Detail>
                    <Detail label="Email">
                      {address?.email ? (
                        <a href={`mailto:${address.email}`} className={inkLink}>
                          {address.email}
                        </a>
                      ) : (
                        'Not given'
                      )}
                    </Detail>
                  </dl>
                ) : order.customer?.closedAt ? (
                  <dl className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-1">
                    <div>
                      <InkPill tone="stone">Account closed</InkPill>
                      <p className="mt-1 text-[14px] text-ink-muted">
                        Closed by the customer on {formatOrderDay(order.customer.closedAt)}. Its email and phone were removed; the delivery address below keeps
                        the details given with this order.
                      </p>
                    </div>
                    <Detail label="Name">{order.customer.name || 'Not given'}</Detail>
                    <Detail label="Customer since">{formatOrderDay(order.customer.customerSince)}</Detail>
                  </dl>
                ) : order.customer ? (
                  <dl className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-1">
                    <Detail label="Name">{order.customer.name || 'Not given'}</Detail>
                    <Detail label="Email">
                      {order.customer.email ? (
                        <a href={`mailto:${order.customer.email}`} className={inkLink}>
                          {order.customer.email}
                        </a>
                      ) : (
                        'Not given'
                      )}
                    </Detail>
                    <Detail label="Phone">
                      {order.customer.phone ? (
                        <a href={`tel:${order.customer.phone}`} className={inkLink}>
                          {order.customer.phone}
                        </a>
                      ) : (
                        'Not given'
                      )}
                    </Detail>
                    <Detail label="Customer since">{formatOrderDay(order.customer.customerSince)}</Detail>
                  </dl>
                ) : (
                  <p className="text-ink-muted">The customer&apos;s account no longer exists.</p>
                )}
              </section>

              <section aria-labelledby="delivery-heading" className={card}>
                <h2 id="delivery-heading" className={heading}>
                  Delivery address
                </h2>
                {address ? (
                  <dl className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-1">
                    <Detail label="Name">{address.name}</Detail>
                    <Detail label="Phone">
                      <a href={`tel:${address.phone}`} className={inkLink}>
                        {address.phone}
                      </a>
                    </Detail>
                    <Detail label="Email">
                      {address.email ? (
                        <a href={`mailto:${address.email}`} className={inkLink}>
                          {address.email}
                        </a>
                      ) : (
                        'Not given'
                      )}
                    </Detail>
                    <Detail label="Address">
                      {address.address}
                      {address.city ? `, ${address.city}` : ''}
                      {address.zipCode ? ` ${address.zipCode}` : ''}
                    </Detail>
                    {order.deliveryPlace && <Detail label="Place picked">{order.deliveryPlace}</Detail>}
                    {pin && (
                      <Detail label="Pin on the map">
                        {order.deliveryLocation?.distanceKm != null && (
                          <>
                            {formatKm(order.deliveryLocation.distanceKm)} km{' '}
                            {order.deliveryLocation.distanceSource === 'straight' ? 'from the shop' : 'by road from the shop'} ·{' '}
                          </>
                        )}
                        <a href={googleMapsUrl(pin)} target="_blank" rel="noreferrer" className={inkLink}>
                          Open in Google Maps
                        </a>
                        {' · '}
                        <a href={directionsUrl(shop, pin)} target="_blank" rel="noreferrer" className={inkLink}>
                          Directions from the shop
                        </a>
                      </Detail>
                    )}
                  </dl>
                ) : (
                  <p className="text-ink-muted">No delivery address was saved with this order.</p>
                )}
                <RiderShare
                  message={riderMessage({ ...order, deliverySlot: formatDeliverySlot(order.deliverySlot), shippingAddress: address ?? null }, shop)}
                />
              </section>

              <CourierCard orderId={order.id} />
            </div>
          </div>
        </>
      )}
    </AdminShell>
  );
}

'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { AdminPagination, AdminShell, AdminTitle, useAdminAllowed } from '@/components/ink/admin';
import { inkButton, inkLink } from '@/components/ink/button';
import { Field, NativeSelect } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { InkPill, OrderStatusPill, PaymentStatusPill } from '@/components/ink/pill';
import { inkPanel, inkTable } from '@/components/ink/table';
import { authFetch } from '@/lib/client/auth-session';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import { formatOrderTime, normalizeOrderStatus, ORDER_STATUSES, paymentMethodLabel, saveOrderStatus } from '@/lib/client/orders';
import { stageOf } from '@/lib/tracking-stages';
import { DELIVERED_FINAL_MESSAGE, isDeliveredStatus } from '@/lib/order-status';
import { formatCurrency } from '@/lib/currency';
import { sumMoney } from '@/lib/money';
import { formatDeliverySlot } from '@/lib/delivery-slots';
import { cn } from '@/lib/utils';

const LOAD_ORDERS = { action: 'load the orders' };
const PER_PAGE = 10;
const STATUSES = ORDER_STATUSES;

interface Order {
  id: string;
  userPhoneNumber?: string | null;
  shippingAddress?: { name?: string; phone?: string; address?: string } | null;
  total: number | string;
  createdAt: string;
  items: { name?: string; quantity?: number }[];
  status?: string;
  deliverySlot?: string;
  /** Placed without an account (the shipping address holds the guest's details). */
  guest?: boolean;
  /** The customer's instructions, when they gave any (read in full on the order's page). */
  instructions?: string;
  paymentMethod?: string | null;
  /** An online payment's status (lib/payments.ts); absent for cash on delivery. */
  paymentStatus?: string | null;
  /** Outside the delivery area: the shop still sets the delivery charge (on the order's page). */
  deliveryChargePending?: boolean;
  /** 'pickup': collected from the shop (orders placed since courier delivery). */
  deliveryType?: 'delivery' | 'pickup';
  /** Booked with the courier: the tracking number, the courier's last words and when (order tracking). */
  shipment?: { trackingNumber: string; status: string | null; updatedAt?: string };
  /** The latest courier booking failed (admins only). */
  courierBooking?: { status: 'failed'; error: string | null; needsAttention: boolean };
}

/** The order's parcel: its tracking number, Leopards' last status and when; or a failed booking. */
function courierMark(order: Order) {
  if (order.courierBooking) {
    return (
      <span className="flex" title={order.courierBooking.error ?? undefined}>
        <InkPill tone="rose">Booking failed</InkPill>
      </span>
    );
  }
  if (!order.shipment) return null;
  const returned = stageOf(order.shipment.status) === 'returned';
  return (
    <span className="flex flex-col items-start gap-1 text-[14px] text-ink-muted" data-testid="courier-mark">
      {returned && <InkPill tone="rose">Returned</InkPill>}
      <span>
        CN <span className="font-bold text-ink">{order.shipment.trackingNumber}</span>
        {order.shipment.status ? ` · ${order.shipment.status}` : ''}
        {order.shipment.updatedAt ? ` · ${formatOrderTime(order.shipment.updatedAt)}` : ''}
      </span>
    </span>
  );
}

/** The order's payment: its method, an online payment's status, and a delivery charge still to set. */
function paymentCell(order: Order) {
  return (
    <span className="flex flex-col items-start gap-1">
      <span className="text-[14px] text-ink-soft">{paymentMethodLabel(order.paymentMethod)}</span>
      <PaymentStatusPill status={order.paymentStatus} />
      {order.deliveryChargePending && <InkPill tone="amber">Delivery charge to confirm</InkPill>}
      {order.deliveryType === 'pickup' && <InkPill tone="violet">Pickup</InkPill>}
    </span>
  );
}

/** An online order not paid (awaiting payment, or released): no money yet, nothing to deliver. */
const unpaidOnline = (order: Order) => Boolean(order.paymentStatus) && order.paymentStatus !== 'paid';

const PAYMENT_FILTERS = [
  { value: 'all', label: 'All payments' },
  { value: 'cod', label: 'Cash on delivery' },
  { value: 'online', label: 'Online (any)' },
  { value: 'pending_payment', label: 'Awaiting payment' },
  { value: 'paid', label: 'Paid online' },
  { value: 'failed', label: 'Payment failed' },
  { value: 'cancelled', label: 'Payment cancelled' },
  { value: 'expired', label: 'Payment expired' },
] as const;

/** A guest order's mark and phone, next to the customer's name. */
function guestMark(order: Order) {
  if (!order.guest) return null;
  return (
    <span className="flex flex-wrap items-center gap-2">
      <InkPill tone="violet">Guest</InkPill>
      {order.shippingAddress?.phone && <span className="text-[14px] text-ink-muted">{order.shippingAddress.phone}</span>}
    </span>
  );
}

/** Marks an order that came with the customer's instructions. */
function instructionsMark(order: Order) {
  if (!order.instructions) return null;
  return (
    <span className="flex">
      <InkPill tone="amber">Instructions</InkPill>
    </span>
  );
}

const statusOf = (order: Order) => normalizeOrderStatus(order.status);
const orderHref = (order: Order) => `/admin/orders/${order.id}`;
const totalOf = (order: Order) => Number(order.total) || 0;

export default function AdminOrdersPage() {
  // Only for those who see orders: nobody else's browser asks for them.
  const allowed = useAdminAllowed('order.index');
  const [orders, setOrders] = useState<Order[]>([]);
  // Every order in the date range (all statuses), for the revenue breakdown.
  const [inRange, setInRange] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('all');
  const [payment, setPayment] = useState('all');
  // Only orders whose delivery charge the shop still sets (outside the delivery area).
  const [chargePending, setChargePending] = useState(false);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ totalPages: 1, totalCount: 0 });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [reload, setReload] = useState(0);

  // The dashboard links here with ?status=pending.
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const requested = query.get('status');
    if (requested && STATUSES.some((entry) => entry.value === requested)) setStatus(requested);
    if (query.get('deliveryCharge') === 'pending') setChargePending(true);
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready || !allowed) return;
    let active = true;
    const dates = new URLSearchParams();
    if (startDate) dates.set('startDate', startDate);
    if (endDate) dates.set('endDate', endDate);
    const listed = new URLSearchParams(dates);
    listed.set('page', String(page));
    listed.set('perPage', String(PER_PAGE));
    if (status !== 'all') listed.set('status', status);
    if (payment !== 'all') listed.set('paymentStatus', payment);
    if (chargePending) listed.set('deliveryCharge', 'pending');
    const all = new URLSearchParams(dates);
    all.set('perPage', '10000');

    setLoading(true);
    Promise.all([authFetch('admin', `/api/orders?${listed.toString()}`), authFetch('admin', `/api/orders?${all.toString()}`)])
      .then(async ([listRes, allRes]) => {
        for (const response of [listRes, allRes]) if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, LOAD_ORDERS));
        const [list, everything] = await Promise.all([listRes.json(), allRes.json()]);
        if (!active) return;
        setOrders(list.orders ?? []);
        setPagination({ totalPages: list.pagination?.totalPages || 1, totalCount: list.pagination?.totalCount || 0 });
        setInRange(everything.orders ?? []);
        setError('');
      })
      .catch((failure) => {
        if (active) setError(thrownErrorMessage(failure, LOAD_ORDERS));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [ready, allowed, page, status, payment, chargePending, startDate, endDate, reload]);

  const updateStatus = async (order: Order, next: string) => {
    const action = { action: 'update the order status' };
    setError('');
    setBusyId(order.id);
    try {
      await saveOrderStatus(order.id, next);
      const change = (list: Order[]) => list.map((entry) => (entry.id === order.id ? { ...entry, status: next } : entry));
      setOrders(change);
      setInRange(change);
    } catch (failure) {
      setError(thrownErrorMessage(failure, action));
    } finally {
      setBusyId(null);
    }
  };

  // Added up in paisa (lib/money.ts), never as floating-point rupees. Online orders count once paid:
  // one awaiting payment, or released unpaid, is no sale.
  const revenue = (wanted?: string) => sumMoney(inRange.filter((order) => !unpaidOnline(order) && (!wanted || statusOf(order) === wanted)).map(totalOf));
  const filtered = status !== 'all' || payment !== 'all' || chargePending || Boolean(startDate) || Boolean(endDate);

  // An online order moves along only once it is paid (the backend refuses otherwise): until then, or
  // once released unpaid, its status is shown, not changed.
  const statusSelect = (order: Order) =>
    unpaidOnline(order) ? (
      <OrderStatusPill status={order.paymentStatus === 'pending_payment' ? 'pending' : 'cancelled'} />
    ) : (
      <NativeSelect
        aria-label={`Status of order ${order.id}`}
        value={statusOf(order)}
        onChange={(event) => updateStatus(order, event.target.value)}
        // Delivered is final: the backend and the database refuse any change.
        disabled={busyId === order.id || isDeliveredStatus(order.status)}
        title={isDeliveredStatus(order.status) ? DELIVERED_FINAL_MESSAGE : undefined}
        className="min-w-[140px]"
      >
        {STATUSES.map((entry) => (
          <option key={entry.value} value={entry.value}>
            {entry.label}
          </option>
        ))}
      </NativeSelect>
    );

  const customer = (order: Order) => order.shippingAddress?.name || order.userPhoneNumber || 'Customer';

  const items = (order: Order) => (
    <ul className="flex flex-col gap-0.5 text-[14px] text-ink-soft">
      {order.items.map((item, index) => (
        <li key={index}>
          {item.name} × {item.quantity}
        </li>
      ))}
    </ul>
  );

  return (
    <AdminShell requires="order.index">
      <AdminTitle
        title="Orders"
        lead="Customer and manual orders, newest first. Change an order's status as it goes out and arrives."
        actions={
          <Link href="/admin/orders/new" className={inkButton({ tone: 'solid', size: 'md' })}>
            <Plus size={18} aria-hidden="true" />
            New manual order
          </Link>
        }
      />

      <div className={inkPanel}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Status" htmlFor="status-filter">
            <NativeSelect
              id="status-filter"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setPage(1);
              }}
            >
              <option value="all">All statuses</option>
              {STATUSES.map((entry) => (
                <option key={entry.value} value={entry.value}>
                  {entry.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Payment" htmlFor="payment-filter">
            <NativeSelect
              id="payment-filter"
              value={payment}
              onChange={(event) => {
                setPayment(event.target.value);
                setPage(1);
              }}
            >
              {PAYMENT_FILTERS.map((entry) => (
                <option key={entry.value} value={entry.value}>
                  {entry.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="From date" htmlFor="start-date">
            <Input
              id="start-date"
              type="date"
              value={startDate}
              onChange={(event) => {
                setStartDate(event.target.value);
                setPage(1);
              }}
            />
          </Field>
          <Field label="To date" htmlFor="end-date">
            <Input
              id="end-date"
              type="date"
              value={endDate}
              onChange={(event) => {
                setEndDate(event.target.value);
                setPage(1);
              }}
            />
          </Field>
        </div>
        <label className="flex min-h-11 w-fit cursor-pointer items-center gap-3 text-[15px] font-bold text-ink">
          <input
            type="checkbox"
            checked={chargePending}
            onChange={(event) => {
              setChargePending(event.target.checked);
              setPage(1);
            }}
            className="size-[18px] accent-brand"
          />
          Only orders with a delivery charge to confirm
        </label>
        {filtered && (
          <div className="border-t border-line pt-4">
            <button
              type="button"
              onClick={() => {
                setStatus('all');
                setPayment('all');
                setChargePending(false);
                setStartDate('');
                setEndDate('');
                setPage(1);
              }}
              className={inkButton({ tone: 'outline', size: 'card' })}
            >
              <X size={16} aria-hidden="true" />
              Clear filters
            </button>
          </div>
        )}
      </div>

      {error && (
        <Notice tone="error">
          {error}{' '}
          <button type="button" onClick={() => setReload((count) => count + 1)} className={inkLink}>
            Try again
          </button>
        </Notice>
      )}

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" aria-label={startDate || endDate ? 'Sales in these dates' : 'Sales'}>
        {[
          { label: 'Pending', value: revenue('pending'), tone: 'text-tint-amber-ink' },
          { label: 'Approved', value: revenue('approved'), tone: 'text-tint-violet-ink' },
          { label: 'On the way', value: revenue('on-the-way'), tone: 'text-tint-blue-ink' },
          { label: 'Delivered', value: revenue('delivered'), tone: 'text-tint-green-ink' },
          { label: startDate || endDate ? 'Total (these dates)' : 'Total', value: revenue(), tone: 'text-ink' },
        ].map((entry) => (
          <div key={entry.label} className="flex flex-col gap-1 rounded-card border border-line bg-surface p-4">
            <dt className="text-[14px] text-ink-soft">{entry.label}</dt>
            <dd className={cn('font-display text-[18px] font-semibold leading-none', entry.tone)}>{formatCurrency(entry.value)}</dd>
          </div>
        ))}
      </dl>

      <section aria-label="Orders" className="flex flex-col gap-5">
        <div className="rounded-card border border-line bg-surface p-2 max-md:hidden">
          <div className={inkTable.wrap}>
            <table className={inkTable.table}>
              <thead>
                <tr className={inkTable.headRow}>
                  <th className={inkTable.th}>Order</th>
                  <th className={inkTable.th}>Items</th>
                  <th className={inkTable.th}>Total</th>
                  <th className={inkTable.th}>Payment</th>
                  <th className={inkTable.th}>Delivery slot</th>
                  <th className={inkTable.th}>Status</th>
                  <th className={inkTable.th}>Date</th>
                  <th className={inkTable.th}>
                    <span className="sr-only">Details</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {loading && orders.length === 0 ? (
                  <tr>
                    <td colSpan={8} className={inkTable.empty}>
                      Loading orders...
                    </td>
                  </tr>
                ) : orders.length === 0 ? (
                  <tr>
                    <td colSpan={8} className={inkTable.empty}>
                      {filtered ? 'No orders match these filters.' : 'No orders yet.'}
                    </td>
                  </tr>
                ) : (
                  orders.map((order) => (
                    <tr key={order.id} className={cn(inkTable.row, loading && 'opacity-60')}>
                      <td className={inkTable.td}>
                        <Link href={orderHref(order)} className="group flex flex-col text-ink no-underline">
                          <span className="font-bold underline-offset-2 group-hover:text-brand-strong group-hover:underline">#{order.id}</span>
                          <span className="text-[14px] text-ink-muted">{customer(order)}</span>
                        </Link>
                        {guestMark(order)}
                        {instructionsMark(order)}
                        {courierMark(order)}
                      </td>
                      <td className={cn(inkTable.td, 'min-w-[200px]')}>{items(order)}</td>
                      <td className={cn(inkTable.td, 'whitespace-nowrap font-bold')}>{formatCurrency(totalOf(order))}</td>
                      <td className={inkTable.td}>{paymentCell(order)}</td>
                      <td className={cn(inkTable.td, 'text-[14px] text-ink-soft')}>{formatDeliverySlot(order.deliverySlot)}</td>
                      <td className={inkTable.td}>{statusSelect(order)}</td>
                      <td className={cn(inkTable.td, 'whitespace-nowrap text-ink-soft')}>{new Date(order.createdAt).toLocaleDateString()}</td>
                      <td className={cn(inkTable.td, 'text-right')}>
                        <Link href={orderHref(order)} aria-label={`View order #${order.id}`} className={inkButton({ tone: 'outline', size: 'card' })}>
                          View
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <ul className="flex flex-col gap-3 md:hidden">
          {loading && orders.length === 0 ? (
            <li className="py-10 text-center text-ink-muted">Loading orders...</li>
          ) : orders.length === 0 ? (
            <li className="py-10 text-center text-ink-muted">{filtered ? 'No orders match these filters.' : 'No orders yet.'}</li>
          ) : (
            orders.map((order) => (
              <li key={order.id} className={cn('flex flex-col gap-3 rounded-card border border-line bg-surface p-4', loading && 'opacity-60')}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-col">
                    <Link href={orderHref(order)} className="font-bold text-ink underline underline-offset-2 hover:text-brand-strong">
                      #{order.id} · {customer(order)}
                    </Link>
                    {guestMark(order)}
                    {instructionsMark(order)}
                    {courierMark(order)}
                    <span className="text-[14px] text-ink-muted">
                      {new Date(order.createdAt).toLocaleDateString()} · {order.deliverySlot ? formatDeliverySlot(order.deliverySlot) : 'No slot'}
                    </span>
                  </div>
                  <span className="shrink-0 font-display text-[17px] font-bold">{formatCurrency(totalOf(order))}</span>
                </div>
                {items(order)}
                {paymentCell(order)}
                <div className="flex flex-col gap-2 min-[400px]:flex-row min-[400px]:items-center">
                  <div className="grow">{statusSelect(order)}</div>
                  <Link href={orderHref(order)} aria-label={`View order #${order.id}`} className={inkButton({ tone: 'outline', size: 'card' })}>
                    View details
                  </Link>
                </div>
              </li>
            ))
          )}
        </ul>

        <AdminPagination
          page={page}
          totalPages={pagination.totalPages}
          shown={orders.length}
          total={pagination.totalCount}
          noun="orders"
          disabled={loading}
          onPage={setPage}
        />
      </section>
    </AdminShell>
  );
}

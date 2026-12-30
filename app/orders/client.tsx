'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight, Package } from 'lucide-react';
import { inkButton, inkLink } from '@/components/ink/button';
import { Notice } from '@/components/ink/notice';
import { PageHead } from '@/components/ink/page-head';
import { InkPill, OrderStatusPill, PaymentStatusPill } from '@/components/ink/pill';
import { parcelLine, type ParcelShipment } from '@/components/ink/parcel-tracking';
import { trackHref } from '@/lib/tracking-stages';
import { ShellMessage, StoreShell } from '@/components/ink/store-shell';
import { formatCurrency } from '@/lib/currency';
import { authFetch, getAccessToken, readSession } from '@/lib/client/auth-session';
import { responseErrorMessage, thrownErrorMessage } from '@/lib/client/errors';
import { paymentMethodLabel } from '@/lib/client/orders';

const LOAD_ORDERS = { action: 'load your orders' };

interface Order {
  id: string;
  userPhoneNumber?: string;
  items: any[];
  total: number;
  createdAt: string;
  paymentMethod: string;
  /** An online payment's status; absent for cash on delivery. */
  paymentStatus?: string;
  status?: string;
  /** The shop still sets the delivery charge (the total leaves it out). */
  deliveryChargePending?: boolean;
  /** 'pickup': collected from the shop (orders placed since courier delivery). */
  deliveryType?: 'delivery' | 'pickup';
  /** The parcel, once the shop has booked it with the courier. */
  shipment?: ParcelShipment;
}

export default function OrdersPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const user = readSession('customer');
    if (!user) {
      router.push('/login?redirect=/orders');
      return;
    }

    const fetchOrders = async () => {
      setLoading(true);
      setLoadError('');
      try {
        const token = await getAccessToken('customer');
        const headers: HeadersInit = {
          'Content-Type': 'application/json',
        };

        if (token) {
          headers['Authorization'] = `Bearer ${token}`;
        }

        const response = await authFetch('customer', `/api/orders?userId=${user.id}`, {
          headers,
        });
        if (response.ok) {
          const data = await response.json();
          // Handle both paginated format and array format
          const ordersArray = data.orders && Array.isArray(data.orders) ? data.orders : Array.isArray(data) ? data : [];
          setOrders(ordersArray);
        } else {
          setLoadError(await responseErrorMessage(response, LOAD_ORDERS));
        }
      } catch (error) {
        setLoadError(thrownErrorMessage(error, LOAD_ORDERS));
      } finally {
        setLoading(false);
      }
    };

    fetchOrders();
  }, [router, attempt]);

  if (loading) {
    return (
      <StoreShell>
        <ShellMessage>Loading your orders...</ShellMessage>
      </StoreShell>
    );
  }

  return (
    <StoreShell>
      <PageHead title="My orders" lead="Your orders and where they are" />

      <div className="ink-container pb-20 pt-10">
        {loadError ? (
          <Notice tone="error">
            {loadError}{' '}
            <button type="button" onClick={() => setAttempt((count) => count + 1)} className={inkLink}>
              Try again
            </button>
          </Notice>
        ) : orders.length === 0 ? (
          <div className="mx-auto flex max-w-[520px] flex-col items-center gap-4 rounded-panel bg-surface px-6 py-10 text-center shadow-(--shadow-card)">
            <span className="flex size-16 items-center justify-center rounded-[20px] bg-pastel-butter text-pastel-navy">
              <Package size={30} strokeWidth={1.6} aria-hidden="true" />
            </span>
            <h2 className="font-display text-[24px] font-black">No orders yet</h2>
            <p className="text-[17px] text-ink-soft">Start shopping to place your first order</p>
            <Link href="/products" className={inkButton({ tone: 'solid', size: 'lg', className: 'mt-2' })}>
              Browse products
            </Link>
          </div>
        ) : (
          <ul className="flex flex-col gap-4">
            {orders.map((order) => (
              <li
                key={order.id}
                className="flex flex-col gap-5 rounded-card bg-surface shadow-(--shadow-card) p-5 sm:p-6 md:flex-row md:items-center md:justify-between"
              >
                <div className="flex min-w-0 flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="font-display text-[18px] font-black">Order #{String(order.id).substring(0, 8)}</h2>
                    <OrderStatusPill status={order.status} />
                    <PaymentStatusPill status={order.paymentStatus} />
                    <InkPill tone="stone">{!order.paymentMethod || order.paymentMethod === 'cod' ? 'COD' : paymentMethodLabel(order.paymentMethod)}</InkPill>
                    {order.deliveryType === 'pickup' && <InkPill tone="violet">Pickup</InkPill>}
                  </div>
                  <p className="text-[15px] text-ink-soft">
                    {new Date(order.createdAt).toLocaleDateString('en-US', {
                      year: 'numeric',
                      month: 'long',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </p>
                  <p className="text-[15px] text-ink-muted">
                    {order.items.length} item{order.items.length !== 1 ? 's' : ''}
                    {order.userPhoneNumber && ` · Phone: ${order.userPhoneNumber}`}
                  </p>
                  {order.shipment && (
                    <p className="break-words text-[15px] text-ink-soft">
                      {parcelLine(order.shipment)} ·{' '}
                      <Link href={trackHref(order.shipment.trackingNumber)} className={inkLink}>
                        Track
                      </Link>
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between gap-5 md:flex-col md:items-end">
                  <p className="font-display text-[22px] font-black">
                    {formatCurrency(order.total)}
                    {order.deliveryChargePending && (
                      <span className="block font-sans text-[14px] font-normal text-ink-muted">+ delivery, to be confirmed by the shop</span>
                    )}
                  </p>
                  <Link href={`/order-confirmation/${order.id}`} className={inkButton({ tone: 'outline', size: 'md' })}>
                    View details
                    <ArrowRight size={18} strokeWidth={2} aria-hidden="true" />
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </StoreShell>
  );
}

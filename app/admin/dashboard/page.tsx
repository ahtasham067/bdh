'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AlertTriangle, Banknote, Clock, Package, Plus } from 'lucide-react';
import { AdminMessage, AdminShell, AdminTitle, allows, StatTile, useAdminIdentity } from '@/components/ink/admin';
import { inkButton, inkLink } from '@/components/ink/button';
import { Notice } from '@/components/ink/notice';
import { OrderStatusPill } from '@/components/ink/pill';
import { inkTable } from '@/components/ink/table';
import { authFetch } from '@/lib/client/auth-session';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import { formatCurrency } from '@/lib/currency';
import { sumMoney } from '@/lib/money';

/** An online order not paid (awaiting payment, or released): no sale yet. */
const unpaidOnline = (order: { paymentStatus?: string | null }) => Boolean(order.paymentStatus) && order.paymentStatus !== 'paid';
import { cn } from '@/lib/utils';

const LOAD_DASHBOARD = { action: 'load the dashboard' };

// The dashboard used to hold the products, categories and orders as tabs: old links go to their pages.
const OLD_TABS: Record<string, string> = { products: '/admin/products', categories: '/admin/categories', orders: '/admin/orders' };

interface Order {
  id: string;
  userPhoneNumber?: string | null;
  shippingAddress?: { name?: string } | null;
  total: number | string;
  /** An online payment's status; absent for cash on delivery. */
  paymentStatus?: string | null;
  createdAt: string;
  items: { name?: string; quantity?: number }[];
  status?: string;
}

interface LowStockRow {
  productId: number;
  name: string;
  size: string | null;
  stock: number;
}

interface Overview {
  products: number | null;
  lowStock: LowStockRow[];
  lowStockProducts: number;
  orders: number | null;
  pending: number | null;
  sales: number | null;
  recent: Order[];
}

interface ProductListing {
  id: number;
  name: string;
  stock: number;
  hasSizes?: boolean;
  trackStockQuantity?: boolean;
  sizes?: { sizeName: string; stock: number; status?: string }[];
}

/** The low stock of each product: its own, or each size's (10 pieces or fewer). */
function lowStockRows(products: ProductListing[]): LowStockRow[] {
  return products.flatMap((product): LowStockRow[] => {
    if (product.trackStockQuantity === false) return [];
    if (product.hasSizes && product.sizes && product.sizes.length > 0) {
      return product.sizes
        .filter((size) => size.status !== 'inactive' && size.stock <= 10)
        .map((size) => ({ productId: product.id, name: product.name, size: size.sizeName, stock: size.stock }));
    }
    return product.stock <= 10 ? [{ productId: product.id, name: product.name, size: null, stock: product.stock }] : [];
  });
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const admin = useAdminIdentity();
  // What the account sees: products and stock with the Products section, orders and sales with Orders.
  const ready = admin !== null && admin.known;
  const isAdmin = allows(admin, 'order.index');
  const seesProducts = allows(admin, 'product.update');
  const takesOrders = allows(admin, 'order.create');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  // Old `?tab=` links (bookmarks, earlier pages) open the page the tab became.
  useEffect(() => {
    const tab = new URLSearchParams(window.location.search).get('tab');
    if (tab && OLD_TABS[tab]) router.replace(OLD_TABS[tab]);
  }, [router]);

  useEffect(() => {
    if (!ready) return;
    let active = true;
    const load = async () => {
      try {
        setError('');
        const [productsRes, lowRes, ordersRes] = await Promise.all([
          seesProducts ? authFetch('admin', '/api/products?perPage=1') : Promise.resolve(null),
          seesProducts ? authFetch('admin', '/api/products?stockFilter=low_variants&perPage=100&include_sizes=true') : Promise.resolve(null),
          isAdmin ? authFetch('admin', '/api/orders?perPage=10000') : Promise.resolve(null),
        ]);
        for (const response of [productsRes, lowRes, ordersRes]) {
          if (response && !response.ok) throw new UserFacingError(await responseErrorMessage(response, LOAD_DASHBOARD));
        }
        const products = productsRes ? await productsRes.json() : {};
        const low = lowRes ? await lowRes.json() : {};
        const orders: Order[] = ordersRes ? ((await ordersRes.json()).orders ?? []) : [];
        if (!active) return;
        setOverview({
          products: products.pagination?.totalCount ?? null,
          lowStock: lowStockRows(low.products ?? []),
          lowStockProducts: low.pagination?.totalCount ?? 0,
          orders: ordersRes ? orders.length : null,
          // Online orders count once paid (one awaiting payment, or released unpaid, is no sale).
          pending: ordersRes ? orders.filter((order) => !unpaidOnline(order) && (order.status ?? 'pending') === 'pending').length : null,
          sales: ordersRes ? sumMoney(orders.filter((order) => !unpaidOnline(order)).map((order) => Number(order.total) || 0)) : null,
          recent: orders.slice(0, 6),
        });
      } catch (failure) {
        if (active) setError(thrownErrorMessage(failure, LOAD_DASHBOARD));
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [ready, isAdmin, seesProducts, attempt]);

  return (
    <AdminShell>
      <AdminTitle
        title="Dashboard"
        lead={admin?.name ? `Welcome, ${admin.name}` : undefined}
        actions={
          <>
            {seesProducts && (
              <Link href="/admin/products/new" className={inkButton({ tone: 'solid', size: 'md' })}>
                <Plus size={18} aria-hidden="true" />
                Add product
              </Link>
            )}
            {takesOrders && (
              <Link href="/admin/orders/new" className={inkButton({ tone: 'outline', size: 'md' })}>
                <Plus size={18} aria-hidden="true" />
                Manual order
              </Link>
            )}
          </>
        }
      />

      {error && (
        <Notice tone="error">
          {error}{' '}
          <button type="button" onClick={() => setAttempt((count) => count + 1)} className={inkLink}>
            Try again
          </button>
        </Notice>
      )}

      {!overview && !error ? (
        <AdminMessage>Loading...</AdminMessage>
      ) : overview ? (
        <>
          <div className={cn('grid grid-cols-1 gap-4 sm:grid-cols-2', isAdmin && seesProducts && '2xl:grid-cols-4')}>
            {seesProducts && (
              <>
                <StatTile
                  label="Products"
                  value={overview.products ?? '—'}
                  href="/admin/products"
                  tint="bg-tint-blue text-tint-blue-ink"
                  icon={<Package size={26} strokeWidth={1.6} aria-hidden="true" />}
                />
                <StatTile
                  label="Low on stock"
                  value={overview.lowStockProducts}
                  href="/admin/products?stock=low"
                  tint="bg-tint-rose text-tint-rose-ink"
                  icon={<AlertTriangle size={26} strokeWidth={1.6} aria-hidden="true" />}
                />
              </>
            )}
            {isAdmin && (
              <>
                <StatTile
                  label="Pending orders"
                  value={overview.pending ?? '—'}
                  href="/admin/orders?status=pending"
                  tint="bg-tint-amber text-tint-amber-ink"
                  icon={<Clock size={26} strokeWidth={1.6} aria-hidden="true" />}
                />
                <StatTile
                  label={`Sales (${overview.orders ?? 0} orders)`}
                  value={formatCurrency(overview.sales ?? 0)}
                  href="/admin/orders"
                  tint="bg-tint-green text-tint-green-ink"
                  icon={<Banknote size={26} strokeWidth={1.6} aria-hidden="true" />}
                />
              </>
            )}
          </div>

          <div className={cn('grid grid-cols-1 gap-6', isAdmin && seesProducts && 'xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]')}>
            {isAdmin && (
              <section className="flex min-w-0 flex-col gap-4 rounded-card border border-line bg-surface p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display text-[18px] font-semibold">Recent orders</h2>
                  <Link href="/admin/orders" className={inkLink}>
                    All orders
                  </Link>
                </div>
                {overview.recent.length === 0 ? (
                  <p className="py-6 text-center text-ink-muted">No orders yet.</p>
                ) : (
                  <ul className="flex flex-col">
                    {overview.recent.map((order) => (
                      <li key={order.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line py-3 last:border-b-0">
                        <div className="flex min-w-0 flex-col">
                          <Link href={`/admin/orders/${order.id}`} className="font-bold text-ink underline underline-offset-2 hover:text-brand-strong">
                            #{order.id} · {order.shippingAddress?.name || order.userPhoneNumber || 'Customer'}
                          </Link>
                          <span className="text-[14px] text-ink-muted">
                            {order.items.length} {order.items.length === 1 ? 'item' : 'items'} · {new Date(order.createdAt).toLocaleDateString()}
                          </span>
                        </div>
                        <div className="flex items-center gap-3">
                          <OrderStatusPill status={order.status} />
                          <span className="font-bold">{formatCurrency(Number(order.total) || 0)}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {seesProducts && (
              <section className="flex min-w-0 flex-col gap-4 rounded-card border border-line bg-surface p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display text-[18px] font-semibold">Low stock</h2>
                  <Link href="/admin/products?stock=low" className={inkLink}>
                    See all
                  </Link>
                </div>
                {overview.lowStock.length === 0 ? (
                  <p className="py-6 text-center text-ink-muted">Every product has more than 10 pieces in stock.</p>
                ) : (
                  <div className={inkTable.wrap}>
                    <table className={inkTable.table}>
                      <thead>
                        <tr className={inkTable.headRow}>
                          <th className={inkTable.th}>Product</th>
                          <th className={cn(inkTable.th, 'text-right')}>Pieces left</th>
                        </tr>
                      </thead>
                      <tbody>
                        {overview.lowStock.slice(0, 10).map((row) => (
                          <tr key={`${row.productId}-${row.size ?? ''}`} className={inkTable.row}>
                            <td className={inkTable.td}>
                              <Link href={`/admin/products/${row.productId}`} className="font-bold text-ink no-underline hover:text-brand-strong">
                                {row.name}
                              </Link>
                              {row.size && <span className="text-ink-muted"> · {row.size}</span>}
                            </td>
                            <td className={cn(inkTable.td, 'text-right font-bold', row.stock <= 0 ? 'text-sale' : 'text-tint-amber-ink')}>
                              {row.stock <= 0 ? 'Out of stock' : row.stock}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}
          </div>
          {!isAdmin && !seesProducts && <p className="text-ink-soft">Use the menu to open the sections you work in.</p>}
        </>
      ) : null}
    </AdminShell>
  );
}

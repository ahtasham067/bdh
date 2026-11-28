'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { Printer } from 'lucide-react';
import type { Shipment } from '@/components/admin/courier-card';
import { useAdminAllowed } from '@/components/ink/admin';
import { inkButton, inkLink } from '@/components/ink/button';
import { Notice } from '@/components/ink/notice';
import { saveAdminAccess } from '@/lib/client/admin-access';
import { authFetch, readSession } from '@/lib/client/auth-session';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import { formatOrderTime } from '@/lib/client/orders';
import { BRAND } from '@/lib/brand';
import { formatCurrency } from '@/lib/currency';
import { STORE_CONTACT } from '@/lib/store-contact';

// A booked order's parcel label (docs/COURIER.md), opened from the courier card's "Print label": the
// consignment number, who it goes to, the cash the rider collects, weight and parcels. Only the label
// prints. The courier's own slip, when it gives one, is linked too. It has no admin menu (it prints),
// so it checks the session and the account's rights itself, as AdminShell does.

interface LabelOrder {
  id: number;
  shippingAddress: { name: string; phone: string; address: string | null; city: string | null } | null;
  customer: { name: string | null; phone: string | null; address: string | null } | null;
}

interface LabelData {
  order: LabelOrder;
  courier: string | null;
  shipment: Shipment | null;
}

const printStyles = `
  @page { size: A6; margin: 6mm; }
  @media print {
    body { background: #fff !important; }
    .no-print { display: none !important; }
    .label { border-color: #000 !important; box-shadow: none !important; margin: 0 !important; }
  }
`;

async function load<T>(path: string, action: string): Promise<T> {
  const response = await authFetch('admin', path, { cache: 'no-store' });
  if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, { action }));
  return response.json() as Promise<T>;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-muted">{label}</dt>
      <dd className="text-[15px] leading-snug text-ink">{children}</dd>
    </div>
  );
}

export default function OrderLabelPage() {
  const params = useParams();
  const id = encodeURIComponent(String(params.id));
  const [data, setData] = useState<LabelData | null>(null);
  const [error, setError] = useState('');
  const router = useRouter();
  const allowed = useAdminAllowed('order.show');

  useEffect(() => {
    if (!readSession('admin')) {
      router.replace('/admin/login');
      return;
    }
    authFetch('admin', '/api/admin/session')
      .then(async (response) => {
        if (response.ok) saveAdminAccess(((await response.json()) as { admin?: unknown }).admin);
      })
      .catch(() => {});
  }, [router]);

  useEffect(() => {
    if (!allowed) return;
    let active = true;
    Promise.all([
      load<LabelOrder>(`/api/admin/orders/${id}`, 'load this order'),
      load<{ courier: string | null; shipment: Shipment | null }>(`/api/admin/orders/${id}/shipment`, 'load the courier booking'),
    ])
      .then(([order, courier]) => active && setData({ order, courier: courier.courier, shipment: courier.shipment }))
      .catch((failure) => active && setError(thrownErrorMessage(failure, { action: 'load the label' })));
    return () => {
      active = false;
    };
  }, [id, allowed]);

  const shipment = data?.shipment?.status === 'booked' && data.shipment.trackingNumber ? data.shipment : null;
  const to = data?.order.shippingAddress;

  return (
    <main className="min-h-screen bg-paper px-4 py-6 text-ink">
      <style>{printStyles}</style>
      <div className="no-print mx-auto mb-4 flex max-w-[420px] flex-wrap items-center justify-between gap-3">
        <Link href={`/admin/orders/${id}`} className={inkLink}>
          Back to the order
        </Link>
        {shipment && (
          <button type="button" onClick={() => window.print()} className={inkButton({ tone: 'solid', size: 'card', className: 'px-3' })}>
            <Printer size={16} aria-hidden="true" />
            Print
          </button>
        )}
      </div>

      {allowed === false ? (
        <div className="mx-auto max-w-[420px]">
          <Notice tone="error">You don&apos;t have access to orders. Please ask the owner if you need it.</Notice>
        </div>
      ) : error ? (
        <div className="mx-auto max-w-[420px]">
          <Notice tone="error">{error}</Notice>
        </div>
      ) : !data ? (
        <p className="mx-auto max-w-[420px] text-ink-muted">Loading...</p>
      ) : !shipment ? (
        <div className="mx-auto max-w-[420px]">
          <Notice tone="warning">This order isn&apos;t booked with the courier, so it has no label.</Notice>
        </div>
      ) : (
        <article aria-label="Parcel label" className="label mx-auto flex max-w-[420px] flex-col gap-4 rounded-card border-2 border-ink bg-surface p-5">
          <header className="flex items-start justify-between gap-3 border-b-2 border-ink pb-3">
            <div>
              <p className="font-display text-[18px] font-bold leading-tight">{BRAND.name}</p>
              <p className="text-[13px] text-ink-soft">
                {STORE_CONTACT.shortAddress} · {STORE_CONTACT.phoneDisplay}
              </p>
            </div>
            <p className="text-right text-[13px] font-bold">{data.courier}</p>
          </header>

          <div className="flex flex-col gap-1">
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-muted">Consignment number</p>
            <p className="break-all font-mono text-[28px] font-bold leading-none tracking-[0.04em]">{shipment.trackingNumber}</p>
            <p className="text-[14px] text-ink-soft">
              Order BDH-{data.order.id}
              {shipment.bookedAt ? ` · booked ${formatOrderTime(shipment.bookedAt)}` : ''}
            </p>
          </div>

          <dl className="flex flex-col gap-3 border-t border-line pt-3">
            <Row label="To">
              <span className="font-bold">{to?.name ?? data.order.customer?.name ?? 'Customer'}</span>
              <br />
              {to?.phone ?? data.order.customer?.phone ?? ''}
              <br />
              {to?.address ?? data.order.customer?.address ?? ''}
              {to?.city ? `, ${to.city}` : ''}
            </Row>
            <Row label="Courier city">{shipment.city?.name}</Row>
          </dl>

          <dl className="grid grid-cols-3 gap-3 border-t border-line pt-3">
            <Row label="Collect">
              <span className="font-bold">{shipment.codAmount > 0 ? formatCurrency(shipment.codAmount) : 'Paid'}</span>
            </Row>
            <Row label="Weight">{shipment.weightKg} kg</Row>
            <Row label="Parcels">{shipment.pieces}</Row>
          </dl>

          {shipment.instructions && (
            <dl className="border-t border-line pt-3">
              <Row label="Instructions">
                <span className="whitespace-pre-wrap break-words">{shipment.instructions}</span>
              </Row>
            </dl>
          )}
        </article>
      )}

      {shipment?.slipUrl && (
        <p className="no-print mx-auto mt-4 max-w-[420px] text-[14px]">
          <a href={shipment.slipUrl} target="_blank" rel="noreferrer" className={inkLink}>
            Open the courier&apos;s own slip
          </a>
        </p>
      )}
    </main>
  );
}

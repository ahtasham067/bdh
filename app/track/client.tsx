'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import { Check, PackageSearch } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { inkButton } from '@/components/ink/button';
import { Field } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { PageHead, panel, panelHeading } from '@/components/ink/page-head';
import { StoreShell } from '@/components/ink/store-shell';
import { formatOrderTime } from '@/lib/client/orders';
import { stepIndex, TIMELINE_STEPS, type TrackingStage } from '@/lib/tracking-stages';
import { cn } from '@/lib/utils';

// /track (docs/COURIER.md, "Tracking"): a customer finds their parcel by its tracking number, or by the
// order number and the phone number they ordered with, and sees its step on the way (Booked → Picked up
// → In transit → Out for delivery → Delivered, or Returned), the courier's latest words, the city and the
// dates; never an address or a phone number. The WhatsApp message's button opens /track?cn=<number>,
// which looks it up at once. POST /api/track answers (rate-limited; the courier is asked at most every
// few minutes).

interface Parcel {
  booked: true;
  trackingNumber: string;
  courier: string;
  stage: TrackingStage;
  stageLabel: string;
  status: string;
  city: string | null;
  bookedAt: string | null;
  updatedAt: string | null;
  events: { status: string; stage: TrackingStage; at: string | null }[];
}

type Answer = Parcel | { booked: false; message: string };
type Mode = 'number' | 'order';

const GENERIC_ERROR = "We couldn't look your parcel up just now. Please try again in a moment.";

function Timeline({ stage }: { stage: TrackingStage }) {
  const reached = stepIndex(stage);
  const steps = stage === 'returned' ? [...TIMELINE_STEPS.slice(0, 3), { stage: 'returned' as const, label: 'Returned' }] : TIMELINE_STEPS;
  return (
    <ol aria-label="Parcel progress" className="flex flex-col gap-0 sm:flex-row sm:gap-2">
      {steps.map((step, index) => {
        const done = stage === 'returned' ? index < 3 || step.stage === 'returned' : index <= reached;
        const current = step.stage === stage;
        return (
          <li key={step.stage} className="flex items-center gap-3 sm:flex-1 sm:flex-col sm:items-center sm:gap-2 sm:text-center">
            <span
              aria-hidden="true"
              className={cn(
                'flex size-8 shrink-0 items-center justify-center rounded-full border-2 text-[14px] font-bold',
                done ? 'border-brand bg-brand text-on-brand' : 'border-line-strong bg-surface text-ink-muted',
                step.stage === 'returned' && 'border-sale bg-sale text-white',
              )}
            >
              {done ? <Check size={16} strokeWidth={3} /> : index + 1}
            </span>
            <span className={cn('py-2 text-[15px] sm:py-0 sm:text-[14px]', current ? 'font-bold text-ink' : done ? 'text-ink' : 'text-ink-muted')}>
              {step.label}
              {current && <span className="sr-only"> (now)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function ParcelResult({ parcel }: { parcel: Parcel }) {
  return (
    <section aria-labelledby="parcel-heading" className={cn(panel, 'flex flex-col gap-5')} data-testid="parcel">
      <div className="flex flex-col gap-1">
        <h2 id="parcel-heading" className={panelHeading}>
          {parcel.stageLabel}
        </h2>
        <p className="text-[15px] text-ink-soft">
          {parcel.courier} · Tracking number <span className="break-all font-bold text-ink">{parcel.trackingNumber}</span>
        </p>
      </div>
      {parcel.stage === 'cancelled' ? (
        <Notice tone="warning">This booking was cancelled. Please contact us if you are waiting for this order.</Notice>
      ) : (
        <Timeline stage={parcel.stage} />
      )}
      {parcel.stage === 'returned' && <Notice tone="warning">The courier is returning this parcel to the shop. We will contact you.</Notice>}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[15px]">
        <dt className="text-ink-soft">Courier says</dt>
        <dd className="font-bold text-ink">{parcel.status}</dd>
        {parcel.city && (
          <>
            <dt className="text-ink-soft">To</dt>
            <dd className="text-ink">{parcel.city}</dd>
          </>
        )}
        {parcel.bookedAt && (
          <>
            <dt className="text-ink-soft">Booked</dt>
            <dd className="text-ink">{formatOrderTime(parcel.bookedAt)}</dd>
          </>
        )}
        {parcel.updatedAt && (
          <>
            <dt className="text-ink-soft">Last update</dt>
            <dd className="text-ink">{formatOrderTime(parcel.updatedAt)}</dd>
          </>
        )}
      </dl>
      {parcel.events.length > 1 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-[16px] font-bold text-ink">History</h3>
          <ol aria-label="Parcel history" className="flex flex-col gap-1.5 border-l-2 border-line pl-3 text-[15px]">
            {[...parcel.events].reverse().map((event, index) => (
              <li key={`${event.status}-${index}`}>
                <span className="font-bold text-ink">{event.status}</span>
                {event.at ? <span className="text-ink-muted"> · {formatOrderTime(event.at)}</span> : null}
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}

export default function TrackPage() {
  const params = useSearchParams();
  const [mode, setMode] = useState<Mode>('number');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [orderId, setOrderId] = useState('');
  const [phone, setPhone] = useState('');
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const look = useCallback(async (body: Record<string, string>) => {
    setBusy(true);
    setError('');
    setAnswer(null);
    try {
      const response = await fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = (await response.json().catch(() => null)) as (Answer & { message?: string }) | null;
      if (!response.ok || !data) setError(typeof data?.message === 'string' ? data.message : GENERIC_ERROR);
      else setAnswer(data);
    } catch {
      setError(GENERIC_ERROR);
    } finally {
      setBusy(false);
    }
  }, []);

  // The WhatsApp button's link: /track?cn=<number> looks it up at once.
  const fromLink = useRef(false);
  useEffect(() => {
    const cn = params.get('cn')?.trim();
    if (!cn || fromLink.current) return;
    fromLink.current = true;
    setTrackingNumber(cn);
    void look({ trackingNumber: cn });
  }, [params, look]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (mode === 'number') void look({ trackingNumber: trackingNumber.trim() });
    else void look({ orderId: orderId.trim(), phone: phone.trim() });
  };

  const tab = (active: boolean) =>
    cn(
      'min-h-11 flex-1 rounded-[10px] px-3 text-[15px] font-bold transition-colors pastel:rounded-[14px]',
      active ? 'bg-brand text-on-brand' : 'bg-surface text-ink hover:bg-paper-hover',
    );

  return (
    <StoreShell>
      <PageHead title="Track your order" lead="Enter your tracking number, or your order number with the phone number you ordered with." />
      <div className="ink-container flex flex-col gap-6 py-6 lg:py-10">
        <form onSubmit={submit} noValidate className={cn(panel, 'mx-auto flex w-full max-w-[640px] flex-col gap-5')}>
          <div role="tablist" aria-label="Find your parcel by" className="flex gap-2 rounded-[12px] border border-line bg-surface p-1 pastel:rounded-[18px]">
            <button type="button" role="tab" aria-selected={mode === 'number'} onClick={() => setMode('number')} className={tab(mode === 'number')}>
              Tracking number
            </button>
            <button type="button" role="tab" aria-selected={mode === 'order'} onClick={() => setMode('order')} className={tab(mode === 'order')}>
              Order number
            </button>
          </div>
          {mode === 'number' ? (
            <Field label="Tracking number" htmlFor="tracking-number" hint="It is in the WhatsApp message we sent when your parcel left the shop.">
              <Input
                id="tracking-number"
                value={trackingNumber}
                onChange={(event) => setTrackingNumber(event.target.value)}
                autoComplete="off"
                autoCapitalize="characters"
                maxLength={40}
                required
              />
            </Field>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Order number" htmlFor="order-number">
                <Input id="order-number" value={orderId} onChange={(event) => setOrderId(event.target.value)} inputMode="numeric" maxLength={13} required />
              </Field>
              <Field label="Phone number" htmlFor="order-phone" hint="The one you ordered with.">
                <Input
                  id="order-phone"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  type="tel"
                  autoComplete="tel"
                  maxLength={20}
                  required
                />
              </Field>
            </div>
          )}
          <button type="submit" disabled={busy} className={inkButton({ tone: 'solid', size: 'lg', className: 'w-full sm:w-auto sm:self-start' })}>
            <PackageSearch size={18} aria-hidden="true" />
            {busy ? 'Looking...' : 'Track'}
          </button>
        </form>
        <div className="mx-auto flex w-full max-w-[640px] flex-col gap-4" aria-live="polite">
          {error && <Notice tone="error">{error}</Notice>}
          {answer && !answer.booked && <Notice tone="info">{answer.message}</Notice>}
          {answer?.booked && <ParcelResult parcel={answer} />}
        </div>
      </div>
    </StoreShell>
  );
}

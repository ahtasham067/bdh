'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ExternalLink, MessageCircle, Printer, RefreshCw, RotateCw, Truck, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { inkButton, inkLink } from '@/components/ink/button';
import { Field, NativeSelect } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { authFetch } from '@/lib/client/auth-session';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import { formatOrderTime } from '@/lib/client/orders';
import { COURIER_SERVICES, courierService, type CourierServiceCode } from '@/lib/courier-rate-card';
import { formatCurrency } from '@/lib/currency';
import { cn } from '@/lib/utils';

// The admin order page's courier card (docs/COURIER.md): book the order with the courier ("Book on Leopards":
// city from its list, weight, parcels, service, instructions; the cash to collect is the order's, shown,
// never typed), then its consignment number, where the parcel is, Refresh, Cancel before pickup, and the
// label. A booking that failed (staff's or the automatic one) shows why, whether it is tried again by
// itself, and Retry.

export interface Shipment {
  id: number;
  provider: string;
  status: 'booking' | 'booked' | 'cancelled' | 'failed';
  trackingNumber: string | null;
  slipUrl: string | null;
  codAmount: number;
  weightKg: number;
  pieces: number;
  /** Null only for a booking that needs attention before a courier city was found. */
  city: { id: string; name: string } | null;
  instructions: string | null;
  courierStatus: string | null;
  courierStatusAt: string | null;
  events: { status: string; at: string | null; detail?: string | null }[];
  delivered: boolean;
  error: string | null;
  lastSyncedAt: string | null;
  bookedAt: string | null;
  cancelledAt: string | null;
  /** Booked by the automatic booking, not by staff. */
  auto: boolean;
  attempts: number;
  /** When the automatic booking tries again by itself (null: it won't). */
  retryAt: string | null;
  needsAttention: boolean;
  service: CourierServiceCode | null;
  /** The courier's name for the service, as sent. */
  shipmentType: string | null;
}

interface CourierState {
  enabled: boolean;
  courier: string | null;
  codAmount: number;
  problem: string | null;
  shipment: Shipment | null;
  autoBook: boolean;
  /** Whether the courier gives a charge estimate. */
  tariff: boolean;
  /** Set while the live Leopards account is used from a build that isn't the production site: bookings are REAL. */
  liveTest?: string;
  /** Whether WhatsApp is set up (the tracking number goes out on it). */
  whatsapp?: boolean;
  /** The tracking number's WhatsApp message, null before one was tried. */
  trackingMessage?: TrackingMessage | null;
  /** The courier's own page for the booked parcel (LEOPARDS_TRACKING_URL), or null. */
  courierUrl?: string | null;
}

interface TrackingMessage {
  status: 'pending' | 'sent' | 'delivered' | 'read' | 'failed';
  trackingNumber: string | null;
  error: string | null;
  attempts: number;
  lastAttemptAt: string | null;
}

const MESSAGE_STATES: Record<TrackingMessage['status'], string> = {
  pending: 'being sent',
  sent: 'sent',
  delivered: 'delivered',
  read: 'read',
  failed: 'not sent',
};

/** Automatic tries in all (lib/server/backend/courier-booking.ts MAX_AUTO_ATTEMPTS). */
const AUTO_TRIES = 3;

const card = 'flex min-w-0 flex-col gap-4 rounded-card border border-line bg-surface p-4 sm:p-5';

async function post<T>(path: string, body: unknown, action: string): Promise<T> {
  const response = await authFetch('admin', path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, { action }));
  return response.json() as Promise<T>;
}

/** The order's parcel weight in kg for the booking form (10 g to 100 kg, the courier's limits); 1 kg without one. */
function weightKgFor(grams: number | null | undefined): string {
  if (!grams || !Number.isFinite(grams)) return '1';
  return String(Number((Math.min(100_000, Math.max(10, grams)) / 1000).toFixed(3)));
}

/**
 * `weightGrams`, `city`, `cityId` and `service`: the order's parcel weight, delivery city (and Leopards'
 * id for it, kept since the list came from Leopards) and the courier service it was charged for, which
 * fill the booking form (that city is chosen once the courier's list has loaded: by its id, else by name).
 */
export function CourierCard({
  orderId,
  weightGrams = null,
  city = null,
  cityId: orderCityId = null,
  service: orderService = null,
}: {
  orderId: number;
  weightGrams?: number | null;
  city?: string | null;
  cityId?: string | null;
  service?: CourierServiceCode | null;
}) {
  const [state, setState] = useState<CourierState | null>(null);
  const [cities, setCities] = useState<{ id: string; name: string }[] | null>(null);
  const [cityId, setCityId] = useState('');
  const [weight, setWeight] = useState(() => weightKgFor(weightGrams));
  const [pieces, setPieces] = useState('1');
  const [instructions, setInstructions] = useState('');
  const [service, setService] = useState<string>(orderService ?? '');
  const [tariff, setTariff] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    let active = true;
    authFetch('admin', `/api/admin/orders/${orderId}/shipment`, { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, { action: 'load the courier booking' }));
        const data = (await response.json()) as CourierState;
        if (active) setState(data);
      })
      .catch((failure) => active && setError(thrownErrorMessage(failure, { action: 'load the courier booking' })));
    return () => {
      active = false;
    };
  }, [orderId]);

  const active = state?.shipment && (state.shipment.status === 'booked' || state.shipment.status === 'booking') ? state.shipment : null;
  const canBook = Boolean(state?.enabled && !state.problem && !active);

  useEffect(() => {
    if (!canBook || cities !== null) return;
    authFetch('admin', '/api/admin/courier/cities', { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, { action: "load the courier's cities" }));
        const list = ((await response.json()) as { cities: { id: string; name: string }[] }).cities;
        setCities(list);
        // The order's own city: Leopards' id kept with the order, else the courier city of that name.
        const wanted = city?.trim().toLowerCase();
        const match =
          (orderCityId ? list.find((entry) => entry.id === orderCityId) : undefined) ??
          (wanted ? list.find((entry) => entry.name.trim().toLowerCase() === wanted) : undefined);
        if (match) setCityId((current) => current || match.id);
      })
      .catch((failure) => setError(thrownErrorMessage(failure, { action: "load the courier's cities" })));
  }, [canBook, cities, city, orderCityId]);

  const run = async (name: string, work: () => Promise<void>) => {
    setError('');
    setBusy(name);
    try {
      await work();
    } catch (failure) {
      setError(thrownErrorMessage(failure, { action: name }));
    } finally {
      setBusy('');
    }
  };
  const fields = { cityId, weightKg: weight, pieces: Number(pieces), instructions, ...(service && { service }) };
  const retry = () =>
    run('try the booking again', async () =>
      update(
        await post<{ shipment: Shipment; trackingMessage?: TrackingMessage | null }>(
          `/api/admin/orders/${orderId}/shipment/retry`,
          {},
          'try the booking again',
        ),
      ),
    );
  const failed = state?.shipment?.status === 'failed' ? state.shipment : null;
  const update = (answer: { shipment: Shipment | null; trackingMessage?: TrackingMessage | null }) =>
    setState((current) =>
      current ? { ...current, shipment: answer.shipment, ...(answer.trackingMessage !== undefined && { trackingMessage: answer.trackingMessage }) } : current,
    );

  return (
    <section aria-labelledby="courier-heading" className={card}>
      <h2 id="courier-heading" className="font-display text-[17px] font-semibold leading-tight">
        Courier
      </h2>
      {error && <Notice tone="error">{error}</Notice>}
      {state?.liveTest && (
        <Notice tone="warning">
          <strong data-testid="live-leopards-warning">{state.liveTest}</strong> Bookings from here say &ldquo;TEST ORDER - DO NOT PICK UP - WILL BE
          CANCELLED&rdquo;.
        </Notice>
      )}
      {!state ? (
        !error && <p className="text-ink-muted">Loading...</p>
      ) : !state.enabled ? (
        <p className="text-[15px] text-ink-muted">{state.problem}</p>
      ) : active ? (
        <div className="flex flex-col gap-3 text-[15px]">
          <p>
            <span className="font-bold">{state.courier}</span> · CN <span className="font-bold">{active.trackingNumber ?? 'being booked'}</span>
          </p>
          {(active.auto || active.service) && (
            <p className="text-[14px] text-ink-muted">
              {[
                active.auto ? 'Booked automatically' : null,
                active.service ? `${courierService(active.service)?.name ?? active.service}${active.shipmentType ? ` (${active.shipmentType})` : ''}` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
          <p className="text-ink-soft">
            {active.courierStatus ?? 'Booked'}
            {active.courierStatusAt ? ` · ${formatOrderTime(active.courierStatusAt)}` : ''}
          </p>
          <p className="text-ink-soft">
            To {active.city?.name} · {active.weightKg} kg · {active.pieces} {active.pieces === 1 ? 'parcel' : 'parcels'} · collect{' '}
            {active.codAmount > 0 ? formatCurrency(active.codAmount) : 'nothing (paid online)'}
          </p>
          {active.bookedAt && <p className="text-[14px] text-ink-muted">Booked {formatOrderTime(active.bookedAt)}</p>}
          {state.whatsapp && (
            <p className={cn('text-[14px]', state.trackingMessage?.status === 'failed' ? 'text-sale' : 'text-ink-muted')} data-testid="tracking-message">
              Tracking number on WhatsApp:{' '}
              {state.trackingMessage
                ? `${MESSAGE_STATES[state.trackingMessage.status]}${state.trackingMessage.lastAttemptAt ? ` · ${formatOrderTime(state.trackingMessage.lastAttemptAt)}` : ''}${
                    state.trackingMessage.status === 'failed' && state.trackingMessage.error ? `: ${state.trackingMessage.error}` : ''
                  }`
                : 'not sent yet'}
            </p>
          )}
          {active.events.length > 1 && (
            <ol aria-label="Tracking" className="flex flex-col gap-1 border-l-2 border-line pl-3 text-[14px]">
              {active.events.map((event, index) => (
                <li key={`${event.status}-${index}`}>
                  <span className="font-bold">{event.status}</span>
                  {event.at ? <span className="text-ink-muted"> · {formatOrderTime(event.at)}</span> : null}
                </li>
              ))}
            </ol>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy !== ''}
              onClick={() =>
                run('refresh the tracking', async () =>
                  update(await post<{ shipment: Shipment }>(`/api/admin/orders/${orderId}/shipment/refresh`, {}, 'refresh the tracking')),
                )
              }
              className={inkButton({ tone: 'outline', size: 'card', className: 'px-3' })}
            >
              <RefreshCw size={16} aria-hidden="true" />
              {busy === 'refresh the tracking' ? 'Refreshing...' : 'Refresh'}
            </button>
            <Link href={`/admin/orders/${orderId}/label`} target="_blank" className={inkButton({ tone: 'control', size: 'card', className: 'px-3' })}>
              <Printer size={16} aria-hidden="true" />
              Print label
            </Link>
            {state.courierUrl && (
              <a href={state.courierUrl} target="_blank" rel="noopener noreferrer" className={inkButton({ tone: 'control', size: 'card', className: 'px-3' })}>
                <ExternalLink size={16} aria-hidden="true" />
                Open on Leopards
              </a>
            )}
            {state.whatsapp && (
              <button
                type="button"
                disabled={busy !== ''}
                onClick={() =>
                  run('send the tracking number on WhatsApp', async () => {
                    const answer = await post<{ trackingMessage: TrackingMessage | null; message?: string }>(
                      `/api/admin/orders/${orderId}/shipment/whatsapp`,
                      {},
                      'send the tracking number on WhatsApp',
                    );
                    setState((current) => (current ? { ...current, trackingMessage: answer.trackingMessage } : current));
                    if (answer.message) setError(answer.message);
                  })
                }
                className={inkButton({ tone: 'control', size: 'card', className: 'px-3' })}
              >
                <MessageCircle size={16} aria-hidden="true" />
                {busy === 'send the tracking number on WhatsApp' ? 'Sending...' : 'Resend WhatsApp'}
              </button>
            )}
            {!active.delivered && (
              <button
                type="button"
                disabled={busy !== ''}
                onClick={() =>
                  run('cancel the booking', async () =>
                    update(await post<{ shipment: Shipment }>(`/api/admin/orders/${orderId}/shipment/cancel`, {}, 'cancel the booking')),
                  )
                }
                className={inkButton({ tone: 'control', size: 'card', className: 'px-3 text-sale' })}
              >
                <X size={16} aria-hidden="true" />
                Cancel booking
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {failed && (
            <Notice tone="warning" title={failed.needsAttention ? 'Booking failed: needs attention' : 'Booking failed'}>
              <span className="flex flex-col gap-2">
                <span>
                  {failed.auto ? 'Automatic booking' : 'Last try'}: {failed.error ?? "the courier didn't take it."}
                </span>
                {!failed.needsAttention && failed.retryAt && (
                  <span>
                    Tried {failed.attempts} of {AUTO_TRIES} times; it is tried again automatically with the courier&apos;s daily update.
                  </span>
                )}
                {!state.problem && (
                  <span>
                    <button type="button" disabled={busy !== ''} onClick={retry} className={inkButton({ tone: 'outline', size: 'card', className: 'px-3' })}>
                      <RotateCw size={16} aria-hidden="true" />
                      {busy === 'try the booking again' ? 'Retrying...' : 'Retry booking'}
                    </button>
                  </span>
                )}
              </span>
            </Notice>
          )}
          {state.shipment?.status === 'cancelled' && (
            <p className="text-[14px] text-ink-muted">The last booking (CN {state.shipment.trackingNumber}) was cancelled.</p>
          )}
          {state.problem ? (
            <p className="text-[15px] text-ink-muted">{state.problem}</p>
          ) : (
            <>
              <p className="text-[15px] text-ink-soft">
                Book with {state.courier}. The rider collects{' '}
                <span className="font-bold">{state.codAmount > 0 ? formatCurrency(state.codAmount) : 'nothing (paid online)'}</span>.
              </p>
              <div className="grid grid-cols-2 gap-3 min-[480px]:grid-cols-3 lg:grid-cols-2">
                <Field label="City" htmlFor="courier-city" className="col-span-2 min-[480px]:col-span-1 lg:col-span-2">
                  <NativeSelect id="courier-city" value={cityId} onChange={(event) => setCityId(event.target.value)} disabled={cities === null}>
                    <option value="">{cities === null ? 'Loading...' : 'Choose a city'}</option>
                    {(cities ?? []).map((city) => (
                      <option key={city.id} value={city.id}>
                        {city.name}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field label="Weight (kg)" htmlFor="courier-weight">
                  <Input id="courier-weight" inputMode="decimal" value={weight} onChange={(event) => setWeight(event.target.value)} />
                </Field>
                <Field label="Parcels" htmlFor="courier-pieces">
                  <Input id="courier-pieces" inputMode="numeric" value={pieces} onChange={(event) => setPieces(event.target.value)} />
                </Field>
                <Field label="Service" htmlFor="courier-service" className="col-span-2 min-[480px]:col-span-3 lg:col-span-2">
                  <NativeSelect id="courier-service" value={service} onChange={(event) => setService(event.target.value)}>
                    {!orderService && <option value="">The courier&apos;s default</option>}
                    {COURIER_SERVICES.map((entry) => (
                      <option key={entry.code} value={entry.code}>
                        {entry.name}
                        {entry.code === orderService ? ' (charged)' : ''}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
              </div>
              <Field label="Instructions for the courier" htmlFor="courier-instructions" hint="Optional, up to 250 characters.">
                <Input id="courier-instructions" value={instructions} maxLength={250} onChange={(event) => setInstructions(event.target.value)} />
              </Field>
              {tariff !== null && <p className="text-[14px] text-ink-soft">The courier charges about {formatCurrency(tariff)}.</p>}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy !== ''}
                  onClick={() =>
                    run('book the order', async () =>
                      update(
                        await post<{ shipment: Shipment; trackingMessage?: TrackingMessage | null }>(
                          `/api/admin/orders/${orderId}/shipment`,
                          fields,
                          'book the order',
                        ),
                      ),
                    )
                  }
                  className={inkButton({ tone: 'solid', size: 'card', className: 'px-3' })}
                >
                  <Truck size={16} aria-hidden="true" />
                  {busy === 'book the order' ? 'Booking...' : 'Book on Leopards'}
                </button>
                {state.tariff && (
                  <button
                    type="button"
                    disabled={busy !== '' || !cityId}
                    onClick={() =>
                      run('ask the tariff', async () =>
                        setTariff((await post<{ amount: number }>(`/api/admin/orders/${orderId}/shipment/tariff`, fields, 'ask the tariff')).amount),
                      )
                    }
                    className={cn(inkLink, 'text-[14px] disabled:opacity-50')}
                  >
                    Estimate the charge
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}

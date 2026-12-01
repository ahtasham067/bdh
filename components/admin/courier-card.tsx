'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Printer, RefreshCw, Truck, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { inkButton, inkLink } from '@/components/ink/button';
import { Field, NativeSelect } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { authFetch } from '@/lib/client/auth-session';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import { formatOrderTime } from '@/lib/client/orders';
import { formatCurrency } from '@/lib/currency';
import { cn } from '@/lib/utils';

// The admin order page's courier card (docs/COURIER.md): book the order with the courier (city from
// its list, weight, parcels, instructions; the cash to collect is the order's, shown, never typed),
// then its consignment number, where the parcel is, Refresh, Cancel before pickup, and the label.

export interface Shipment {
  id: number;
  provider: string;
  status: 'booking' | 'booked' | 'cancelled' | 'failed';
  trackingNumber: string | null;
  slipUrl: string | null;
  codAmount: number;
  weightKg: number;
  pieces: number;
  city: { id: string; name: string };
  instructions: string | null;
  courierStatus: string | null;
  courierStatusAt: string | null;
  events: { status: string; at: string | null; detail?: string | null }[];
  delivered: boolean;
  error: string | null;
  lastSyncedAt: string | null;
  bookedAt: string | null;
  cancelledAt: string | null;
}

interface CourierState {
  enabled: boolean;
  courier: string | null;
  codAmount: number;
  problem: string | null;
  shipment: Shipment | null;
}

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
 * `weightGrams` and `city`: the order's parcel weight and delivery city (courier delivery), which fill the
 * booking form (the courier's city of the same name is chosen once its list has loaded).
 */
export function CourierCard({ orderId, weightGrams = null, city = null }: { orderId: number; weightGrams?: number | null; city?: string | null }) {
  const [state, setState] = useState<CourierState | null>(null);
  const [cities, setCities] = useState<{ id: string; name: string }[] | null>(null);
  const [cityId, setCityId] = useState('');
  const [weight, setWeight] = useState(() => weightKgFor(weightGrams));
  const [pieces, setPieces] = useState('1');
  const [instructions, setInstructions] = useState('');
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
        // The order's own city, when the courier lists it by that name.
        const wanted = city?.trim().toLowerCase();
        const match = wanted ? list.find((entry) => entry.name.trim().toLowerCase() === wanted) : undefined;
        if (match) setCityId((current) => current || match.id);
      })
      .catch((failure) => setError(thrownErrorMessage(failure, { action: "load the courier's cities" })));
  }, [canBook, cities, city]);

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
  const fields = { cityId, weightKg: weight, pieces: Number(pieces), instructions };
  const update = (shipment: Shipment | null) => setState((current) => (current ? { ...current, shipment } : current));

  return (
    <section aria-labelledby="courier-heading" className={card}>
      <h2 id="courier-heading" className="font-display text-[17px] font-semibold leading-tight">
        Courier
      </h2>
      {error && <Notice tone="error">{error}</Notice>}
      {!state ? (
        !error && <p className="text-ink-muted">Loading...</p>
      ) : !state.enabled ? (
        <p className="text-[15px] text-ink-muted">{state.problem}</p>
      ) : active ? (
        <div className="flex flex-col gap-3 text-[15px]">
          <p>
            <span className="font-bold">{state.courier}</span> · CN <span className="font-bold">{active.trackingNumber ?? 'being booked'}</span>
          </p>
          <p className="text-ink-soft">
            {active.courierStatus ?? 'Booked'}
            {active.courierStatusAt ? ` · ${formatOrderTime(active.courierStatusAt)}` : ''}
          </p>
          <p className="text-ink-soft">
            To {active.city.name} · {active.weightKg} kg · {active.pieces} {active.pieces === 1 ? 'parcel' : 'parcels'} · collect{' '}
            {active.codAmount > 0 ? formatCurrency(active.codAmount) : 'nothing (paid online)'}
          </p>
          {active.bookedAt && <p className="text-[14px] text-ink-muted">Booked {formatOrderTime(active.bookedAt)}</p>}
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
                  update((await post<{ shipment: Shipment }>(`/api/admin/orders/${orderId}/shipment/refresh`, {}, 'refresh the tracking')).shipment),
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
            {!active.delivered && (
              <button
                type="button"
                disabled={busy !== ''}
                onClick={() =>
                  run('cancel the booking', async () =>
                    update((await post<{ shipment: Shipment }>(`/api/admin/orders/${orderId}/shipment/cancel`, {}, 'cancel the booking')).shipment),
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
          {state.shipment?.status === 'failed' && state.shipment.error && <Notice tone="warning">Last try: {state.shipment.error}</Notice>}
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
                      update((await post<{ shipment: Shipment }>(`/api/admin/orders/${orderId}/shipment`, fields, 'book the order')).shipment),
                    )
                  }
                  className={inkButton({ tone: 'solid', size: 'card', className: 'px-3' })}
                >
                  <Truck size={16} aria-hidden="true" />
                  {busy === 'book the order' ? 'Booking...' : `Book with ${state.courier}`}
                </button>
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
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}

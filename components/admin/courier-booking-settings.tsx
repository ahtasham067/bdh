'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Input } from '@/components/ui/input';
import { AdminMessage } from '@/components/ink/admin';
import { inkButton, inkLink } from '@/components/ink/button';
import { Field } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { authFetch } from '@/lib/client/auth-session';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import { COURIER_SERVICES } from '@/lib/courier-rate-card';
import { parseCourierBookingSettings, type ShipmentTypeNames } from '@/lib/courier-settings';

// Store → Delivery charges: the "Leopards booking" section (docs/COURIER.md). The switch that books every
// delivery order with the courier once it is Approved (off by default), and Leopards' name for each service
// (its booking's shipment type). Its own form and Save, apart from the rates.

interface SettingsResponse {
  autoBook: boolean;
  shipmentTypes: ShipmentTypeNames;
  courier: string | null;
  suggestions: string[];
  /** Set while the live Leopards account is used from a build that isn't the production site: the warning to show. */
  liveTest?: string;
}

const LOAD = { action: 'load the courier booking settings' };
const SAVE = { action: 'save the courier booking settings' };

export function CourierBookingSettings() {
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [autoBook, setAutoBook] = useState(false);
  const [names, setNames] = useState<ShipmentTypeNames>({ express: '', economy: '', overland: '' });
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  const [invalid, setInvalid] = useState<string[]>([]);
  const [success, setSuccess] = useState('');
  const [saving, setSaving] = useState(false);

  const apply = (next: SettingsResponse) => {
    setData(next);
    setAutoBook(next.autoBook);
    setNames(next.shipmentTypes);
  };

  useEffect(() => {
    let active = true;
    authFetch('admin', '/api/admin/courier/settings', { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, LOAD));
        const next = (await response.json()) as SettingsResponse;
        if (!active) return;
        apply(next);
        setLoadError('');
      })
      .catch((failure) => active && setLoadError(thrownErrorMessage(failure, LOAD)));
    return () => {
      active = false;
    };
  }, [attempt]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    const body = { autoBook, shipmentTypes: names };
    const { problems } = parseCourierBookingSettings(body);
    setInvalid(problems.map((problem) => problem.field));
    if (problems.length > 0) {
      setError(problems.map((problem) => problem.message).join(' '));
      return;
    }
    setSaving(true);
    try {
      const response = await authFetch('admin', '/api/admin/courier/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (response.status === 422) {
        const answer = await response.json().catch(() => null);
        setInvalid(Array.isArray(answer?.problems) ? answer.problems.map((problem: { path: string }) => problem.path) : []);
        setError(typeof answer?.message === 'string' ? answer.message : 'Some values are not right. Please check them.');
        return;
      }
      if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, SAVE));
      const saved = (await response.json()) as SettingsResponse;
      apply(saved);
      setInvalid([]);
      setSuccess(
        saved.autoBook
          ? 'Saved. Delivery orders are now booked with the courier once they are approved; orders approved before are booked from their page.'
          : 'Saved. Orders are booked from their page only.',
      );
    } catch (failure) {
      setError(thrownErrorMessage(failure, SAVE));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section aria-labelledby="courier-booking-heading" className="flex flex-col gap-5 rounded-card border border-line bg-surface p-5 sm:p-6">
      <div className="flex flex-col gap-1">
        <h2 id="courier-booking-heading" className="font-display text-[18px] font-semibold">
          Leopards booking
        </h2>
        <p className="text-[15px] text-ink-soft">
          Booking never holds up an order: if the courier can&apos;t take it, the order page shows why, and staff can Retry or book it there.
        </p>
      </div>
      {loadError ? (
        <Notice tone="error">
          {loadError}{' '}
          <button type="button" onClick={() => setAttempt((count) => count + 1)} className={inkLink}>
            Try again
          </button>
        </Notice>
      ) : !data ? (
        <AdminMessage>Loading...</AdminMessage>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
          {!data.courier && <Notice tone="warning">The courier isn&apos;t connected to the site yet, so nothing is booked, whatever is set here.</Notice>}
          {data.liveTest && (
            <Notice tone="warning">
              <strong data-testid="live-leopards-warning">{data.liveTest}</strong> Keep this switch off while testing: book one parcel at a time with Book now.
            </Notice>
          )}
          <label className="flex min-h-11 cursor-pointer items-start gap-3 text-[15px]">
            <input type="checkbox" checked={autoBook} onChange={(event) => setAutoBook(event.target.checked)} className="mt-0.5 size-5 shrink-0 accent-brand" />
            <span className="flex flex-col gap-1">
              <span className="font-bold">Book with Leopards automatically when an order is approved</span>
              <span className="text-ink-soft">
                Every delivery order, as soon as it is Approved: the customer confirmed it on WhatsApp, paid online, or staff approved it. The customer then
                gets the tracking number on WhatsApp. Pickup orders and staff&apos;s phone orders are never booked by themselves (staff use Book on Leopards).
                Off: staff book each order from its page.
              </span>
            </span>
          </label>
          <div className="flex flex-col gap-3">
            <p className="text-[15px] text-ink-soft">
              Leopards&apos; name for each service, as its booking takes it. Leopards&apos; document names only &ldquo;overnight&rdquo;; ask Leopards for the
              others. Left blank, orders charged for that service wait on their page for staff.
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {COURIER_SERVICES.map((service) => (
                <Field key={service.code} label={service.name} htmlFor={`shipment-type-${service.code}`}>
                  <Input
                    id={`shipment-type-${service.code}`}
                    value={names[service.code]}
                    maxLength={50}
                    list={data.suggestions.length > 0 ? 'courier-shipment-types' : undefined}
                    aria-invalid={invalid.includes(`shipmentTypes.${service.code}`) || undefined}
                    onChange={(event) => setNames((current) => ({ ...current, [service.code]: event.target.value }))}
                  />
                </Field>
              ))}
            </div>
            {data.suggestions.length > 0 && (
              <datalist id="courier-shipment-types">
                {data.suggestions.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            )}
          </div>
          {error && (
            <Notice tone="error" title="Not saved">
              {error}
            </Notice>
          )}
          {success && <Notice tone="success">{success}</Notice>}
          <div>
            <button type="submit" disabled={saving} className={inkButton({ tone: 'solid', size: 'lg' })}>
              {saving ? 'Saving...' : 'Save Leopards booking'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { CourierBookingSettings } from '@/components/admin/courier-booking-settings';
import { CourierCitiesSync, type CityListStatus } from '@/components/admin/courier-cities-sync';
import { AdminMessage, AdminShell, AdminTitle, useAdminAllowed } from '@/components/ink/admin';
import { inkButton, inkLink } from '@/components/ink/button';
import { CityPicker } from '@/components/ink/city-picker';
import { Field } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { draftGrams, WeightInput, type WeightDraft } from '@/components/ink/weight-input';
import { useDeliveryCities } from '@/hooks/use-delivery-cities';
import { refreshStoreSettings } from '@/hooks/use-store-settings';
import { authFetch } from '@/lib/client/auth-session';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import {
  COURIER_SERVICES,
  parseRateCard,
  RATE_CARD_LIMITS,
  type CourierService,
  type CourierServiceCode,
  type RateCard,
  type RateCardProblem,
} from '@/lib/courier-rate-card';
import { formatCurrency } from '@/lib/currency';
import { listedCity, type DeliveryCity } from '@/lib/delivery-cities';
import { formatWeight, weightInputFrom } from '@/lib/weight';

// Store → Delivery charges (Leopards): the courier's COD rate card, every value editable (weight slabs,
// their prices, the step above the last slab and its price, the fuel surcharge and GST of each service),
// the origin city whose customers get the "local" prices (one of Leopards' own cities), the default weight
// of a product without one, and the free-delivery amount; above them, Leopards' city list (the cities
// customers can choose) and its "Update Leopards cities" button. Orders are charged the cheapest service for their weight and city
// (worked out by the server, lib/server/courier-tariff.ts); customers never see which. PUT
// /api/admin/delivery-charges saves everything together; the example asks the server what a parcel costs.

const LOAD = { action: 'load the delivery charges' };
const SAVE = { action: 'save the delivery charges' };
const PREVIEW = { action: 'work out the example' };

const SLAB_LIMITS = { minGrams: 1, maxGrams: RATE_CARD_LIMITS.maxGrams };

interface SlabDraft {
  upTo: WeightDraft;
  local: string;
  other: string;
}

interface ServiceDraft {
  zoned: boolean;
  slabs: SlabDraft[];
  step: WeightDraft;
  extraLocal: string;
  extraOther: string;
  fuel: string;
  gst: string;
}

type CardDraft = Record<CourierServiceCode, ServiceDraft>;

interface ChargesResponse {
  rateCard: RateCard;
  originCity: string;
  defaultWeightGrams: number;
  freeDeliveryThreshold: number;
  /** Leopards' cities parcels may start from (empty while no list is saved). */
  originCities?: string[];
  /** Whether the saved origin is one of them; null while no list is saved. */
  originCityListed?: boolean | null;
  courierCities?: CityListStatus;
}

const asCities = (names: readonly string[] | undefined): DeliveryCity[] => (names ?? []).map((name) => ({ name, id: null }));

interface ServiceCharge {
  code: CourierServiceCode;
  name: string;
  transit: string;
  base: number;
  fuel: number;
  gst: number;
  total: number;
}

interface PreviewResponse {
  zone: 'local' | 'other';
  weightGrams: number;
  services: ServiceCharge[];
  chosen: ServiceCharge;
  city: string;
  originCity: string;
}

const text = (value: number) => String(value);

function draftFrom(card: RateCard): CardDraft {
  const draft = {} as CardDraft;
  for (const service of COURIER_SERVICES) {
    const rates = card[service.code];
    draft[service.code] = {
      zoned: rates.zoned,
      slabs: rates.slabs.map((slab) => ({ upTo: weightInputFrom(slab.upToGrams), local: text(slab.local), other: text(slab.other) })),
      step: weightInputFrom(rates.extraStepGrams),
      extraLocal: text(rates.extraLocal),
      extraOther: text(rates.extraOther),
      fuel: text(rates.fuelPercent),
      gst: text(rates.gstPercent),
    };
  }
  return draft;
}

/** A typed number as the API takes it: the number, or the text as typed (the server names what is wrong). */
const amountOf = (value: string) => {
  const clean = value.replace(/,/g, '').trim();
  return clean !== '' && /^\d+(\.\d+)?$/.test(clean) ? Number(clean) : value;
};
const gramsOf = (draft: WeightDraft) => {
  const grams = draftGrams(draft, SLAB_LIMITS);
  return grams === null || Number.isNaN(grams) ? draft.value : grams;
};

function cardPayload(draft: CardDraft) {
  const card: Record<string, unknown> = {};
  for (const service of COURIER_SERVICES) {
    const entry = draft[service.code];
    card[service.code] = {
      zoned: entry.zoned,
      slabs: entry.slabs.map((slab) => ({
        upToGrams: gramsOf(slab.upTo),
        local: amountOf(slab.local),
        other: entry.zoned ? amountOf(slab.other) : amountOf(slab.local),
      })),
      extraStepGrams: gramsOf(entry.step),
      extraLocal: amountOf(entry.extraLocal),
      extraOther: entry.zoned ? amountOf(entry.extraOther) : amountOf(entry.extraLocal),
      fuelPercent: amountOf(entry.fuel),
      gstPercent: amountOf(entry.gst),
    };
  }
  return card;
}

function ServiceSection({
  service,
  value,
  onChange,
  originCity,
  invalid,
}: {
  service: CourierService;
  value: ServiceDraft;
  onChange: (next: ServiceDraft) => void;
  originCity: string;
  invalid: (path: string) => boolean;
}) {
  const code = service.code;
  const setSlab = (index: number, patch: Partial<SlabDraft>) =>
    onChange({ ...value, slabs: value.slabs.map((slab, at) => (at === index ? { ...slab, ...patch } : slab)) });
  const local = value.zoned ? `Within ${originCity || 'the origin city'} (₨)` : 'Price (₨)';
  return (
    <section aria-labelledby={`${code}-heading`} className="flex flex-col gap-5 rounded-card border border-line bg-surface p-5 sm:p-6">
      <div className="flex flex-col gap-1">
        <h2 id={`${code}-heading`} className="font-display text-[18px] font-semibold">
          {service.name}
        </h2>
        <p className="text-[15px] text-ink-soft">{service.transit}. Customers never see the service or its time, only the charge.</p>
      </div>

      <label className="flex cursor-pointer items-center gap-2.5 text-[15px] text-ink">
        <input
          id={`${code}-zoned`}
          type="checkbox"
          checked={value.zoned}
          onChange={(event) => onChange({ ...value, zoned: event.target.checked })}
          className="size-5 shrink-0 accent-brand"
        />
        Different prices within the origin city and for other cities
      </label>

      <fieldset className="flex min-w-0 flex-col gap-3">
        <legend className="mb-2 text-[16px] font-bold">Weight slabs</legend>
        {value.slabs.map((slab, index) => (
          <div
            key={index}
            className="grid grid-cols-1 items-end gap-3 rounded-[12px] border border-line p-3 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
          >
            <Field label={`Slab ${index + 1}: up to`} htmlFor={`${code}-slab-${index}-up-to`}>
              <WeightInput
                id={`${code}-slab-${index}-up-to`}
                value={slab.upTo}
                onChange={(upTo) => setSlab(index, { upTo })}
                placeholder="e.g. 500"
                invalid={invalid(`${code}.slabs.${index}.upToGrams`)}
              />
            </Field>
            <Field label={local} htmlFor={`${code}-slab-${index}-local`}>
              <Input
                id={`${code}-slab-${index}-local`}
                inputMode="decimal"
                value={slab.local}
                onChange={(event) => setSlab(index, { local: event.target.value })}
                aria-invalid={invalid(`${code}.slabs.${index}.local`) || undefined}
              />
            </Field>
            {value.zoned ? (
              <Field label="Other cities (₨)" htmlFor={`${code}-slab-${index}-other`}>
                <Input
                  id={`${code}-slab-${index}-other`}
                  inputMode="decimal"
                  value={slab.other}
                  onChange={(event) => setSlab(index, { other: event.target.value })}
                  aria-invalid={invalid(`${code}.slabs.${index}.other`) || undefined}
                />
              </Field>
            ) : (
              <span className="hidden sm:block" />
            )}
            <button
              type="button"
              onClick={() => onChange({ ...value, slabs: value.slabs.filter((_, at) => at !== index) })}
              disabled={value.slabs.length <= 1}
              aria-label={`Remove slab ${index + 1}`}
              className={inkButton({ tone: 'control', size: 'card' })}
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          </div>
        ))}
        <div>
          <button
            type="button"
            disabled={value.slabs.length >= RATE_CARD_LIMITS.maxSlabs}
            onClick={() => onChange({ ...value, slabs: [...value.slabs, { upTo: { value: '', unit: 'g' }, local: '', other: '' }] })}
            className={inkButton({ tone: 'outline', size: 'card' })}
          >
            <Plus size={16} aria-hidden="true" />
            Add slab
          </button>
        </div>
      </fieldset>

      <fieldset className="flex min-w-0 flex-col gap-3">
        <legend className="mb-2 text-[16px] font-bold">Above the last slab</legend>
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-3">
          <Field label="For each further" htmlFor={`${code}-extra-step`} hint="Part of a step counts as a whole step.">
            <WeightInput
              id={`${code}-extra-step`}
              value={value.step}
              onChange={(step) => onChange({ ...value, step })}
              invalid={invalid(`${code}.extraStepGrams`)}
            />
          </Field>
          <Field label={local} htmlFor={`${code}-extra-local`}>
            <Input
              id={`${code}-extra-local`}
              inputMode="decimal"
              value={value.extraLocal}
              onChange={(event) => onChange({ ...value, extraLocal: event.target.value })}
              aria-invalid={invalid(`${code}.extraLocal`) || undefined}
            />
          </Field>
          {value.zoned && (
            <Field label="Other cities (₨)" htmlFor={`${code}-extra-other`}>
              <Input
                id={`${code}-extra-other`}
                inputMode="decimal"
                value={value.extraOther}
                onChange={(event) => onChange({ ...value, extraOther: event.target.value })}
                aria-invalid={invalid(`${code}.extraOther`) || undefined}
              />
            </Field>
          )}
        </div>
      </fieldset>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Fuel surcharge (%)" htmlFor={`${code}-fuel`} hint="On the base charge.">
          <Input
            id={`${code}-fuel`}
            inputMode="decimal"
            value={value.fuel}
            onChange={(event) => onChange({ ...value, fuel: event.target.value })}
            aria-invalid={invalid(`${code}.fuelPercent`) || undefined}
            className="max-w-[160px]"
          />
        </Field>
        <Field label="GST (%)" htmlFor={`${code}-gst`} hint="On the base charge plus fuel.">
          <Input
            id={`${code}-gst`}
            inputMode="decimal"
            value={value.gst}
            onChange={(event) => onChange({ ...value, gst: event.target.value })}
            aria-invalid={invalid(`${code}.gstPercent`) || undefined}
            className="max-w-[160px]"
          />
        </Field>
      </div>
    </section>
  );
}

export default function DeliveryChargesPage() {
  // Only for those who may change delivery: nobody else's browser asks for the rates.
  const allowed = useAdminAllowed('delivery.update');
  const [draft, setDraft] = useState<CardDraft | null>(null);
  const [originCity, setOriginCity] = useState('');
  // Leopards' city list: the origin's choices, and its last refresh (the "Leopards cities" box).
  const [originCities, setOriginCities] = useState<DeliveryCity[]>([]);
  const [savedOriginListed, setSavedOriginListed] = useState<boolean | null>(null);
  const [cityStatus, setCityStatus] = useState<CityListStatus | null>(null);
  const { cities: exampleCities, reload: reloadCities } = useDeliveryCities();
  const [defaultWeight, setDefaultWeight] = useState<WeightDraft>({ value: '', unit: 'g' });
  const [threshold, setThreshold] = useState('');
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [problems, setProblems] = useState<RateCardProblem[]>([]);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [saving, setSaving] = useState(false);
  // The example: what a parcel of a weight to a city would cost with the rates on the page.
  const [exampleWeight, setExampleWeight] = useState<WeightDraft>({ value: '3', unit: 'kg' });
  const [exampleCity, setExampleCity] = useState('');
  const [example, setExample] = useState<PreviewResponse | null>(null);
  const [exampleError, setExampleError] = useState('');

  const apply = (data: ChargesResponse) => {
    setDraft(draftFrom(data.rateCard));
    setOriginCity(data.originCity);
    setDefaultWeight(weightInputFrom(data.defaultWeightGrams));
    setThreshold(String(Number(data.freeDeliveryThreshold)));
    setExampleCity((current) => current || data.originCity);
    setOriginCities(asCities(data.originCities));
    setSavedOriginListed(data.originCityListed ?? null);
    if (data.courierCities) setCityStatus(data.courierCities);
  };

  /** After "Update Leopards cities": the new list's origin choices and status, the rates being edited kept. */
  const citiesUpdated = (status: CityListStatus) => {
    setCityStatus(status);
    reloadCities();
    void authFetch('admin', '/api/admin/delivery-charges', { cache: 'no-store' })
      .then((response) => (response.ok ? (response.json() as Promise<ChargesResponse>) : null))
      .then((data) => {
        if (!data) return;
        setOriginCities(asCities(data.originCities));
        setSavedOriginListed(data.originCityListed ?? null);
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    if (!allowed) return;
    let active = true;
    authFetch('admin', '/api/admin/delivery-charges', { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, LOAD));
        const data: ChargesResponse = await response.json();
        if (!active) return;
        apply(data);
        setLoadError('');
      })
      .catch((failure) => {
        if (active) setLoadError(thrownErrorMessage(failure, LOAD));
      });
    return () => {
      active = false;
    };
  }, [attempt, allowed]);

  const invalid = (path: string) => problems.some((problem) => problem.path === path || problem.path.startsWith(`${path}.`));

  /** Everything the page sends, and what is wrong with it (the server checks the same). */
  const payload = () => {
    const rateCard = cardPayload(draft!);
    const found = [...parseRateCard(rateCard).problems];
    if (originCities.length > 0 ? !listedCity(originCity, originCities) : !originCity.trim()) {
      found.push({
        path: 'originCity',
        message: originCities.length > 0 ? "The origin city: please choose it from Leopards' city list." : 'Enter the origin city.',
      });
    }
    const grams = draftGrams(defaultWeight);
    if (grams === null || Number.isNaN(grams)) found.push({ path: 'defaultWeightGrams', message: 'Enter the default weight, from 1 g to 100 kg.' });
    const free = Number(threshold.replace(/,/g, '').trim());
    if (threshold.trim() === '' || !Number.isFinite(free) || free < 0) {
      found.push({ path: 'freeDeliveryThreshold', message: 'Enter the free-delivery amount as a number of 0 or more (0 turns free delivery off).' });
    }
    return { body: { rateCard, originCity, defaultWeightGrams: grams, freeDeliveryThreshold: amountOf(threshold) }, found };
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    const { body, found } = payload();
    setProblems(found);
    if (found.length > 0) {
      setError(found.map((problem) => problem.message).join(' '));
      return;
    }
    setSaving(true);
    try {
      const response = await authFetch('admin', '/api/admin/delivery-charges', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (response.status === 422) {
        const data = await response.json().catch(() => null);
        const serverProblems: RateCardProblem[] = Array.isArray(data?.problems) ? data.problems : [];
        setProblems(serverProblems);
        setError(typeof data?.message === 'string' ? data.message : 'Some values are not right. Please check them.');
        return;
      }
      if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, SAVE));
      apply((await response.json()) as ChargesResponse);
      setProblems([]);
      refreshStoreSettings();
      setSuccess('Saved. New orders and checkouts are charged with these rates; orders already placed keep theirs.');
    } catch (failure) {
      setError(thrownErrorMessage(failure, SAVE));
    } finally {
      setSaving(false);
    }
  };

  const workOutExample = async () => {
    setExampleError('');
    setExample(null);
    const grams = draftGrams(exampleWeight, SLAB_LIMITS);
    if (grams === null || Number.isNaN(grams)) {
      setExampleError('Enter the parcel’s weight.');
      return;
    }
    try {
      const response = await authFetch('admin', '/api/admin/delivery-charges/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ weightGrams: grams, city: exampleCity, originCity, rateCard: cardPayload(draft!) }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        setExampleError(typeof data?.message === 'string' ? data.message : await responseErrorMessage(response, PREVIEW));
        return;
      }
      setExample(data as PreviewResponse);
    } catch (failure) {
      setExampleError(thrownErrorMessage(failure, PREVIEW));
    }
  };

  return (
    <AdminShell requires="delivery.update">
      <AdminTitle
        title="Delivery charges (Leopards)"
        lead="The courier's COD rates by weight. Each order is charged the cheapest service for its weight and city; customers see only the charge."
      />

      {loadError ? (
        <Notice tone="error">
          {loadError}{' '}
          <button type="button" onClick={() => setAttempt((count) => count + 1)} className={inkLink}>
            Try again
          </button>
        </Notice>
      ) : !draft ? (
        <AdminMessage>Loading delivery charges...</AdminMessage>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
          {cityStatus && <CourierCitiesSync status={cityStatus} onSynced={citiesUpdated} />}
          <Notice tone="info">
            Each service: base = the price of the slab the parcel&apos;s weight falls in (above the last slab, its price plus one step price for each step or
            part of a step); then fuel = base × fuel %, GST = (base + fuel) × GST %, and the charge is base + fuel + GST, to the paisa. Only the order&apos;s
            total is rounded to a whole rupee.
          </Notice>

          {COURIER_SERVICES.map((service) => (
            <ServiceSection
              key={service.code}
              service={service}
              value={draft[service.code]}
              onChange={(next) => setDraft((current) => (current ? { ...current, [service.code]: next } : current))}
              originCity={originCity.trim()}
              invalid={invalid}
            />
          ))}

          <section aria-labelledby="general-heading" className="flex flex-col gap-5 rounded-card border border-line bg-surface p-5 sm:p-6">
            <h2 id="general-heading" className="font-display text-[18px] font-semibold">
              Origin city, default weight and free delivery
            </h2>
            <Field label="Origin city" htmlFor="origin-city" hint="The shop's own city: its customers get the local prices; every other city the other prices.">
              {originCities.length > 0 ? (
                <CityPicker
                  id="origin-city"
                  cities={originCities}
                  value={originCity}
                  onChange={setOriginCity}
                  invalid={invalid('originCity')}
                  placeholder="Choose the origin city"
                />
              ) : (
                <Input
                  id="origin-city"
                  value={originCity}
                  onChange={(event) => setOriginCity(event.target.value)}
                  aria-invalid={invalid('originCity') || undefined}
                />
              )}
            </Field>
            {savedOriginListed === false && (
              <Notice tone="warning">
                <span data-testid="origin-not-listed">
                  The saved origin city isn&apos;t in Leopards&apos; city list, so no customer gets the local prices and bookings can&apos;t start from it.
                  Choose it again from the list and save.
                </span>
              </Notice>
            )}
            <Field
              label="Default weight"
              htmlFor="default-weight"
              hint="Counted per piece for a product without a weight (the product list flags those products)."
            >
              <WeightInput
                id="default-weight"
                value={defaultWeight}
                onChange={setDefaultWeight}
                invalid={invalid('defaultWeightGrams')}
                className="max-w-[280px]"
              />
            </Field>
            <Field
              label="Free delivery from (₨)"
              htmlFor="free-delivery-threshold"
              hint="Orders with this much in items or more are delivered free (the shop pays the courier). Enter 0 to turn free delivery off."
            >
              <Input
                id="free-delivery-threshold"
                inputMode="numeric"
                value={threshold}
                onChange={(event) => setThreshold(event.target.value)}
                aria-invalid={invalid('freeDeliveryThreshold') || undefined}
                className="max-w-[240px]"
              />
            </Field>
          </section>

          {error && (
            <Notice tone="error" title="Not saved">
              {problems.length > 1 ? (
                <ul className="list-disc pl-5">
                  {problems.map((problem) => (
                    <li key={`${problem.path}:${problem.message}`}>{problem.message}</li>
                  ))}
                </ul>
              ) : (
                error
              )}
            </Notice>
          )}
          {success && <Notice tone="success">{success}</Notice>}
          <div>
            <button type="submit" disabled={saving} className={inkButton({ tone: 'solid', size: 'lg' })}>
              {saving ? 'Saving...' : 'Save delivery charges'}
            </button>
          </div>

          <section aria-labelledby="example-heading" className="flex flex-col gap-4 rounded-card border border-line bg-surface p-5 sm:p-6">
            <div className="flex flex-col gap-1">
              <h2 id="example-heading" className="font-display text-[18px] font-semibold">
                Example
              </h2>
              <p className="text-[15px] text-ink-soft">What a parcel would cost with the rates above (saved or not).</p>
            </div>
            <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_auto]">
              <Field label="Parcel weight" htmlFor="example-weight">
                <WeightInput id="example-weight" value={exampleWeight} onChange={setExampleWeight} placeholder="3" />
              </Field>
              <Field label="To" htmlFor="example-city">
                <CityPicker id="example-city" cities={exampleCities} value={exampleCity} onChange={setExampleCity} />
              </Field>
              <button type="button" onClick={() => void workOutExample()} className={inkButton({ tone: 'outline', size: 'card' })}>
                Work it out
              </button>
            </div>
            {exampleError && <Notice tone="error">{exampleError}</Notice>}
            {example && (
              <div className="flex flex-col gap-2" data-testid="delivery-example">
                <p className="text-[15px] text-ink">
                  {formatWeight(example.weightGrams)} to {example.city} ({example.zone === 'local' ? `within ${example.originCity}` : 'another city'}):{' '}
                  <strong>
                    {example.chosen.name}, {formatCurrency(example.chosen.total)}
                  </strong>
                </p>
                <table className="w-full text-left text-[14px]">
                  <thead>
                    <tr className="text-ink-muted">
                      <th className="py-1 pr-3 font-normal">Service</th>
                      <th className="py-1 pr-3 font-normal">Base</th>
                      <th className="py-1 pr-3 font-normal">Fuel</th>
                      <th className="py-1 pr-3 font-normal">GST</th>
                      <th className="py-1 font-normal">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {example.services.map((service) => (
                      <tr key={service.code} className={service.code === example.chosen.code ? 'font-bold text-ink' : 'text-ink-soft'}>
                        <td className="py-1 pr-3">{service.name}</td>
                        <td className="py-1 pr-3">{formatCurrency(service.base)}</td>
                        <td className="py-1 pr-3">{formatCurrency(service.fuel)}</td>
                        <td className="py-1 pr-3">{formatCurrency(service.gst)}</td>
                        <td className="py-1">{formatCurrency(service.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </form>
      )}

      {allowed && (
        <div className="mt-6">
          <CourierBookingSettings />
        </div>
      )}
    </AdminShell>
  );
}

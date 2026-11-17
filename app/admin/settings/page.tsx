'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { AdminMessage, AdminShell, AdminTitle, allows, useAdminIdentity } from '@/components/ink/admin';
import { inkButton, inkLink } from '@/components/ink/button';
import { Field } from '@/components/ink/form';
import { LocationPicker } from '@/components/ink/location-picker';
import { Notice } from '@/components/ink/notice';
import { refreshStoreSettings } from '@/hooks/use-store-settings';
import { authFetch } from '@/lib/client/auth-session';
import { formatCoordinates, formatKm, parseLocationText, type LatLng } from '@/lib/client/delivery-location';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import { formatCurrency } from '@/lib/currency';
import { distanceCharge } from '@/lib/delivery-pricing';
import { STORE_PIN } from '@/lib/store-contact';

const LOAD_SETTINGS = { action: 'load the settings' };
const SAVE_SETTINGS = { action: 'save the settings' };

type Pricing = 'flat' | 'distance' | 'zones';
/** GET / PUT /api/settings. */
interface SettingsResponse {
  deliveryCharge: number;
  freeDeliveryThreshold: number;
  deliveryPricing?: string;
  storeLocation?: LatLng | null;
  deliveryRatePerKm?: number | null;
  deliveryMinCharge?: number | null;
  deliveryMaxKm?: number | null;
  minimumOrderAmount?: number;
  zoneCenter?: LatLng | null;
  zoneRadiusKm?: number | null;
  withinCityCharge?: number | null;
  outsideCityCharge?: number | null;
  urgentEnabled?: boolean;
  urgentCharge?: number | null;
}

/** Suggested when distance pricing is first set up (the owner decides the amounts). */
const SUGGESTED = { rate: '25', minimum: '70', maxKm: '9' };
/** Suggested when city zones are first set up: Sahiwal's size, roughly. */
const SUGGESTED_ZONE = { radiusKm: '8' };
/** The distance the "for example" line prices. */
const EXAMPLE_KM = 3.2;

const toNumber = (text: string) => (text.trim() === '' ? Number.NaN : Number(text.replace(/,/g, '').trim()));
const isRupees = (value: number) => Number.isInteger(value) && value >= 0 && value <= 100_000;
/** The minimum order amount: whole rupees, 0 (no minimum) to the backend's cap. */
const isMinimumOrder = (value: number) => Number.isInteger(value) && value >= 0 && value <= 10_000_000;
const MINIMUM_ORDER_MESSAGE = 'Enter the minimum order amount as a whole number of rupees, 0 or more (0 means no minimum).';

export default function AdminSettingsPage() {
  const admin = useAdminIdentity();
  const [threshold, setThreshold] = useState('');
  const [saved, setSaved] = useState<number | null>(null);
  const [pricing, setPricing] = useState<Pricing>('flat');
  const [fixedCharge, setFixedCharge] = useState('');
  const [shop, setShop] = useState<LatLng>(STORE_PIN);
  const [shopText, setShopText] = useState(formatCoordinates(STORE_PIN));
  const [rate, setRate] = useState(SUGGESTED.rate);
  const [minimum, setMinimum] = useState(SUGGESTED.minimum);
  const [maxKm, setMaxKm] = useState(SUGGESTED.maxKm);
  // City zones: the city's centre and radius, and the charges inside and outside it.
  const [zoneCenter, setZoneCenter] = useState<LatLng>(STORE_PIN);
  const [zoneRadius, setZoneRadius] = useState(SUGGESTED_ZONE.radiusKm);
  const [withinCharge, setWithinCharge] = useState('');
  const [outsideCharge, setOutsideCharge] = useState('');
  // Urgent delivery: on or off, and its charge.
  const [urgentEnabled, setUrgentEnabled] = useState(false);
  const [urgentCharge, setUrgentCharge] = useState('');
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // The minimum order amount: its own form, saved on its own.
  const [minimumOrder, setMinimumOrder] = useState('');
  const [savedMinimum, setSavedMinimum] = useState(0);
  const [minimumError, setMinimumError] = useState('');
  const [minimumSuccess, setMinimumSuccess] = useState('');
  const [savingMinimum, setSavingMinimum] = useState(false);

  const applySettings = (data: SettingsResponse) => {
    setSavedMinimum(Number(data.minimumOrderAmount ?? 0));
    setSaved(Number(data.freeDeliveryThreshold));
    setThreshold(String(Number(data.freeDeliveryThreshold)));
    setPricing(data.deliveryPricing === 'distance' ? 'distance' : data.deliveryPricing === 'zones' ? 'zones' : 'flat');
    if (data.zoneCenter && Number.isFinite(data.zoneCenter.lat) && Number.isFinite(data.zoneCenter.lng)) setZoneCenter(data.zoneCenter);
    if (data.zoneRadiusKm != null) setZoneRadius(String(data.zoneRadiusKm));
    if (data.withinCityCharge != null) setWithinCharge(String(data.withinCityCharge));
    if (data.outsideCityCharge != null) setOutsideCharge(String(data.outsideCityCharge));
    setUrgentEnabled(data.urgentEnabled === true);
    if (data.urgentCharge != null) setUrgentCharge(String(data.urgentCharge));
    setFixedCharge(String(Number(data.deliveryCharge)));
    if (data.storeLocation && Number.isFinite(data.storeLocation.lat) && Number.isFinite(data.storeLocation.lng)) {
      setShop(data.storeLocation);
      setShopText(formatCoordinates(data.storeLocation));
    }
    if (data.deliveryRatePerKm != null) setRate(String(data.deliveryRatePerKm));
    if (data.deliveryMinCharge != null) setMinimum(String(data.deliveryMinCharge));
    if (data.deliveryMaxKm != null) setMaxKm(String(data.deliveryMaxKm));
  };

  useEffect(() => {
    let active = true;
    fetch('/api/settings', { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, LOAD_SETTINGS));
        const data = await response.json();
        if (!active) return;
        applySettings(data);
        setMinimumOrder(String(Number(data.minimumOrderAmount ?? 0)));
        setLoadError('');
      })
      .catch((failure) => {
        if (active) setLoadError(thrownErrorMessage(failure, LOAD_SETTINGS));
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  const moveShop = (point: LatLng) => {
    setShop(point);
    setShopText(formatCoordinates(point));
  };

  const example = isRupees(toNumber(rate)) && isRupees(toNumber(minimum)) ? distanceCharge(EXAMPLE_KM, toNumber(rate), toNumber(minimum)) : null;

  /** What is wrong with the form, in the order of its fields; empty when it can be saved. */
  const problems = (): string[] => {
    const found: string[] = [];
    if (pricing === 'flat') {
      if (!isRupees(toNumber(fixedCharge))) found.push('Enter the fixed delivery charge as a whole number of rupees, 0 or more.');
    } else if (pricing === 'zones') {
      const radius = toNumber(zoneRadius);
      if (!Number.isFinite(radius) || radius < 0.5 || radius > 200) found.push('Enter the city radius in km, from 0.5 to 200.');
      if (!isRupees(toNumber(withinCharge))) found.push('Enter the within-city charge as a whole number of rupees, 0 or more.');
      if (!isRupees(toNumber(outsideCharge))) found.push('Enter the outside-city charge as a whole number of rupees, 0 or more.');
    } else {
      if (!parseLocationText(shopText).ok) {
        found.push('Enter the shop\'s location as "latitude, longitude" (for example 30.651159, 73.1114), or place the pin on the map.');
      }
      if (!isRupees(toNumber(rate))) found.push('Enter the rate per km as a whole number of rupees, 0 or more.');
      if (!isRupees(toNumber(minimum))) found.push('Enter the minimum delivery charge as a whole number of rupees, 0 or more.');
      const km = toNumber(maxKm);
      if (!Number.isFinite(km) || km < 0.5 || km > 100) found.push('Enter the maximum delivery distance in km, from 0.5 to 100.');
    }
    const free = toNumber(threshold);
    if (!Number.isFinite(free) || free < 0) found.push('Enter the free-delivery amount as a number of 0 or more (0 turns free delivery off).');
    if (urgentEnabled && !isRupees(toNumber(urgentCharge))) found.push('Enter the urgent delivery charge as a whole number of rupees, 0 or more.');
    return found;
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    const found = problems();
    if (found.length > 0) {
      setError(found.join(' '));
      return;
    }
    setSaving(true);
    try {
      // Only the chosen method's settings are sent; the other methods' are kept for later. Urgent
      // delivery goes with any of them.
      const urgent = urgentEnabled ? { urgentEnabled: true, urgentCharge: toNumber(urgentCharge) } : { urgentEnabled: false };
      const body =
        pricing === 'flat'
          ? { deliveryPricing: pricing, fixedDeliveryCharge: toNumber(fixedCharge), freeDeliveryThreshold: toNumber(threshold), ...urgent }
          : pricing === 'zones'
            ? {
                deliveryPricing: pricing,
                zoneCenter,
                zoneRadiusKm: toNumber(zoneRadius),
                withinCityCharge: toNumber(withinCharge),
                outsideCityCharge: toNumber(outsideCharge),
                freeDeliveryThreshold: toNumber(threshold),
                ...urgent,
              }
            : {
                deliveryPricing: pricing,
                storeLocation: shop,
                deliveryRatePerKm: toNumber(rate),
                deliveryMinCharge: toNumber(minimum),
                deliveryMaxKm: toNumber(maxKm),
                freeDeliveryThreshold: toNumber(threshold),
                ...urgent,
              };
      const response = await authFetch('admin', '/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, SAVE_SETTINGS));
      const data: SettingsResponse = await response.json();
      applySettings(data);
      refreshStoreSettings();
      const next = Number(data.freeDeliveryThreshold);
      const free = next > 0 ? `Delivery is free on orders of ${formatCurrency(next)} or more.` : 'Free delivery is off.';
      const urgentText = data.urgentEnabled ? ` Urgent delivery: ${formatCurrency(Number(data.urgentCharge))}.` : '';
      setSuccess(
        (data.deliveryPricing === 'distance'
          ? `Saved. Delivery is charged by road distance: ${formatCurrency(Number(data.deliveryRatePerKm))}/km, minimum ${formatCurrency(
              Number(data.deliveryMinCharge),
            )}, within ${formatKm(Number(data.deliveryMaxKm))} km. ${free}`
          : data.deliveryPricing === 'zones'
            ? `Saved. Delivery is ${formatCurrency(Number(data.withinCityCharge))} within the city (${formatKm(Number(data.zoneRadiusKm))} km) and ${formatCurrency(
                Number(data.outsideCityCharge),
              )} outside it. ${free}`
            : `Saved. Delivery is a fixed ${formatCurrency(Number(data.deliveryCharge))}. ${free}`) + urgentText,
      );
    } catch (failure) {
      setError(thrownErrorMessage(failure, SAVE_SETTINGS));
    } finally {
      setSaving(false);
    }
  };

  const handleMinimumSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setMinimumError('');
    setMinimumSuccess('');
    const amount = toNumber(minimumOrder);
    if (!isMinimumOrder(amount)) {
      setMinimumError(MINIMUM_ORDER_MESSAGE);
      return;
    }
    setSavingMinimum(true);
    try {
      // Only the minimum is sent; the delivery settings are kept as saved.
      const response = await authFetch('admin', '/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ minimumOrderAmount: amount }),
      });
      if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, SAVE_SETTINGS));
      const data: SettingsResponse = await response.json();
      const next = Number(data.minimumOrderAmount ?? 0);
      setSavedMinimum(next);
      setMinimumOrder(String(next));
      refreshStoreSettings();
      setMinimumSuccess(next > 0 ? `Saved. Online orders now need at least ${formatCurrency(next)} in items.` : 'Saved. There is no minimum order now.');
    } catch (failure) {
      setMinimumError(thrownErrorMessage(failure, SAVE_SETTINGS));
    } finally {
      setSavingMinimum(false);
    }
  };

  return (
    <AdminShell narrow requires={['delivery.update', 'settings.update']}>
      <AdminTitle title="Settings" lead="Store settings that apply to every order." />

      {loadError ? (
        <Notice tone="error">
          {loadError}{' '}
          <button type="button" onClick={() => setAttempt((count) => count + 1)} className={inkLink}>
            Try again
          </button>
        </Notice>
      ) : saved === null ? (
        <AdminMessage>Loading settings...</AdminMessage>
      ) : (
        <>
          {allows(admin, 'settings.update') && (
            <section className="flex flex-col gap-5 rounded-card border border-line bg-surface p-5 sm:p-6">
              <div className="flex flex-col gap-1">
                <h2 className="font-display text-[18px] font-semibold">Orders</h2>
                <p className="text-[15px] text-ink-soft">
                  {savedMinimum > 0 ? (
                    <>
                      Current minimum order: <strong className="text-ink">{formatCurrency(savedMinimum)}</strong>
                    </>
                  ) : (
                    'No minimum order: any amount can be ordered online.'
                  )}
                </p>
              </div>
              <form onSubmit={handleMinimumSubmit} noValidate className="flex flex-col gap-5">
                <Field
                  label="Minimum order amount (₨)"
                  htmlFor="minimum-order-amount"
                  hint="Online orders need at least this much in items, after discounts and before delivery. Enter 0 for no minimum. Phone orders you enter here aren't affected."
                >
                  <Input
                    id="minimum-order-amount"
                    inputMode="numeric"
                    value={minimumOrder}
                    onChange={(event) => setMinimumOrder(event.target.value)}
                    className="max-w-[240px]"
                  />
                </Field>
                {minimumError && <Notice tone="error">{minimumError}</Notice>}
                {minimumSuccess && <Notice tone="success">{minimumSuccess}</Notice>}
                <div>
                  <button type="submit" disabled={savingMinimum} className={inkButton({ tone: 'solid', size: 'lg' })}>
                    {savingMinimum ? 'Saving...' : 'Save minimum order'}
                  </button>
                </div>
              </form>
            </section>
          )}

          {allows(admin, 'delivery.update') && (
            <section className="flex flex-col gap-5 rounded-card border border-line bg-surface p-5 sm:p-6">
              <h2 className="font-display text-[18px] font-semibold">Delivery</h2>
              <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
                <fieldset className="flex min-w-0 flex-col gap-3">
                  <legend className="mb-2 text-[16px] font-bold">Delivery charges</legend>
                  <RadioGroup value={pricing} onValueChange={(next) => setPricing(next === 'distance' ? 'distance' : next === 'zones' ? 'zones' : 'flat')}>
                    <div className="flex min-w-0 items-start gap-3">
                      <RadioGroupItem value="flat" id="pricing-flat" className="mt-0.5" />
                      {/* block, not the Label's flex: the text wraps as one paragraph on a phone. */}
                      <Label htmlFor="pricing-flat" className="block min-w-0 cursor-pointer leading-[1.5]">
                        Fixed delivery charges: the same amount on every order
                      </Label>
                    </div>
                    <div className="flex min-w-0 items-start gap-3">
                      <RadioGroupItem value="distance" id="pricing-distance" className="mt-0.5" />
                      <Label htmlFor="pricing-distance" className="block min-w-0 cursor-pointer leading-[1.5]">
                        Distance-based delivery charges: by road distance from the shop to the customer&apos;s location on a map
                      </Label>
                    </div>
                    <div className="flex min-w-0 items-start gap-3">
                      <RadioGroupItem value="zones" id="pricing-zones" className="mt-0.5" />
                      <Label htmlFor="pricing-zones" className="block min-w-0 cursor-pointer leading-[1.5]">
                        Within the city and outside the city: one charge inside the city you mark on the map, another anywhere else in Pakistan
                      </Label>
                    </div>
                  </RadioGroup>
                </fieldset>

                {pricing === 'flat' ? (
                  <Field
                    label="Fixed delivery charge (₨)"
                    htmlFor="fixed-delivery-charge"
                    hint="Charged on every order (unless it qualifies for free delivery)."
                  >
                    <Input
                      id="fixed-delivery-charge"
                      inputMode="numeric"
                      value={fixedCharge}
                      onChange={(event) => setFixedCharge(event.target.value)}
                      className="max-w-[240px]"
                    />
                  </Field>
                ) : pricing === 'zones' ? (
                  <fieldset className="flex min-w-0 flex-col gap-4">
                    <legend className="mb-2 text-[16px] font-bold">The city on the map</legend>
                    <p className="text-[15px] leading-[1.55] text-ink-soft">
                      Drag the pin to the city&apos;s centre and set its radius: a customer&apos;s location inside the circle pays the within-city charge,
                      anywhere else in Pakistan the outside-city charge. Urgent delivery is only offered inside the circle.
                    </p>
                    <LocationPicker
                      value={zoneCenter}
                      onChange={setZoneCenter}
                      start={zoneCenter}
                      mapLabel="Map: the city for delivery charges"
                      pinLabel="City centre"
                      manualEntry={false}
                      area={Number.isFinite(toNumber(zoneRadius)) && toNumber(zoneRadius) > 0 ? { center: zoneCenter, radiusKm: toNumber(zoneRadius) } : null}
                    />
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <Field label="City radius (km)" htmlFor="zone-radius">
                        <Input id="zone-radius" inputMode="decimal" value={zoneRadius} onChange={(event) => setZoneRadius(event.target.value)} />
                      </Field>
                      <Field label="Within the city (₨)" htmlFor="within-city-charge">
                        <Input id="within-city-charge" inputMode="numeric" value={withinCharge} onChange={(event) => setWithinCharge(event.target.value)} />
                      </Field>
                      <Field label="Outside the city (₨)" htmlFor="outside-city-charge">
                        <Input id="outside-city-charge" inputMode="numeric" value={outsideCharge} onChange={(event) => setOutsideCharge(event.target.value)} />
                      </Field>
                    </div>
                  </fieldset>
                ) : (
                  <>
                    <fieldset className="flex min-w-0 flex-col gap-3">
                      <legend className="mb-2 text-[16px] font-bold">Shop (dispatch) location</legend>
                      <p className="text-[15px] leading-[1.55] text-ink-soft">
                        Road distances are measured from here. Drag the pin, tap the map, use your current location (at the shop), or paste the coordinates or a
                        Google Maps link.
                      </p>
                      <LocationPicker
                        value={shop}
                        onChange={moveShop}
                        start={shop}
                        mapLabel="Map: the shop's location"
                        pinLabel="Shop location"
                        manualEntry={false}
                      />
                      <Field label="Coordinates (latitude, longitude) or a Google Maps link" htmlFor="shop-location" hint="For example 30.651159, 73.1114">
                        <Input
                          id="shop-location"
                          value={shopText}
                          onChange={(event) => {
                            setShopText(event.target.value);
                            const parsed = parseLocationText(event.target.value);
                            if (parsed.ok) setShop(parsed.point);
                          }}
                          className="max-w-[420px]"
                        />
                      </Field>
                      <div>
                        <button type="button" className={inkLink} onClick={() => moveShop(STORE_PIN)}>
                          Use the shop&apos;s map pin
                        </button>
                      </div>
                    </fieldset>

                    <fieldset className="flex min-w-0 flex-col gap-4">
                      <legend className="mb-2 text-[16px] font-bold">Distance-based pricing</legend>
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                        <Field label="Rate per km (₨)" htmlFor="delivery-rate">
                          <Input id="delivery-rate" inputMode="numeric" value={rate} onChange={(event) => setRate(event.target.value)} />
                        </Field>
                        <Field label="Minimum charge (₨)" htmlFor="delivery-minimum">
                          <Input id="delivery-minimum" inputMode="numeric" value={minimum} onChange={(event) => setMinimum(event.target.value)} />
                        </Field>
                        <Field label="Maximum distance (km)" htmlFor="delivery-max-km">
                          <Input id="delivery-max-km" inputMode="decimal" value={maxKm} onChange={(event) => setMaxKm(event.target.value)} />
                        </Field>
                      </div>
                      <p className="text-[14px] text-ink-muted">
                        Charge = rate × road km (to the paisa), never below the minimum; only the order&apos;s total is rounded to whole rupees. No delivery
                        beyond the maximum distance.
                        {example !== null && ` For example, ${EXAMPLE_KM} km by road → ${formatCurrency(example)}.`}
                      </p>
                    </fieldset>
                  </>
                )}

                <fieldset className="flex min-w-0 flex-col gap-3">
                  <legend className="mb-2 text-[16px] font-bold">Urgent delivery</legend>
                  <label className="flex min-h-11 cursor-pointer items-start gap-3 text-[15px] leading-[1.5]">
                    <input
                      type="checkbox"
                      checked={urgentEnabled}
                      onChange={(event) => setUrgentEnabled(event.target.checked)}
                      className="mt-1 size-5 shrink-0 accent-brand"
                    />
                    <span>
                      <span className="font-bold">Offer urgent delivery</span>: within the city, at a delivery time the customer picks, for its own charge
                      (never free). Normal delivery takes up to 7 days.
                    </span>
                  </label>
                  {urgentEnabled && (
                    <Field label="Urgent delivery charge (₨)" htmlFor="urgent-charge">
                      <Input
                        id="urgent-charge"
                        inputMode="numeric"
                        value={urgentCharge}
                        onChange={(event) => setUrgentCharge(event.target.value)}
                        className="max-w-[240px]"
                      />
                    </Field>
                  )}
                </fieldset>

                <Field
                  label="Free delivery from (₨)"
                  htmlFor="free-delivery-threshold"
                  hint="Orders of this amount or more are delivered free, with either method. Enter 0 to turn free delivery off."
                >
                  <Input
                    id="free-delivery-threshold"
                    inputMode="numeric"
                    value={threshold}
                    onChange={(event) => setThreshold(event.target.value)}
                    className="max-w-[240px]"
                  />
                </Field>
                {error && <Notice tone="error">{error}</Notice>}
                {success && <Notice tone="success">{success}</Notice>}
                <div>
                  <button type="submit" disabled={saving} className={inkButton({ tone: 'solid', size: 'lg' })}>
                    {saving ? 'Saving...' : 'Save settings'}
                  </button>
                </div>
              </form>
            </section>
          )}
        </>
      )}
    </AdminShell>
  );
}

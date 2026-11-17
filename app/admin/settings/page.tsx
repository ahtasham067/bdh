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
import { distanceRuleText } from '@/lib/delivery-rule';
import { STORE_PIN } from '@/lib/store-contact';

const LOAD_SETTINGS = { action: 'load the settings' };
const SAVE_SETTINGS = { action: 'save the settings' };

type Pricing = 'flat' | 'distance';
/** GET / PUT /api/settings. */
interface SettingsResponse {
  deliveryCharge: number;
  freeDeliveryThreshold: number;
  deliveryPricing?: string;
  storeLocation?: LatLng | null;
  deliveryBaseCharge?: number | null;
  deliveryRatePerKm?: number | null;
  deliveryMinCharge?: number | null;
  deliveryMaxKm?: number | null;
  minimumOrderAmount?: number;
  urgentEnabled?: boolean;
  /** Whether road distances can be asked for (else the straight line is used). */
  roadDistance?: boolean;
  urgentCharge?: number | null;
}

/** Suggested when distance pricing is first set up (the owner decides the amounts). */
const SUGGESTED = { base: '', rate: '25', minimum: '70', maxKm: '9' };
/** The distance the "for example" line prices. */
const EXAMPLE_KM = 3.2;

const toNumber = (text: string) => (text.trim() === '' ? Number.NaN : Number(text.replace(/,/g, '').trim()));
const isRupees = (value: number) => Number.isInteger(value) && value >= 0 && value <= 100_000;
/** An optional amount: empty (none) or whole rupees. */
const isOptionalRupees = (text: string) => text.trim() === '' || isRupees(toNumber(text));
const optionalNumber = (text: string) => (text.trim() === '' ? null : toNumber(text));
/** The minimum order amount: whole rupees, 0 (no minimum) to the backend's cap. */
const isMinimumOrder = (value: number) => Number.isInteger(value) && value >= 0 && value <= 10_000_000;
const MINIMUM_ORDER_MESSAGE = 'Enter the minimum order amount as a whole number of rupees, 0 or more (0 means no minimum).';

interface WhatsAppHealth {
  configured: boolean;
  missing: string[];
  number: { displayPhoneNumber: string | null; verifiedName: string | null; status: string | null; qualityRating: string | null } | null;
  template: { found: boolean; status: string | null; language: string; bodyVariables: number | null; quickReplies: number | null } | null;
  problems: string[];
}

/** WhatsApp order confirmations: whether they are set up, the number and the template as Meta sees them. */
function WhatsAppSetup() {
  const [health, setHealth] = useState<WhatsAppHealth | null>(null);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const check = async () => {
    setChecking(true);
    setError('');
    try {
      const response = await authFetch('admin', '/api/admin/whatsapp/health', { cache: 'no-store' });
      if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, { action: 'check WhatsApp' }));
      setHealth((await response.json()) as WhatsAppHealth);
    } catch (failure) {
      setError(thrownErrorMessage(failure, { action: 'check WhatsApp' }));
    } finally {
      setChecking(false);
    }
  };
  useEffect(() => {
    check();
  }, []);

  return (
    <section aria-labelledby="whatsapp-heading" className="flex flex-col gap-4 rounded-card border border-line bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="whatsapp-heading" className="font-display text-[18px] font-semibold">
          WhatsApp confirmations
        </h2>
        <button type="button" onClick={check} disabled={checking} className={inkButton({ tone: 'outline', size: 'card' })}>
          {checking ? 'Checking...' : 'Check again'}
        </button>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {health && (
        <>
          {health.problems.length === 0 ? (
            <Notice tone="success">Ready: customers get a WhatsApp message to confirm each order.</Notice>
          ) : (
            <Notice tone={health.configured ? 'warning' : 'info'} title={health.configured ? 'Needs attention' : 'Not set up yet'}>
              <ul className="list-disc pl-5">
                {health.problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            </Notice>
          )}
          <dl className="grid grid-cols-1 gap-3 text-[15px] sm:grid-cols-2">
            {health.number && (
              <div>
                <dt className="font-bold">Number</dt>
                <dd className="text-ink-soft">
                  {health.number.displayPhoneNumber ?? 'Unknown'}
                  {health.number.verifiedName ? ` · ${health.number.verifiedName}` : ''} · {health.number.status ?? 'status unknown'}
                  {health.number.qualityRating ? ` · quality ${health.number.qualityRating}` : ''}
                </dd>
              </div>
            )}
            {health.template && (
              <div>
                <dt className="font-bold">Template</dt>
                <dd className="text-ink-soft">
                  {health.template.found
                    ? `${health.template.status} in ${health.template.language} · ${health.template.bodyVariables} variables · ${health.template.quickReplies} buttons`
                    : `Not found in ${health.template.language}`}
                </dd>
              </div>
            )}
          </dl>
          <p className="text-[14px] text-ink-muted">Set-up steps: docs/WHATSAPP.md.</p>
        </>
      )}
    </section>
  );
}

export default function AdminSettingsPage() {
  const admin = useAdminIdentity();
  const [threshold, setThreshold] = useState('');
  const [saved, setSaved] = useState<number | null>(null);
  const [pricing, setPricing] = useState<Pricing>('flat');
  const [fixedCharge, setFixedCharge] = useState('');
  const [shop, setShop] = useState<LatLng>(STORE_PIN);
  const [shopText, setShopText] = useState(formatCoordinates(STORE_PIN));
  const [base, setBase] = useState(SUGGESTED.base);
  const [rate, setRate] = useState(SUGGESTED.rate);
  const [minimum, setMinimum] = useState(SUGGESTED.minimum);
  const [maxKm, setMaxKm] = useState(SUGGESTED.maxKm);
  // Without the server's road-distance key, distance pricing uses the straight line (said under the form).
  const [roadDistance, setRoadDistance] = useState(true);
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
    setPricing(data.deliveryPricing === 'distance' ? 'distance' : 'flat');
    setRoadDistance(data.roadDistance !== false);
    setUrgentEnabled(data.urgentEnabled === true);
    if (data.urgentCharge != null) setUrgentCharge(String(data.urgentCharge));
    setFixedCharge(String(Number(data.deliveryCharge)));
    if (data.storeLocation && Number.isFinite(data.storeLocation.lat) && Number.isFinite(data.storeLocation.lng)) {
      setShop(data.storeLocation);
      setShopText(formatCoordinates(data.storeLocation));
    }
    if (data.deliveryPricing === 'distance' || data.deliveryRatePerKm != null) setBase(data.deliveryBaseCharge != null ? String(data.deliveryBaseCharge) : '');
    if (data.deliveryRatePerKm != null) setRate(String(data.deliveryRatePerKm));
    if (data.deliveryRatePerKm != null) setMinimum(data.deliveryMinCharge ? String(data.deliveryMinCharge) : '');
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

  const example =
    isRupees(toNumber(rate)) && isOptionalRupees(base) && isOptionalRupees(minimum)
      ? distanceCharge(EXAMPLE_KM, { baseCharge: optionalNumber(base), ratePerKm: toNumber(rate), minCharge: optionalNumber(minimum) })
      : null;
  const radius = toNumber(maxKm);
  const radiusShown = Number.isFinite(radius) && radius > 0 ? radius : null;

  /** What is wrong with the form, in the order of its fields; empty when it can be saved. */
  const problems = (): string[] => {
    const found: string[] = [];
    if (pricing === 'flat') {
      if (!isRupees(toNumber(fixedCharge))) found.push('Enter the fixed delivery charge as a whole number of rupees, 0 or more.');
    } else {
      if (!parseLocationText(shopText).ok) {
        found.push('Enter the shop\'s location as "latitude, longitude" (for example 30.651159, 73.1114), or place the pin on the map.');
      }
      const km = toNumber(maxKm);
      if (!Number.isFinite(km) || km < 0.5 || km > 100) found.push('Enter the delivery radius in km, from 0.5 to 100.');
      if (!isOptionalRupees(base)) found.push('Enter the base charge as a whole number of rupees, 0 or more.');
      if (!isRupees(toNumber(rate))) found.push('Enter the rate per km as a whole number of rupees, 0 or more.');
      if (!isOptionalRupees(minimum)) found.push('Enter the minimum delivery charge as a whole number of rupees, or leave it empty for none.');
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
          : {
              deliveryPricing: pricing,
              storeLocation: shop,
              deliveryMaxKm: toNumber(maxKm),
              deliveryBaseCharge: optionalNumber(base),
              deliveryRatePerKm: toNumber(rate),
              deliveryMinCharge: optionalNumber(minimum),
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
          ? `Saved. Delivery by distance: ${distanceRuleText(data) ?? ''}. ${free}`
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
                  <RadioGroup value={pricing} onValueChange={(next) => setPricing(next === 'distance' ? 'distance' : 'flat')}>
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
                        Distance-based delivery charges: inside a delivery area around the shop, a base charge plus a rate per km to the customer&apos;s
                        location on a map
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
                ) : (
                  <>
                    <fieldset className="flex min-w-0 flex-col gap-3">
                      <legend className="mb-2 text-[16px] font-bold">Shop (dispatch) location</legend>
                      <p className="text-[15px] leading-[1.55] text-ink-soft">
                        Distances are measured from here, and the delivery area is the circle around it (drag its edge, or type the radius below). Drag the pin,
                        tap the map, use your current location (at the shop), or paste the coordinates or a Google Maps link.
                      </p>
                      <LocationPicker
                        value={shop}
                        onChange={moveShop}
                        start={shop}
                        mapLabel="Map: the shop's location"
                        pinLabel="Shop location"
                        manualEntry={false}
                        area={radiusShown ? { center: shop, radiusKm: radiusShown } : null}
                        onAreaRadiusChange={(km) => setMaxKm(String(km))}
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
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        <Field label="Delivery radius (km)" htmlFor="delivery-max-km">
                          <Input id="delivery-max-km" inputMode="decimal" value={maxKm} onChange={(event) => setMaxKm(event.target.value)} />
                        </Field>
                        <Field label="Base charge (₨)" htmlFor="delivery-base">
                          <Input id="delivery-base" inputMode="numeric" value={base} onChange={(event) => setBase(event.target.value)} placeholder="None" />
                        </Field>
                        <Field label="Rate per km (₨)" htmlFor="delivery-rate">
                          <Input id="delivery-rate" inputMode="numeric" value={rate} onChange={(event) => setRate(event.target.value)} />
                        </Field>
                        <Field label="Minimum charge (₨)" htmlFor="delivery-minimum" hint="Optional">
                          <Input
                            id="delivery-minimum"
                            inputMode="numeric"
                            value={minimum}
                            onChange={(event) => setMinimum(event.target.value)}
                            placeholder="None"
                          />
                        </Field>
                      </div>
                      <p className="text-[14px] text-ink-muted">
                        Inside the circle: charge = base + rate × road km (to the paisa), never below the minimum; only the order&apos;s total is rounded to
                        whole rupees. Outside it, customers can still order: the delivery charge shows as &ldquo;to be confirmed&rdquo;, cash on delivery only,
                        and you set it on the order&apos;s page.
                        {example !== null && ` For example, ${EXAMPLE_KM} km by road → ${formatCurrency(example)}.`}
                      </p>
                      {!roadDistance && (
                        <Notice tone="info">
                          Road distances aren&apos;t set up on the server yet, so the straight-line distance from the shop is used. See docs/GOOGLE_MAPS.md.
                        </Notice>
                      )}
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
          {allows(admin, 'settings.update') && <WhatsAppSetup />}
        </>
      )}
    </AdminShell>
  );
}

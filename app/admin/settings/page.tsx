'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { Input } from '@/components/ui/input';
import { AdminMessage, AdminShell, AdminTitle, allows, useAdminIdentity } from '@/components/ink/admin';
import { inkButton, inkLink } from '@/components/ink/button';
import { Field } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { refreshStoreSettings } from '@/hooks/use-store-settings';
import { authFetch } from '@/lib/client/auth-session';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import { formatCurrency } from '@/lib/currency';

// Store → Settings: the minimum order and the WhatsApp set-up check. Delivery charges (the courier's rates,
// the origin city, the default weight and free delivery) have their own page, Store → Delivery charges.

const LOAD_SETTINGS = { action: 'load the settings' };
const SAVE_SETTINGS = { action: 'save the settings' };

/** GET / PUT /api/settings. */
interface SettingsResponse {
  freeDeliveryThreshold: number;
  minimumOrderAmount?: number;
}

const toNumber = (text: string) => (text.trim() === '' ? Number.NaN : Number(text.replace(/,/g, '').trim()));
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
                    ? `${health.template.status} in ${health.template.language} · ${health.template.bodyVariables} variables · ${health.template.quickReplies} button${health.template.quickReplies === 1 ? '' : 's'}`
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
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  // The minimum order amount: its own form, saved on its own.
  const [minimumOrder, setMinimumOrder] = useState('');
  const [savedMinimum, setSavedMinimum] = useState(0);
  const [minimumError, setMinimumError] = useState('');
  const [minimumSuccess, setMinimumSuccess] = useState('');
  const [savingMinimum, setSavingMinimum] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/settings', { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, LOAD_SETTINGS));
        const data: SettingsResponse = await response.json();
        if (!active) return;
        setSavedMinimum(Number(data.minimumOrderAmount ?? 0));
        setMinimumOrder(String(Number(data.minimumOrderAmount ?? 0)));
        setLoaded(true);
        setLoadError('');
      })
      .catch((failure) => {
        if (active) setLoadError(thrownErrorMessage(failure, LOAD_SETTINGS));
      });
    return () => {
      active = false;
    };
  }, [attempt]);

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
    <AdminShell narrow requires="settings.update">
      <AdminTitle title="Settings" lead="Store settings that apply to every order." />

      {loadError ? (
        <Notice tone="error">
          {loadError}{' '}
          <button type="button" onClick={() => setAttempt((count) => count + 1)} className={inkLink}>
            Try again
          </button>
        </Notice>
      ) : !loaded ? (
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
            <Notice tone="info">
              Delivery charges, the origin city, the default product weight and free delivery are on{' '}
              <Link href="/admin/delivery-charges" className={inkLink}>
                Delivery charges (Leopards)
              </Link>
              .
            </Notice>
          )}
          {allows(admin, 'settings.update') && <WhatsAppSetup />}
        </>
      )}
    </AdminShell>
  );
}

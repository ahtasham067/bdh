'use client';

import { useState } from 'react';
import { inkButton } from '@/components/ink/button';
import { Notice } from '@/components/ink/notice';
import { authFetch } from '@/lib/client/auth-session';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';

// Store → Delivery charges: "Leopards cities" (docs/COURIER.md, "Cities"). The shop's city list is
// Leopards' own: checkout offers only the cities saved here. "Update Leopards cities" asks Leopards for
// its list once and saves it whole (the daily cron does the same); a failure keeps the saved list and
// shows why. With none saved, checkout offers pickup only.

export interface CityListStatus {
  /** Cities customers can choose (delivery cities, one per name). */
  cities: number;
  /** Every saved city, origins included. */
  saved: number;
  syncedAt: string | null;
  attemptedAt: string | null;
  error: string | null;
}

const SYNC = { action: "update Leopards' cities" };

/** A time on the shop's clock (Asia/Karachi), as the admin reads it. */
function shopTime(iso: string): string {
  return new Intl.DateTimeFormat('en-PK', { timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
}

export function CourierCitiesSync({ status, onSynced }: { status: CityListStatus; onSynced: (status: CityListStatus) => void }) {
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const sync = async () => {
    setSyncing(true);
    setError('');
    setSuccess('');
    try {
      const response = await authFetch('admin', '/api/admin/courier/cities/sync', { method: 'POST' });
      const answer = (await response
        .clone()
        .json()
        .catch(() => null)) as { cities?: CityListStatus; message?: string } | null;
      if (answer?.cities) onSynced(answer.cities);
      if (response.status === 502 || response.status === 422) {
        setError(typeof answer?.message === 'string' ? answer.message : "Leopards' city list couldn't be updated. The saved list was kept.");
        return;
      }
      if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, SYNC));
      setSuccess(`Updated: ${answer?.cities?.cities ?? 0} cities customers can choose.`);
    } catch (failure) {
      setError(thrownErrorMessage(failure, SYNC));
    } finally {
      setSyncing(false);
    }
  };

  const failedLast = status.error && status.attemptedAt && (!status.syncedAt || status.attemptedAt > status.syncedAt);

  return (
    <section aria-labelledby="courier-cities-heading" className="flex flex-col gap-4 rounded-card border border-line bg-surface p-5 sm:p-6">
      <div className="flex flex-col gap-1">
        <h2 id="courier-cities-heading" className="font-display text-[18px] font-semibold">
          Leopards cities
        </h2>
        <p className="text-[15px] text-ink-soft">
          Customers choose their city from Leopards&apos; own list: the shop delivers only where Leopards does. It is updated every night, or now with the
          button.
        </p>
      </div>
      {status.cities === 0 && (
        <Notice tone="warning">
          <span data-testid="no-cities-warning">
            Leopards&apos; city list is empty, so checkout offers pickup only. Press Update Leopards cities to fetch it.
          </span>
        </Notice>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[15px]" data-testid="courier-cities-status">
        <dt className="text-ink-soft">Cities customers can choose</dt>
        <dd className="font-bold">
          {status.cities}
          {status.saved > status.cities && <span className="font-normal text-ink-soft"> ({status.saved} in Leopards&apos; list)</span>}
        </dd>
        <dt className="text-ink-soft">Last updated</dt>
        <dd>{status.syncedAt ? shopTime(status.syncedAt) : 'Never'}</dd>
        {failedLast && (
          <>
            <dt className="text-ink-soft">Last try failed</dt>
            <dd className="text-sale">
              {shopTime(status.attemptedAt!)}: {status.error}
            </dd>
          </>
        )}
      </dl>
      {error && <Notice tone="error">{error}</Notice>}
      {success && <Notice tone="success">{success}</Notice>}
      <div>
        <button type="button" onClick={() => void sync()} disabled={syncing} className={inkButton({ tone: 'outline', size: 'card' })}>
          {syncing ? 'Updating...' : 'Update Leopards cities'}
        </button>
      </div>
    </section>
  );
}

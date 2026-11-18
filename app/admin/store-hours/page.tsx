'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { AdminMessage, AdminShell, AdminTitle } from '@/components/ink/admin';
import { inkButton, inkLink } from '@/components/ink/button';
import { Field } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { refreshStoreSettings } from '@/hooks/use-store-settings';
import { authFetch } from '@/lib/client/auth-session';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import { hoursNote, hoursRows, MAX_RANGES_PER_DAY, parseStoreHours, WEEKDAYS, type StoreHours, type TimeRange } from '@/lib/store-hours';

// Store → Store hours: when the shop is open, one timetable for all the outlets (PUT /api/store-hours).
// The visit cards, the product page, the contact page, the FAQ and search engines show it.

const LOAD = { action: 'load the store hours' };
const SAVE = { action: 'save the store hours' };

/** Monday first, as people read a week. */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

export default function AdminStoreHoursPage() {
  const [hours, setHours] = useState<StoreHours | null>(null);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [problems, setProblems] = useState<string[]>([]);
  const [success, setSuccess] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const response = await authFetch('admin', '/api/store-hours', { cache: 'no-store' });
        if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, LOAD));
        const data: { storeHours: StoreHours } = await response.json();
        if (active) setHours(data.storeHours);
      } catch (failure) {
        if (active) setLoadError(thrownErrorMessage(failure, LOAD));
      }
    })();
    return () => {
      active = false;
    };
  }, [attempt]);

  const setRanges = (day: number, ranges: TimeRange[]) => {
    setSuccess('');
    setHours((current) => current?.map((entry) => (entry.day === day ? { ...entry, ranges } : entry)) ?? current);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSuccess('');
    if (!hours) return;
    const found = parseStoreHours(hours).errors;
    setProblems(found);
    if (found.length > 0) return;
    setSaving(true);
    try {
      const response = await authFetch('admin', '/api/store-hours', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ storeHours: hours }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        const listed = Array.isArray(data?.errors) ? data.errors.filter((entry: unknown): entry is string => typeof entry === 'string') : [];
        if (listed.length > 0) {
          setProblems(listed);
          return;
        }
        throw new UserFacingError(await responseErrorMessage(response, SAVE));
      }
      const data: { storeHours: StoreHours } = await response.json();
      setHours(data.storeHours);
      refreshStoreSettings();
      setSuccess('Saved. The website shows these hours now.');
    } catch (failure) {
      setProblems([thrownErrorMessage(failure, SAVE)]);
    } finally {
      setSaving(false);
    }
  };

  const preview = hours && parseStoreHours(hours).errors.length === 0 ? hours : null;
  const note = preview ? hoursNote(preview) : '';

  return (
    <AdminShell narrow requires="settings.update">
      <AdminTitle title="Store hours" lead="When the shop is open, in Sahiwal time: one timetable for all three outlets. Customers see it on the website." />

      {loadError ? (
        <Notice tone="error">
          {loadError}{' '}
          <button type="button" onClick={() => setAttempt((count) => count + 1)} className={inkLink}>
            Try again
          </button>
        </Notice>
      ) : hours === null ? (
        <AdminMessage>Loading store hours...</AdminMessage>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
          <section aria-labelledby="days-title" className="flex flex-col gap-5 rounded-card border border-line bg-surface p-5 sm:p-6">
            <div className="flex flex-col gap-1">
              <h2 id="days-title" className="font-display text-[18px] font-semibold">
                Opening times
              </h2>
              <p className="text-[15px] text-ink-soft">
                Untick a day the shop is closed. Add a break for a day the shop closes for a while (as for Friday prayers).
              </p>
            </div>
            <ul className="flex flex-col gap-3">
              {WEEK_ORDER.map((day) => {
                const ranges = hours.find((entry) => entry.day === day)?.ranges ?? [];
                const name = WEEKDAYS[day];
                const open = ranges.length > 0;
                return (
                  <li key={day} className="flex flex-col gap-3 rounded-[8px] border border-line p-4">
                    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[16px] font-bold">
                      <input
                        type="checkbox"
                        checked={open}
                        onChange={(event) => setRanges(day, event.target.checked ? [{ open: '08:00', close: '21:00' }] : [])}
                        className="size-5 shrink-0 accent-brand"
                      />
                      {name}
                      {!open && <span className="font-normal text-ink-muted">· Closed</span>}
                    </label>
                    {ranges.map((range, index) => (
                      <div key={index} className="flex flex-col gap-3 sm:flex-row sm:items-end">
                        <div className="grid grow grid-cols-2 gap-3">
                          <Field
                            label={ranges.length > 1 ? `Opens (${index === 0 ? 'before' : 'after'} the break)` : 'Opens'}
                            htmlFor={`hours-${day}-${index}-open`}
                          >
                            <Input
                              id={`hours-${day}-${index}-open`}
                              type="time"
                              value={range.open}
                              onChange={(event) =>
                                setRanges(
                                  day,
                                  ranges.map((entry, at) => (at === index ? { ...entry, open: event.target.value } : entry)),
                                )
                              }
                            />
                          </Field>
                          <Field
                            label={ranges.length > 1 ? `Closes (${index === 0 ? 'for the break' : 'for the day'})` : 'Closes'}
                            htmlFor={`hours-${day}-${index}-close`}
                          >
                            <Input
                              id={`hours-${day}-${index}-close`}
                              type="time"
                              value={range.close}
                              onChange={(event) =>
                                setRanges(
                                  day,
                                  ranges.map((entry, at) => (at === index ? { ...entry, close: event.target.value } : entry)),
                                )
                              }
                            />
                          </Field>
                        </div>
                        {index > 0 && (
                          <button
                            type="button"
                            onClick={() => setRanges(day, [{ open: ranges[0].open, close: range.close }])}
                            aria-label={`Remove the break on ${name}`}
                            className={inkButton({ tone: 'control', size: 'card', className: 'w-11 px-0 text-sale' })}
                          >
                            <Trash2 size={18} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    ))}
                    {open && ranges.length < MAX_RANGES_PER_DAY && (
                      <div>
                        <button
                          type="button"
                          onClick={() =>
                            setRanges(day, [
                              { open: ranges[0].open, close: '13:00' },
                              { open: '14:00', close: ranges[0].close },
                            ])
                          }
                          className={inkButton({ tone: 'outline', size: 'card' })}
                        >
                          <Plus size={18} aria-hidden="true" />
                          Add a break on {name}
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          {problems.length > 0 && (
            <Notice tone="error" title="The store hours were not saved">
              <ul className="list-disc pl-5">
                {problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            </Notice>
          )}
          {success && <Notice tone="success">{success}</Notice>}
          <div>
            <button type="submit" disabled={saving} className={inkButton({ tone: 'solid', size: 'lg' })}>
              {saving ? 'Saving...' : 'Save store hours'}
            </button>
          </div>

          {preview && (
            <section aria-labelledby="preview-title" className="flex flex-col gap-3 rounded-card border border-line bg-paper p-5 sm:p-6">
              <h2 id="preview-title" className="font-display text-[17px] font-semibold">
                What customers see
              </h2>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[15px]">
                {hoursRows(preview).map((row) => (
                  <div key={row.label} className="contents">
                    <dt className="text-ink-soft">{row.label}</dt>
                    <dd className="font-bold">{row.value}</dd>
                  </div>
                ))}
              </dl>
              {note && <p className="text-[14px] text-ink-muted">{note}</p>}
            </section>
          )}
        </form>
      )}
    </AdminShell>
  );
}

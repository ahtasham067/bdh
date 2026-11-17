'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { AdminMessage, AdminShell, AdminTitle, useAdminAllowed } from '@/components/ink/admin';
import { inkButton, inkLink } from '@/components/ink/button';
import { Field } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { authFetch } from '@/lib/client/auth-session';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import {
  closedMessage,
  isDate,
  MAX_CLOSURE_TEXT,
  shortDate,
  WEEKDAYS,
  type ClosureDate,
  type DeliverySchedule,
  type OrderingStatus,
} from '@/lib/delivery-slots';

// Store → Days off: days the shop takes no orders and delivers nothing, every week (e.g. every Friday)
// or on single dates, each with an optional message for customers. On such a day the website says so and
// the server refuses online orders; delivery times never fall on one. Orders already placed are kept.

const LOAD = { action: 'load the days off' };
const SAVE = { action: 'save the days off' };

type ScheduleResponse = DeliverySchedule & { ordering: OrderingStatus };
/** The week as people here read it: Monday first. */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

export default function AdminDaysOffPage() {
  // Only for those who may change delivery: nobody else's browser asks for the schedule.
  const allowed = useAdminAllowed('delivery.update');
  const [schedule, setSchedule] = useState<ScheduleResponse | null>(null);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [weeklyMessage, setWeeklyMessage] = useState('');
  const [weeklyError, setWeeklyError] = useState('');
  const [weeklySuccess, setWeeklySuccess] = useState('');
  const [newDate, setNewDate] = useState('');
  const [newReason, setNewReason] = useState('');
  const [datesError, setDatesError] = useState('');
  const [datesSuccess, setDatesSuccess] = useState('');
  const [saving, setSaving] = useState<'weekly' | 'dates' | null>(null);

  const apply = (data: ScheduleResponse) => {
    setSchedule(data);
    setWeekdays(data.closedWeekdays);
    setWeeklyMessage(data.weeklyClosureMessage ?? '');
  };

  useEffect(() => {
    if (!allowed) return;
    let active = true;
    (async () => {
      try {
        const response = await authFetch('admin', '/api/admin/schedule', { cache: 'no-store' });
        if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, LOAD));
        const data: ScheduleResponse = await response.json();
        if (active) apply(data);
      } catch (failure) {
        if (active) setLoadError(thrownErrorMessage(failure, LOAD));
      }
    })();
    return () => {
      active = false;
    };
  }, [attempt, allowed]);

  /** Saves part of the schedule; returns its problems (none when saved). */
  const save = async (body: Record<string, unknown>): Promise<string[]> => {
    const response = await authFetch('admin', '/api/admin/schedule', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      const listed = Array.isArray(data?.errors) ? data.errors.filter((entry: unknown): entry is string => typeof entry === 'string') : [];
      if (listed.length > 0) return listed;
      throw new UserFacingError(await responseErrorMessage(response, SAVE));
    }
    apply(await response.json());
    return [];
  };

  const handleWeekly = async (event: FormEvent) => {
    event.preventDefault();
    setWeeklyError('');
    setWeeklySuccess('');
    if (weekdays.length === 7) {
      setWeeklyError('Leave at least one day of the week open.');
      return;
    }
    setSaving('weekly');
    try {
      const problems = await save({ closedWeekdays: weekdays, weeklyClosureMessage: weeklyMessage });
      if (problems.length > 0) setWeeklyError(problems.join(' '));
      else
        setWeeklySuccess(
          weekdays.length === 0
            ? 'Saved. The shop is open every day of the week.'
            : `Saved. The shop takes no orders on ${WEEK_ORDER.filter((day) => weekdays.includes(day))
                .map((day) => `${WEEKDAYS[day]}s`)
                .join(', ')}.`,
        );
    } catch (failure) {
      setWeeklyError(thrownErrorMessage(failure, SAVE));
    } finally {
      setSaving(null);
    }
  };

  const saveDates = async (dates: ClosureDate[], done: string) => {
    setDatesError('');
    setDatesSuccess('');
    setSaving('dates');
    try {
      const problems = await save({ closureDates: dates });
      if (problems.length > 0) setDatesError(problems.join(' '));
      else {
        setDatesSuccess(done);
        setNewDate('');
        setNewReason('');
      }
    } catch (failure) {
      setDatesError(thrownErrorMessage(failure, SAVE));
    } finally {
      setSaving(null);
    }
  };

  const handleAdd = (event: FormEvent) => {
    event.preventDefault();
    if (!schedule) return;
    if (!isDate(newDate)) {
      setDatesError('Choose the date the shop is closed.');
      return;
    }
    if (newDate < schedule.ordering.today) {
      setDatesError('That date has passed. Choose today or a later date.');
      return;
    }
    if (schedule.closureDates.some((closure) => closure.date === newDate)) {
      setDatesError(`${shortDate(newDate)} is already a day off.`);
      return;
    }
    void saveDates([...schedule.closureDates, { date: newDate, reason: newReason.trim() || null }], `Saved. The shop is closed on ${shortDate(newDate)}.`);
  };

  const status = schedule?.ordering;
  return (
    <AdminShell narrow requires="delivery.update">
      <AdminTitle
        title="Days off"
        lead="Days the shop takes no online orders and delivers nothing, in Sahiwal time. Customers can still browse; orders already placed are kept. You can still enter phone orders."
      />

      {loadError ? (
        <Notice tone="error">
          {loadError}{' '}
          <button type="button" onClick={() => setAttempt((count) => count + 1)} className={inkLink}>
            Try again
          </button>
        </Notice>
      ) : !schedule || !status ? (
        <AdminMessage>Loading days off...</AdminMessage>
      ) : (
        <>
          {status.open ? (
            <Notice tone="success" title={`Today (${status.todayLabel}) the shop takes orders.`} />
          ) : (
            <Notice tone="warning" title={`Today (${status.todayLabel}) the shop is closed.`}>
              Customers see: &ldquo;{closedMessage(status)}&rdquo;
            </Notice>
          )}

          <section aria-labelledby="weekly-title" className="flex flex-col gap-5 rounded-card border border-line bg-surface p-5 sm:p-6">
            <div className="flex flex-col gap-1">
              <h2 id="weekly-title" className="font-display text-[18px] font-semibold">
                Every week
              </h2>
              <p className="text-[15px] text-ink-soft">Days the shop is closed every week.</p>
            </div>
            <form onSubmit={handleWeekly} noValidate className="flex flex-col gap-5">
              <fieldset className="flex flex-col gap-2">
                <legend className="sr-only">Closed every week on</legend>
                <div className="grid grid-cols-2 gap-x-4 sm:grid-cols-4">
                  {WEEK_ORDER.map((day) => (
                    <label key={day} className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px] font-bold">
                      <input
                        type="checkbox"
                        checked={weekdays.includes(day)}
                        onChange={(event) => {
                          setWeeklySuccess('');
                          setWeekdays((current) => (event.target.checked ? [...current, day] : current.filter((entry) => entry !== day)));
                        }}
                        className="size-5 shrink-0 accent-brand"
                      />
                      {WEEKDAYS[day]}
                    </label>
                  ))}
                </div>
              </fieldset>
              <Field
                label="Message for customers (optional)"
                htmlFor="weekly-message"
                hint={`Shown on those days, e.g. "We are closed on Fridays." Up to ${MAX_CLOSURE_TEXT} characters.`}
              >
                <Input id="weekly-message" value={weeklyMessage} maxLength={MAX_CLOSURE_TEXT} onChange={(event) => setWeeklyMessage(event.target.value)} />
              </Field>
              {weeklyError && <Notice tone="error">{weeklyError}</Notice>}
              {weeklySuccess && <Notice tone="success">{weeklySuccess}</Notice>}
              <div>
                <button type="submit" disabled={saving !== null} className={inkButton({ tone: 'solid', size: 'lg' })}>
                  {saving === 'weekly' ? 'Saving...' : 'Save weekly days off'}
                </button>
              </div>
            </form>
          </section>

          <section aria-labelledby="dates-title" className="flex flex-col gap-5 rounded-card border border-line bg-surface p-5 sm:p-6">
            <div className="flex flex-col gap-1">
              <h2 id="dates-title" className="font-display text-[18px] font-semibold">
                Single days
              </h2>
              <p className="text-[15px] text-ink-soft">A holiday, a family event or stock-taking: the shop is closed that day only.</p>
            </div>
            <form onSubmit={handleAdd} noValidate className="flex flex-col gap-4 sm:flex-row sm:items-end">
              <Field label="Date" htmlFor="closure-date" className="sm:w-[200px]">
                <Input id="closure-date" type="date" min={status.today} value={newDate} onChange={(event) => setNewDate(event.target.value)} />
              </Field>
              <Field label="Reason for customers (optional)" htmlFor="closure-reason" className="min-w-0 grow">
                <Input id="closure-reason" value={newReason} maxLength={MAX_CLOSURE_TEXT} onChange={(event) => setNewReason(event.target.value)} />
              </Field>
              <button type="submit" disabled={saving !== null} className={inkButton({ tone: 'solid', size: 'md' })}>
                {saving === 'dates' ? 'Saving...' : 'Add day off'}
              </button>
            </form>
            {datesError && <Notice tone="error">{datesError}</Notice>}
            {datesSuccess && <Notice tone="success">{datesSuccess}</Notice>}
            {schedule.closureDates.length === 0 ? (
              <p className="text-[15px] text-ink-muted">No single days off are planned.</p>
            ) : (
              <ul aria-label="Planned days off" className="flex flex-col gap-2">
                {schedule.closureDates.map((closure) => (
                  <li key={closure.date} className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-line p-3 sm:px-4">
                    <div className="flex min-w-0 flex-col">
                      <span className="font-bold">
                        {shortDate(closure.date)}
                        {closure.date === status.today ? ' (today)' : ''}
                      </span>
                      <span className="text-[14px] text-ink-soft">{closure.reason ?? 'No reason given: customers see the standard message.'}</span>
                    </div>
                    <button
                      type="button"
                      disabled={saving !== null}
                      onClick={() =>
                        void saveDates(
                          schedule.closureDates.filter((entry) => entry.date !== closure.date),
                          `Saved. ${shortDate(closure.date)} is no longer a day off.`,
                        )
                      }
                      className={inkButton({ tone: 'control', size: 'card', className: 'text-sale' })}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </AdminShell>
  );
}

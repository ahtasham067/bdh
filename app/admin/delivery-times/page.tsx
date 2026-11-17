'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { AdminMessage, AdminShell, AdminTitle, useAdminAllowed } from '@/components/ink/admin';
import { inkButton, inkLink } from '@/components/ink/button';
import { Field } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { authFetch } from '@/lib/client/auth-session';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import {
  MAX_LEAD_MINUTES,
  MAX_SLOTS,
  parseLeadMinutes,
  parseSlots,
  slotLabel,
  slotSub,
  type DeliverySchedule,
  type OrderingStatus,
} from '@/lib/delivery-slots';

// Store → Delivery times: the slots customers choose at checkout (start, end, on or off) and how long
// before a slot starts they must order. Saved together (PUT /api/admin/schedule); placed orders keep the
// time they were given, so a slot can always be changed or removed.

const LOAD = { action: 'load the delivery times' };
const SAVE = { action: 'save the delivery times' };

type ScheduleResponse = DeliverySchedule & { ordering: OrderingStatus };
interface SlotRow {
  key: number;
  start: string;
  end: string;
  enabled: boolean;
}

let nextKey = 1;
const toRows = (schedule: DeliverySchedule): SlotRow[] => schedule.slots.map((slot) => ({ key: nextKey++, ...slot }));

export default function AdminDeliveryTimesPage() {
  // Only for those who may change delivery: nobody else's browser asks for the schedule.
  const allowed = useAdminAllowed('delivery.update');
  const [rows, setRows] = useState<SlotRow[] | null>(null);
  const [lead, setLead] = useState('');
  const [offered, setOffered] = useState<OrderingStatus | null>(null);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [problems, setProblems] = useState<string[]>([]);
  const [success, setSuccess] = useState('');
  const [saving, setSaving] = useState(false);

  const apply = (data: ScheduleResponse) => {
    setRows(toRows(data));
    setLead(String(data.leadMinutes));
    setOffered(data.ordering);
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

  const update = (key: number, patch: Partial<SlotRow>) => {
    setSuccess('');
    setRows((current) => current?.map((row) => (row.key === key ? { ...row, ...patch } : row)) ?? current);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSuccess('');
    if (!rows) return;
    const slots = rows.map(({ start, end, enabled }) => ({ start, end, enabled }));
    const found = [...parseSlots(slots).errors];
    const leadMinutes = parseLeadMinutes(lead);
    if (leadMinutes.error) found.push(leadMinutes.error);
    setProblems(found);
    if (found.length > 0) return;
    setSaving(true);
    try {
      const response = await authFetch('admin', '/api/admin/schedule', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deliverySlots: slots, deliveryLeadMinutes: leadMinutes.minutes }),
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
      const data: ScheduleResponse = await response.json();
      apply(data);
      setSuccess('Saved. Checkout offers these delivery times now.');
    } catch (failure) {
      setProblems([thrownErrorMessage(failure, SAVE)]);
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminShell narrow requires="delivery.update">
      <AdminTitle
        title="Delivery times"
        lead="The delivery time slots customers choose from at checkout, in Sahiwal time. Orders already placed keep the time they were given."
      />

      {loadError ? (
        <Notice tone="error">
          {loadError}{' '}
          <button type="button" onClick={() => setAttempt((count) => count + 1)} className={inkLink}>
            Try again
          </button>
        </Notice>
      ) : rows === null ? (
        <AdminMessage>Loading delivery times...</AdminMessage>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
          <section aria-labelledby="slots-title" className="flex flex-col gap-5 rounded-card border border-line bg-surface p-5 sm:p-6">
            <div className="flex flex-col gap-1">
              <h2 id="slots-title" className="font-display text-[18px] font-semibold">
                Time slots
              </h2>
              <p className="text-[15px] text-ink-soft">
                Each slot needs a start and an end time, and slots can&apos;t overlap. Switch one off to stop offering it for now.
              </p>
            </div>
            <ul className="flex flex-col gap-3">
              {rows.map((row, index) => (
                <li key={row.key} className="flex flex-col gap-3 rounded-[8px] border border-line p-4 sm:flex-row sm:items-end">
                  <div className="grid grow grid-cols-2 gap-3">
                    <Field label={`Slot ${index + 1} start`} htmlFor={`slot-${row.key}-start`}>
                      <Input id={`slot-${row.key}-start`} type="time" value={row.start} onChange={(event) => update(row.key, { start: event.target.value })} />
                    </Field>
                    <Field label={`Slot ${index + 1} end`} htmlFor={`slot-${row.key}-end`}>
                      <Input id={`slot-${row.key}-end`} type="time" value={row.end} onChange={(event) => update(row.key, { end: event.target.value })} />
                    </Field>
                  </div>
                  <div className="flex items-center gap-3">
                    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[15px] font-bold">
                      <input
                        type="checkbox"
                        checked={row.enabled}
                        onChange={(event) => update(row.key, { enabled: event.target.checked })}
                        className="size-5 shrink-0 accent-brand"
                      />
                      Offered
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setSuccess('');
                        setRows((current) => current?.filter((entry) => entry.key !== row.key) ?? current);
                      }}
                      aria-label={`Remove slot ${index + 1}`}
                      className={inkButton({ tone: 'control', size: 'card', className: 'w-11 px-0 text-sale' })}
                    >
                      <Trash2 size={18} aria-hidden="true" />
                    </button>
                  </div>
                  {/^\d{2}:\d{2}$/.test(row.start) && /^\d{2}:\d{2}$/.test(row.end) && row.end > row.start && (
                    <p className="text-[14px] text-ink-muted sm:hidden">
                      {slotLabel(row.start, row.end)} · {slotSub(row.start)}
                    </p>
                  )}
                </li>
              ))}
            </ul>
            {rows.length < MAX_SLOTS && (
              <div>
                <button
                  type="button"
                  onClick={() => {
                    setSuccess('');
                    setRows((current) => [...(current ?? []), { key: nextKey++, start: '', end: '', enabled: true }]);
                  }}
                  className={inkButton({ tone: 'outline', size: 'card' })}
                >
                  <Plus size={18} aria-hidden="true" />
                  Add time slot
                </button>
              </div>
            )}
          </section>

          <section aria-labelledby="cutoff-title" className="flex flex-col gap-5 rounded-card border border-line bg-surface p-5 sm:p-6">
            <h2 id="cutoff-title" className="font-display text-[18px] font-semibold">
              Order cutoff
            </h2>
            <Field
              label="Customers must order at least this many minutes before a slot starts"
              htmlFor="lead-minutes"
              hint={`0 to ${MAX_LEAD_MINUTES} minutes (a whole day). For example 60: the 11:00 AM slot can be chosen until 10:00 AM.`}
            >
              <Input id="lead-minutes" inputMode="numeric" value={lead} onChange={(event) => setLead(event.target.value)} className="max-w-[160px]" />
            </Field>
          </section>

          {problems.length > 0 && (
            <Notice tone="error" title="The delivery times were not saved">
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
              {saving ? 'Saving...' : 'Save delivery times'}
            </button>
          </div>

          {offered && (
            <section aria-labelledby="offered-title" className="flex flex-col gap-3 rounded-card border border-line bg-paper p-5 sm:p-6">
              <h2 id="offered-title" className="font-display text-[17px] font-semibold">
                What customers can choose now
              </h2>
              {offered.options.length === 0 ? (
                <p className="text-[15px] text-ink-soft">No delivery time is open right now.</p>
              ) : (
                <ul className="flex list-disc flex-col gap-1 pl-5 text-[15px] text-ink-soft">
                  {offered.options.map((option) => (
                    <li key={option.id}>
                      {option.dateLabel}, {option.label}
                    </li>
                  ))}
                </ul>
              )}
              {!offered.open && (
                <p className="text-[15px] text-ink-soft">The shop is closed today (see Days off): customers can&apos;t order until it opens.</p>
              )}
            </section>
          )}
        </form>
      )}
    </AdminShell>
  );
}

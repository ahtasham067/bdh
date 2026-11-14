import 'server-only';
import {
  closedMessage,
  closureOn,
  DEFAULT_SCHEDULE,
  orderingStatus,
  parseClosedWeekdays,
  parseClosureDates,
  parseClosureText,
  parseLeadMinutes,
  parseSlots,
  slotProblem,
  storeMoment,
  type DeliverySchedule,
  type StoreMoment,
} from '@/lib/delivery-slots';
import { check, db } from './data';

// The delivery schedule the admin sets (store_settings: the slots, the order cutoff, the weekly days off
// and the closed dates), and the checks an online order goes through: the shop open today, the chosen
// delivery time still on offer. The rules themselves are in lib/delivery-slots.ts.

/**
 * Now, on the shop's clock. STORE_CLOCK_TIME ("HH:MM", the test stack only, never in production) fixes
 * the time of day, so which slots are open there doesn't depend on when the tests run.
 */
export function storeNow(): StoreMoment {
  return storeMoment(new Date(), process.env.STORE_CLOCK_TIME);
}

interface ScheduleRow {
  delivery_slots: unknown;
  delivery_lead_minutes: number | null;
  closed_weekdays: unknown;
  closure_dates: unknown;
  weekly_closure_message: string | null;
}

/** The stored schedule; a value that can't be read falls back to the default (the shop's old slots, no days off). */
export async function loadSchedule(): Promise<DeliverySchedule> {
  const rows = check(
    await db().from('store_settings').select('delivery_slots, delivery_lead_minutes, closed_weekdays, closure_dates, weekly_closure_message').eq('id', 1).limit(1),
  ) as ScheduleRow[];
  const row = rows[0];
  if (!row) return DEFAULT_SCHEDULE;
  const slots = parseSlots(row.delivery_slots);
  const weekdays = parseClosedWeekdays(row.closed_weekdays);
  // Every stored date counts, past ones too (they no longer matter).
  const dates = parseClosureDates(row.closure_dates, '0000-01-01');
  return {
    slots: slots.errors.length === 0 ? slots.slots : DEFAULT_SCHEDULE.slots,
    leadMinutes: row.delivery_lead_minutes ?? DEFAULT_SCHEDULE.leadMinutes,
    closedWeekdays: weekdays.error ? [] : weekdays.weekdays,
    closureDates: dates.dates,
    weeklyClosureMessage: row.weekly_closure_message || null,
  };
}

async function saveSchedule(schedule: DeliverySchedule): Promise<void> {
  check(
    await db()
      .from('store_settings')
      .upsert({
        id: 1,
        delivery_slots: schedule.slots,
        delivery_lead_minutes: schedule.leadMinutes,
        closed_weekdays: schedule.closedWeekdays,
        closure_dates: schedule.closureDates,
        weekly_closure_message: schedule.weeklyClosureMessage,
        updated_at: new Date().toISOString(),
      }),
  );
}

/**
 * PUT /schedule: any of deliverySlots, deliveryLeadMinutes, closedWeekdays, weeklyClosureMessage and
 * closureDates, checked in full and merged into the stored schedule; every problem is listed.
 */
export function parseScheduleUpdate(params: Record<string, unknown>, current: DeliverySchedule, today: string): { next: DeliverySchedule; errors: string[] } {
  const next: DeliverySchedule = { ...current, closureDates: current.closureDates.filter((closure) => closure.date >= today) };
  const errors: string[] = [];
  if ('deliverySlots' in params) {
    const { slots, errors: problems } = parseSlots(params.deliverySlots);
    errors.push(...problems);
    next.slots = slots;
  }
  if ('deliveryLeadMinutes' in params) {
    const { minutes, error } = parseLeadMinutes(params.deliveryLeadMinutes);
    if (error) errors.push(error);
    else next.leadMinutes = minutes;
  }
  if ('closedWeekdays' in params) {
    const { weekdays, error } = parseClosedWeekdays(params.closedWeekdays);
    if (error) errors.push(error);
    else next.closedWeekdays = weekdays;
  }
  if ('weeklyClosureMessage' in params) {
    const { text, error } = parseClosureText(params.weeklyClosureMessage, 'The message for the weekly days off');
    if (error) errors.push(error);
    else next.weeklyClosureMessage = text;
  }
  if ('closureDates' in params) {
    const { dates, errors: problems } = parseClosureDates(params.closureDates, today);
    errors.push(...problems);
    next.closureDates = dates;
  }
  if (!['deliverySlots', 'deliveryLeadMinutes', 'closedWeekdays', 'weeklyClosureMessage', 'closureDates'].some((key) => key in params)) {
    errors.push('Nothing to save.');
  }
  return { next, errors };
}

export async function updateSchedule(params: Record<string, unknown>): Promise<{ schedule: DeliverySchedule; errors: string[] }> {
  const current = await loadSchedule();
  const { next, errors } = parseScheduleUpdate(params, current, storeNow().date);
  if (errors.length > 0) return { schedule: current, errors };
  await saveSchedule(next);
  return { schedule: await loadSchedule(), errors };
}

export type OrderRefusal = { code: 'store_closed' | 'slot_unavailable'; message: string };

/** An online order on a day the shop is closed: its message (with the day orders open again), or null. */
export function closedToday(schedule: DeliverySchedule, moment: StoreMoment): OrderRefusal | null {
  if (!closureOn(moment.date, schedule).closed) return null;
  return { code: 'store_closed', message: closedMessage(orderingStatus(schedule, moment)) };
}

/** An online order's delivery time that can't be taken now (see slotProblem), or null. */
export function unavailableSlot(slot: string, schedule: DeliverySchedule, moment: StoreMoment): OrderRefusal | null {
  const problem = slotProblem(slot, schedule, moment);
  return problem ? { code: 'slot_unavailable', message: problem } : null;
}

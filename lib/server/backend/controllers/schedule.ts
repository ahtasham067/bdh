import 'server-only';
import { orderingStatus } from '@/lib/delivery-slots';
import { authorize, requireAdmin } from '../auth';
import { renderJson } from '../http';
import type { ActionContext } from '../router';
import { loadSchedule, storeNow, updateSchedule } from '../schedule';
import { loadStoreHours, saveStoreHours } from '../store-hours';
import { parseStoreHours } from '@/lib/store-hours';

// Added after the port: the delivery times and days off the admin sets, and what they mean for
// customers right now.

// GET /ordering: whether the shop takes orders today, and the delivery times on offer (anyone may ask).
export async function showOrdering(): Promise<Response> {
  return renderJson(orderingStatus(await loadSchedule(), storeNow()));
}

// GET /schedule: the slots, the order cutoff, the weekly days off and the closed dates, for the admin.
export async function showSchedule(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  authorize(await ctx.auth.currentAdmin(), 'delivery.update');
  const schedule = await loadSchedule();
  const moment = storeNow();
  return renderJson({
    ...schedule,
    closureDates: schedule.closureDates.filter((closure) => closure.date >= moment.date),
    ordering: orderingStatus(schedule, moment),
  });
}

// PUT /schedule: any part of it; every problem is listed and nothing is saved until all are fixed.
export async function saveSchedule(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  authorize(await ctx.auth.currentAdmin(), 'delivery.update');
  const { schedule, errors } = await updateSchedule(ctx.params as Record<string, unknown>);
  if (errors.length > 0) return renderJson({ message: errors.join(' '), errors }, 422);
  const moment = storeNow();
  return renderJson({
    ...schedule,
    closureDates: schedule.closureDates.filter((closure) => closure.date >= moment.date),
    ordering: orderingStatus(schedule, moment),
  });
}

// GET /store-hours: the shop's opening hours (anyone may ask; GET /settings carries them too).
export async function showStoreHours(): Promise<Response> {
  return renderJson({ storeHours: await loadStoreHours() });
}

// PUT /store-hours { storeHours }: the admin sets the opening hours; every problem is listed and
// nothing is saved until all are fixed.
export async function saveStoreHoursAction(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  authorize(await ctx.auth.currentAdmin(), 'settings.update');
  const { hours, errors } = parseStoreHours(ctx.params.storeHours);
  if (errors.length > 0) return renderJson({ message: errors.join(' '), errors }, 422);
  await saveStoreHours(hours);
  return renderJson({ storeHours: await loadStoreHours() });
}

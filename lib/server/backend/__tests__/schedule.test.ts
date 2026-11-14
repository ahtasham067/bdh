import { DEFAULT_SCHEDULE, weekdayOf, type DeliverySchedule } from '@/lib/delivery-slots';
import { closedToday, parseScheduleUpdate, unavailableSlot } from '../schedule';

const TODAY = '2026-10-19';
const current: DeliverySchedule = { ...DEFAULT_SCHEDULE, closureDates: [{ date: '2026-10-01', reason: 'past' }, { date: '2026-10-30', reason: null }] };

test('a partial update keeps the rest, and drops dates already past', () => {
  const { next, errors } = parseScheduleUpdate({ deliveryLeadMinutes: 30 }, current, TODAY);
  expect(errors).toEqual([]);
  expect(next).toEqual({ ...DEFAULT_SCHEDULE, leadMinutes: 30, closureDates: [{ date: '2026-10-30', reason: null }] });
});

test('every part is checked, and every problem listed', () => {
  const { errors } = parseScheduleUpdate(
    { deliverySlots: [{ start: '12:00', end: '11:00' }], deliveryLeadMinutes: 'soon', closedWeekdays: [0, 1, 2, 3, 4, 5, 6], weeklyClosureMessage: 'x'.repeat(201), closureDates: [{ date: 'tomorrow' }] },
    current,
    TODAY,
  );
  expect(errors).toEqual([
    'Time 1: the end time must be after the start time.',
    'The order cutoff must be a whole number of minutes from 0 to 1440.',
    'Leave at least one day of the week open.',
    'The message for the weekly days off can be at most 200 characters.',
    '“tomorrow” is not a date.',
  ]);
  expect(parseScheduleUpdate({}, current, TODAY).errors).toEqual(['Nothing to save.']);
});

test('an online order on a day off, or for a time no longer offered, is refused with a code', () => {
  const moment = { date: TODAY, weekday: weekdayOf(TODAY), minutes: 600 };
  expect(closedToday(DEFAULT_SCHEDULE, moment)).toBeNull();
  expect(closedToday({ ...DEFAULT_SCHEDULE, closedWeekdays: [1] }, moment)).toEqual({
    code: 'store_closed',
    message: 'We are not accepting orders today because the store is closed. Please visit us on our next available business day. Orders open again tomorrow.',
  });
  expect(unavailableSlot(`${TODAY} 15:00-16:00`, DEFAULT_SCHEDULE, moment)).toBeNull();
  expect(unavailableSlot(`${TODAY} 11:00-12:00`, DEFAULT_SCHEDULE, moment)).toEqual({
    code: 'slot_unavailable',
    message: 'That delivery time is no longer available. Please choose another one.',
  });
});

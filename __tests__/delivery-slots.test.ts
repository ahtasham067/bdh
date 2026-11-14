import {
  addDays,
  closedMessage,
  DEFAULT_CLOSED_MESSAGE,
  DEFAULT_SCHEDULE,
  deliveryOptions,
  legacySlotId,
  orderingStatus,
  parseClosedWeekdays,
  parseClosureDates,
  parseLeadMinutes,
  parseSlots,
  slotLabel,
  slotProblem,
  SLOT_MESSAGES,
  storeMoment,
  weekdayOf,
  type DeliverySchedule,
  type StoreMoment,
} from '../lib/delivery-slots';

// 2026-10-19 is a Monday.
const MONDAY = '2026-10-19';
const at = (time: string, date = MONDAY): StoreMoment => ({ date, weekday: weekdayOf(date), minutes: Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) });
const schedule = (patch: Partial<DeliverySchedule> = {}): DeliverySchedule => ({ ...DEFAULT_SCHEDULE, ...patch });
const ids = (moment: StoreMoment, given = schedule()) => deliveryOptions(given, moment).map((slot) => slot.id);

describe("the shop's clock", () => {
  test('is Sahiwal time, whatever the device or server clock', () => {
    // 23:30 UTC is 04:30 the next day in Pakistan (UTC+5).
    expect(storeMoment(new Date('2026-10-18T23:30:00Z'))).toEqual({ date: MONDAY, weekday: 1, minutes: 4 * 60 + 30 });
    expect(storeMoment(new Date('2026-10-19T18:59:00Z'))).toEqual({ date: MONDAY, weekday: 1, minutes: 23 * 60 + 59 });
  });

  test("the test stack's fixed time of day keeps the real date", () => {
    expect(storeMoment(new Date('2026-10-19T15:00:00Z'), '08:00')).toEqual({ date: MONDAY, weekday: 1, minutes: 480 });
  });
});

describe('the delivery times offered (the default two slots, ordered at least 1 hour before)', () => {
  test('in the morning, both of today\'s slots', () => {
    expect(ids(at('06:00'))).toEqual([`${MONDAY} 11:00-12:00`, `${MONDAY} 15:00-16:00`]);
    expect(ids(at('09:59'))).toEqual([`${MONDAY} 11:00-12:00`, `${MONDAY} 15:00-16:00`]);
    expect(deliveryOptions(schedule(), at('06:00'))[0]).toMatchObject({ label: '11:00 AM - 12:00 PM', sub: 'Morning Delivery', dateLabel: 'Today' });
  });

  test("from 10:00, today's last slot and tomorrow's", () => {
    expect(ids(at('10:00'))).toEqual([`${MONDAY} 15:00-16:00`, '2026-10-20 11:00-12:00', '2026-10-20 15:00-16:00']);
    expect(deliveryOptions(schedule(), at('13:59')).map((slot) => slot.dateLabel)).toEqual(['Today', 'Tomorrow', 'Tomorrow']);
  });

  test("from 14:00, tomorrow's only", () => {
    expect(ids(at('14:00'))).toEqual(['2026-10-20 11:00-12:00', '2026-10-20 15:00-16:00']);
    expect(ids(at('23:59'))).toEqual(['2026-10-20 11:00-12:00', '2026-10-20 15:00-16:00']);
  });

  test("the admin's slots and cutoff", () => {
    const evening = schedule({ slots: [{ start: '18:30', end: '20:00', enabled: true }, { start: '09:00', end: '10:00', enabled: false }], leadMinutes: 180 });
    expect(deliveryOptions(evening, at('15:29'))).toEqual([
      { id: `${MONDAY} 18:30-20:00`, date: MONDAY, label: '6:30 - 8:00 PM', sub: 'Evening Delivery', dateLabel: 'Today', disabled: false },
    ]);
    expect(ids(at('15:30'), evening)).toEqual(['2026-10-20 18:30-20:00']);
    // A cutoff of a whole day: tomorrow's slot closes at today's same time.
    const dayAhead = schedule({ leadMinutes: 1440 });
    expect(ids(at('10:59'), dayAhead)).toEqual(['2026-10-20 11:00-12:00', '2026-10-20 15:00-16:00']);
    expect(ids(at('11:00'), dayAhead)).toEqual(['2026-10-20 15:00-16:00', '2026-10-21 11:00-12:00', '2026-10-21 15:00-16:00']);
  });

  test('days off are skipped: a closed tomorrow moves to the next open day', () => {
    const shut = schedule({ closureDates: [{ date: '2026-10-20', reason: null }], closedWeekdays: [3] });
    expect(ids(at('14:00'), shut)).toEqual(['2026-10-22 11:00-12:00', '2026-10-22 15:00-16:00']);
    expect(deliveryOptions(shut, at('14:00'))[0].dateLabel).toBe('Thu 22 Oct');
  });

  test('none when no slot is on', () => {
    expect(ids(at('06:00'), schedule({ slots: [{ start: '11:00', end: '12:00', enabled: false }] }))).toEqual([]);
  });
});

describe('ordering today', () => {
  test('open on an ordinary day', () => {
    expect(orderingStatus(schedule(), at('09:00'))).toMatchObject({ open: true, message: null, today: MONDAY, todayLabel: 'Mon 19 Oct', nextOpenDate: null });
  });

  test("closed on a date off, with its reason, else the weekly message, else the standard one, and the day it opens again", () => {
    const dated = orderingStatus(schedule({ closureDates: [{ date: MONDAY, reason: 'Closed for Eid.' }], closedWeekdays: [2] }), at('09:00'));
    expect(dated).toMatchObject({ open: false, message: 'Closed for Eid.', nextOpenDate: '2026-10-21', nextOpenLabel: 'Wed 21 Oct' });
    expect(closedMessage(dated)).toBe('Closed for Eid. Orders open again on Wed 21 Oct.');

    const weekly = orderingStatus(schedule({ closedWeekdays: [1], weeklyClosureMessage: 'We are closed on Mondays.' }), at('09:00'));
    expect(closedMessage(weekly)).toBe('We are closed on Mondays. Orders open again tomorrow.');

    const plain = orderingStatus(schedule({ closureDates: [{ date: MONDAY, reason: null }] }), at('09:00'));
    expect(plain.message).toBe(DEFAULT_CLOSED_MESSAGE);
    // Delivery is still offered on the next open day (for the manual order page).
    expect(plain.options.map((slot) => slot.date)).toEqual(['2026-10-20', '2026-10-20']);
  });
});

describe('checking the time an order asks for (on the server)', () => {
  test('an offered time, or any later open one within two weeks, is taken', () => {
    expect(slotProblem(`${MONDAY} 11:00-12:00`, schedule(), at('09:59'))).toBeNull();
    expect(slotProblem('2026-10-25 15:00-16:00', schedule(), at('09:59'))).toBeNull();
  });

  test('a time past its cutoff, not offered, disabled, too far ahead or in the past is refused', () => {
    for (const value of [`${MONDAY} 11:00-12:00`, `${MONDAY} 10:00-11:00`, '2026-11-02 11:00-12:00', '2026-10-18 15:00-16:00', 'Today 6pm', '', '2026-02-30 11:00-12:00']) {
      expect([value, slotProblem(value, schedule(), at('10:00'))]).toEqual([value, SLOT_MESSAGES.unavailable]);
    }
    expect(slotProblem('2026-10-20 11:00-12:00', schedule({ slots: [{ start: '11:00', end: '12:00', enabled: false }, DEFAULT_SCHEDULE.slots[1]] }), at('10:00'))).toBe(
      SLOT_MESSAGES.unavailable,
    );
  });

  test('a day off is refused, saying so', () => {
    expect(slotProblem('2026-10-20 11:00-12:00', schedule({ closedWeekdays: [2] }), at('09:00'))).toBe(SLOT_MESSAGES.closedDay('Tue 20 Oct'));
  });

  test('values from a page loaded before the slots could be set are the slot of that start time', () => {
    expect(legacySlotId('11:00')).toBe('11:00-AM');
    expect(legacySlotId('15:00')).toBe('3:00-PM');
    expect(slotProblem('today-11:00-AM', schedule(), at('08:00'))).toBeNull();
    expect(slotProblem('tomorrow-3:00-PM', schedule(), at('20:00'))).toBeNull();
    expect(slotProblem('today-11:00-AM', schedule(), at('10:30'))).toBe(SLOT_MESSAGES.unavailable);
    expect(slotProblem('today-11:00-AM', schedule({ slots: [{ start: '12:00', end: '13:00', enabled: true }] }), at('08:00'))).toBe(SLOT_MESSAGES.unavailable);
  });
});

describe('what the admin saves', () => {
  test('slots: valid times, each ending after it starts, none overlapping, one on at least', () => {
    expect(parseSlots([{ start: '15:00', end: '16:00' }, { start: '11:00', end: '12:00', enabled: false }])).toEqual({
      slots: [
        { start: '11:00', end: '12:00', enabled: false },
        { start: '15:00', end: '16:00', enabled: true },
      ],
      errors: [],
    });
    expect(parseSlots([{ start: '11:00', end: '' }, { start: '14:00', end: '13:00' }]).errors).toEqual([
      'Time 1: enter a start and an end time.',
      'Time 2: the end time must be after the start time.',
    ]);
    expect(parseSlots([{ start: '11:00', end: '12:30' }, { start: '12:00', end: '13:00' }]).errors).toEqual([
      '11:00 AM - 12:30 PM and 12:00 - 1:00 PM overlap. Delivery times can\'t overlap.',
    ]);
    expect(parseSlots([{ start: '11:00', end: '12:00', enabled: false }]).errors).toEqual(["Keep at least one delivery time switched on, or customers can't order."]);
    expect(parseSlots([]).errors).toEqual(['Add at least one delivery time.']);
    expect(parseSlots('x').errors).toHaveLength(1);
    expect(parseSlots(Array.from({ length: 13 }, (_, i) => ({ start: `${String(i + 8).padStart(2, '0')}:00`, end: `${String(i + 8).padStart(2, '0')}:30` }))).errors).toContain(
      'There can be at most 12 delivery times.',
    );
  });

  test('the cutoff, the weekly days and the dates', () => {
    expect(parseLeadMinutes('90')).toEqual({ minutes: 90, error: null });
    expect(parseLeadMinutes(-1).error).not.toBeNull();
    expect(parseLeadMinutes(1441).error).not.toBeNull();
    expect(parseLeadMinutes('1.5').error).not.toBeNull();
    expect(parseClosedWeekdays([5, 5, 0])).toEqual({ weekdays: [0, 5], error: null });
    expect(parseClosedWeekdays([0, 1, 2, 3, 4, 5, 6]).error).toBe('Leave at least one day of the week open.');
    expect(parseClosedWeekdays([7]).error).not.toBeNull();
    expect(parseClosureDates([{ date: '2026-10-25', reason: '  Eid  ' }, { date: '2026-10-01' }, { date: MONDAY }], MONDAY)).toEqual({
      dates: [
        { date: MONDAY, reason: null },
        { date: '2026-10-25', reason: 'Eid' },
      ],
      errors: [],
    });
    expect(parseClosureDates([{ date: '2026-10-25' }, { date: '2026-10-25' }, { date: '25/10' }, { date: '2026-10-26', reason: 'x'.repeat(201) }], MONDAY).errors).toEqual([
      'Sun 25 Oct is listed twice.',
      '“25/10” is not a date.',
      'The reason for Mon 26 Oct can be at most 200 characters.',
    ]);
  });

  test('labels and dates', () => {
    expect(slotLabel('11:00', '12:00')).toBe('11:00 AM - 12:00 PM');
    expect(slotLabel('15:00', '16:00')).toBe('3:00 - 4:00 PM');
    expect(slotLabel('00:30', '01:15')).toBe('12:30 - 1:15 AM');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

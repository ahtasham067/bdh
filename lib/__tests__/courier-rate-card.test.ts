import { COURIER_SERVICES, parseRateCard, slabSummary } from '@/lib/courier-rate-card';

// The rate card as the admin page sends it (numbers, or numbers typed as text) and the server keeps it.
const card = () => ({
  express: {
    zoned: true,
    slabs: [
      { upToGrams: 250, local: 100, other: 150 },
      { upToGrams: 500, local: 100, other: 160 },
      { upToGrams: 1000, local: 120, other: 180 },
    ],
    extraStepGrams: 1000,
    extraLocal: 60,
    extraOther: 100,
    fuelPercent: 15,
    gstPercent: 16,
  },
  economy: {
    zoned: false,
    slabs: [{ upToGrams: 5000, local: 400, other: 999 }],
    extraStepGrams: 1000,
    extraLocal: 80,
    extraOther: 1,
    fuelPercent: 15,
    gstPercent: 16,
  },
  overland: {
    zoned: false,
    slabs: [{ upToGrams: 10000, local: '500', other: '500' }],
    extraStepGrams: '1000',
    extraLocal: '50',
    extraOther: '50',
    fuelPercent: '15',
    gstPercent: '16',
  },
});

const messages = (input: unknown) => parseRateCard(input).problems.map((problem) => problem.message);

test('the services in speed order, with their names and times for the admin', () => {
  expect(COURIER_SERVICES.map((service) => [service.code, service.name, service.rank])).toEqual([
    ['express', 'Express / Overnight', 1],
    ['economy', 'Economy / Detain', 2],
    ['overland', 'Overland / Logistic', 3],
  ]);
});

test('a valid card: numbers kept, numbers typed as text read, one price for a service priced the same everywhere', () => {
  const { card: parsed, problems } = parseRateCard(card());
  expect(problems).toEqual([]);
  expect(parsed?.express.slabs[1]).toEqual({ upToGrams: 500, local: 100, other: 160 });
  // Not zoned: the "other" prices are the local ones, whatever was sent.
  expect(parsed?.economy.slabs[0]).toEqual({ upToGrams: 5000, local: 400, other: 400 });
  expect(parsed?.economy.extraOther).toBe(80);
  expect(parsed?.overland).toMatchObject({ extraStepGrams: 1000, extraLocal: 50, fuelPercent: 15, gstPercent: 16 });
});

test('no negative prices', () => {
  const input = card();
  input.express.slabs[0].local = -1;
  expect(parseRateCard(input).problems).toEqual([
    { path: 'express.slabs.0.local', message: "Express / Overnight: the slab 1 price within the origin city can't be negative." },
  ]);
});

test('slabs from light to heavy', () => {
  const input = card();
  input.express.slabs[1].upToGrams = 250;
  expect(parseRateCard(input).problems.map((problem) => problem.path)).toEqual(['express.slabs.1.upToGrams']);
  expect(messages(input)[0]).toMatch(/slab 2 must weigh more than 250 g/);
});

test('numbers only, at most 2 decimals, whole grams, percentages up to 100', () => {
  const input: Record<string, Record<string, unknown>> = card();
  input.express.extraLocal = 'sixty';
  input.express.extraOther = 60.125;
  input.express.extraStepGrams = 1000.5;
  input.economy.gstPercent = 101;
  expect(parseRateCard(input).problems.map((problem) => problem.path)).toEqual([
    'express.extraStepGrams',
    'express.extraLocal',
    'express.extraOther',
    'economy.gstPercent',
  ]);
});

test('every service, at least one slab, at most ten', () => {
  const input: Record<string, Record<string, unknown>> = card();
  delete input.overland;
  input.economy.slabs = [];
  input.express.slabs = Array.from({ length: 11 }, (_, index) => ({ upToGrams: (index + 1) * 100, local: 1, other: 1 }));
  expect(parseRateCard(input).problems.map((problem) => problem.path)).toEqual(['express.slabs', 'economy.slabs', 'overland']);
  expect(parseRateCard(null).card).toBeNull();
});

test('a summary line for the admin', () => {
  const parsed = parseRateCard(card()).card!;
  expect(slabSummary(parsed.express)).toBe('up to 250 g ₨100 / ₨150, up to 500 g ₨100 / ₨160, up to 1 kg ₨120 / ₨180, each further 1 kg ₨60 / ₨100');
  expect(slabSummary(parsed.economy)).toBe('up to 5 kg ₨400, each further 1 kg ₨80');
});

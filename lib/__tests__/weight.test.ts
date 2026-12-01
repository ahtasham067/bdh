import { draftGramsParam, formatWeight, gramsOrNull, toGrams, weightInputFrom, weightProblem } from '@/lib/weight';

test('grams and kilograms as whole grams, exactly', () => {
  expect(toGrams('250', 'g')).toBe(250);
  expect(toGrams('250.0', 'g')).toBe(250);
  expect(toGrams('1,500', 'g')).toBe(1500);
  expect(toGrams('1.25', 'kg')).toBe(1250);
  expect(toGrams('0.001', 'kg')).toBe(1);
  expect(toGrams('100', 'kg')).toBe(100_000);
  expect(toGrams(3, 'kg')).toBe(3000);
});

test('blank is no weight; anything else that is not a weight is NaN', () => {
  expect(toGrams('', 'g')).toBeNull();
  expect(toGrams('  ', 'kg')).toBeNull();
  expect(toGrams(null, 'g')).toBeNull();
  for (const [value, unit] of [
    ['12.5', 'g'],
    ['0.0005', 'kg'],
    ['0', 'g'],
    ['100001', 'g'],
    ['101', 'kg'],
    ['-5', 'g'],
    ['abc', 'kg'],
  ] as const) {
    expect(toGrams(value, unit)).toBeNaN();
  }
  expect(weightProblem('12.5', 'g')).toMatch(/whole grams/);
  expect(weightProblem('', 'g')).toBeNull();
  expect(weightProblem('', 'g', { optional: false })).toMatch(/whole grams/);
});

test('as people read it, and back into the form', () => {
  expect(formatWeight(250)).toBe('250 g');
  expect(formatWeight(1000)).toBe('1 kg');
  expect(formatWeight(1250)).toBe('1.25 kg');
  expect(weightInputFrom(750)).toEqual({ value: '750', unit: 'g' });
  expect(weightInputFrom(3000)).toEqual({ value: '3', unit: 'kg' });
  expect(weightInputFrom(null)).toEqual({ value: '', unit: 'g' });
});

test('what the form sends, and what the API gives back', () => {
  expect(draftGramsParam({ value: '1.5', unit: 'kg' })).toBe('1500');
  expect(draftGramsParam({ value: '', unit: 'kg' })).toBe('');
  expect(draftGramsParam({ value: 'heavy', unit: 'g' })).toBe('heavy');
  expect(gramsOrNull(250)).toBe(250);
  expect(gramsOrNull('250')).toBe(250);
  expect(gramsOrNull(null)).toBeNull();
  expect(gramsOrNull(0)).toBeNull();
});

// Expected values come from Ruby itself: generated with Ruby 3.4 and ActiveSupport 8 before the Rails app
// was removed (the generator is in git history). Treat them as reference data.
import fixtures from './rails-compat.fixtures.json';
import { rubyDecimalString, rubyFloatRound, rubyRoundedDecimalString } from '../decimal';
import { rubyToI } from '../integer';
import { parameterize } from '../parameterize';

describe('parameterize (product slugs)', () => {
  test.each(Object.entries(fixtures.parameterize))('%j', (input, expected) => {
    expect(parameterize(input)).toBe(expected);
  });
});

describe('rubyDecimalString (BigDecimal#to_s)', () => {
  test.each(Object.entries(fixtures.decimal_to_s))('%s', (input, expected) => {
    expect(rubyDecimalString(input)).toBe(expected);
  });

  test('accepts numbers as returned by the Data API', () => {
    expect(rubyDecimalString(150)).toBe('150.0');
    expect(rubyDecimalString(99.5)).toBe('99.5');
    expect(rubyDecimalString(1234.56)).toBe('1234.56');
    expect(rubyDecimalString(0)).toBe('0.0');
  });
});

describe('rubyRoundedDecimalString (BigDecimal#round(2).to_s)', () => {
  test.each(Object.entries(fixtures.decimal_round2_to_s))('%s', (input, expected) => {
    expect(rubyRoundedDecimalString(input, 2)).toBe(expected);
  });
});

describe('rubyToI (String#to_i)', () => {
  test.each(Object.entries(fixtures.to_i))('%j', (input, expected) => {
    expect(rubyToI(input)).toBe(expected);
  });
});

describe('rubyFloatRound (Float#round(2))', () => {
  test.each(fixtures.float_round2)('%p', (input, expected) => {
    expect(rubyFloatRound(input, 2)).toBe(expected);
  });
});

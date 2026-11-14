// Expected values come from Ruby (generated before the Rails app was removed; the generator is in git
// history): Active Model's attribute types and Active Record's numericality validator.
import fixtures from '@/lib/server/rails-compat/__tests__/rails-compat.fixtures.json';
import { rubyRoundedDecimalString } from '@/lib/server/rails-compat/decimal';
import { castBoolean, castDecimal, castInteger, Errors, humanize } from '../model';

describe('castDecimal (decimal(10,2) attributes)', () => {
  test.each(Object.entries(fixtures.decimal_cast))('%j', (input, expected) => {
    // The database applies the column scale; Rails applies it when casting.
    const cast = castDecimal(input);
    expect(cast === null ? null : rubyRoundedDecimalString(cast, 2)).toBe(expected);
  });

  test('numbers from JSON bodies', () => {
    expect(castDecimal(480)).toBe('480');
    expect(castDecimal(0.5)).toBe('0.5');
    expect(castDecimal(true)).toBe('1');
    expect(castDecimal(null)).toBeNull();
  });
});

describe('castInteger', () => {
  test.each(Object.entries(fixtures.integer_cast))('%j', (input, expected) => {
    expect(castInteger(input)).toBe(expected);
  });

  test('numbers from JSON bodies are truncated', () => {
    expect(castInteger(1.9)).toBe(1);
    expect(castInteger(-1.9)).toBe(-1);
    expect(castInteger(true)).toBe(1);
  });
});

describe('castBoolean', () => {
  test.each(Object.entries(fixtures.boolean_cast))('%j', (input, expected) => {
    expect(castBoolean(input)).toBe(expected);
  });
});

const RULES = {
  'decimal>0': { greaterThan: 0, scale: 2 },
  'decimal>=0': { greaterThanOrEqualTo: 0, scale: 2 },
  'integer>=0': { greaterThanOrEqualTo: 0 },
  'integer>0': { greaterThan: 0 },
} as const;

describe('Errors#numericality (validated on the value before type cast)', () => {
  test.each(fixtures.numericality.map((item) => [item.rule, item.input, item.errors] as const))(
    '%s %j',
    (rule, input, expected) => {
      const errors = new Errors();
      errors.numericality('amount', input, RULES[rule as keyof typeof RULES]);
      expect(errors.fullMessages()).toEqual(expected.map((message) => `Amount ${message}`));
    },
  );
});

describe('full messages', () => {
  test('attribute names are humanized as ActiveSupport does', () => {
    expect(humanize('selling_price')).toBe('Selling price');
    expect(humanize('category_id')).toBe('Category');
    expect(humanize('image_file')).toBe('Image file');
    expect(humanize('order_items')).toBe('Order items');
  });

  test('presence, in the order errors were added', () => {
    const errors = new Errors();
    errors.presence('name', '  ');
    errors.presence('stock', 0);
    errors.add('base', 'Something else');
    expect(errors.fullMessages()).toEqual(["Name can't be blank", 'Something else']);
  });
});

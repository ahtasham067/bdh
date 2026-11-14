import { parsePercent, percentOffPrice, percentProblem } from '../discount';

describe('percentage discounts', () => {
  test('the price after the percentage, in whole rupees, rounded half up', () => {
    expect(percentOffPrice(100, 10)).toBe(90);
    expect(percentOffPrice(1800, 12.5)).toBe(1575);
    expect(percentOffPrice(55, 10)).toBe(50); // 49.5 rounds up
    expect(percentOffPrice(99, 33.33)).toBe(66); // 66.00327
    expect(percentOffPrice(45, 50)).toBe(23); // 22.5
  });

  test('a percentage as typed', () => {
    expect(parsePercent('15')).toBe(15);
    expect(parsePercent(' 12.5 % ')).toBe(12.5);
    expect(parsePercent('')).toBeNull();
    expect(parsePercent(null)).toBeNull();
    expect(parsePercent('abc')).toBeNaN();
  });

  test('a percentage is above 0, below 100, with 2 decimals at most, and lowers the price', () => {
    expect(percentProblem(null)).toBeNull();
    expect(percentProblem(10, 100)).toBeNull();
    expect(percentProblem(Number.NaN)).toBe('must be a number');
    expect(percentProblem(0)).toBe('must be more than 0 and less than 100');
    expect(percentProblem(100)).toBe('must be more than 0 and less than 100');
    expect(percentProblem(12.345)).toBe('can have at most 2 decimal places');
    expect(percentProblem(1, 20)).toBe('is too small to lower the price (prices are in whole rupees)');
  });
});

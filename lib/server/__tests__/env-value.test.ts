import { envValue } from '../env-value';

describe('envValue', () => {
  test('drops what a paste adds: edge spaces, line breaks, one pair of surrounding quotes, zero-width characters', () => {
    expect(envValue('  abc \r\n')).toBe('abc');
    expect(envValue('"abc"')).toBe('abc');
    expect(envValue(" 'abc' ")).toBe('abc');
    expect(envValue('`abc`')).toBe('abc');
    expect(envValue('\u201Cabc\u201D')).toBe('abc');
    expect(envValue('\uFEFFabc\u200B')).toBe('abc');
    expect(envValue('" abc "')).toBe('abc');
  });

  test('keeps everything inside the value', () => {
    expect(envValue('a"b')).toBe('a"b');
    expect(envValue('"abc')).toBe('"abc');
    expect(envValue('"a" "b"')).toBe('a" "b');
    expect(envValue('a b')).toBe('a b');
  });

  test('blank or missing is undefined', () => {
    for (const value of [undefined, null, '', '   ', '""', "''", '\u200B']) expect(envValue(value)).toBeUndefined();
  });
});

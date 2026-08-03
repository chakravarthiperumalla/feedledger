import { describe, it, expect } from 'vitest';
import { parseId } from '../src/lib/validate.js';
import { AppError } from '../src/lib/errors.js';

describe('parseId', () => {
  it('accepts a plain positive integer and returns it as a number', () => {
    expect(parseId('1', 'Customer')).toBe(1);
    expect(parseId('42', 'Customer')).toBe(42);
    expect(parseId('999999', 'Customer')).toBe(999999);
  });

  it.each([
    ['', 'empty string'],
    [' ', 'whitespace only'],
    ['0', 'zero'],
    ['-1', 'negative'],
    ['1.5', 'decimal'],
    ['1e3', 'scientific notation'],
    ['01', 'leading zero'],
    ['abc', 'non-numeric'],
    ['1 ', 'trailing whitespace'],
    [' 1', 'leading whitespace'],
    ['+1', 'explicit plus sign'],
    ['1,000', 'thousands separator'],
  ])('rejects %j (%s)', (raw) => {
    expect(() => parseId(raw, 'Customer')).toThrow(AppError);
  });

  it('uses the caller-supplied label in the error message', () => {
    expect.assertions(2);
    try {
      parseId('abc', 'Product');
    } catch (e) {
      expect(e).toBeInstanceOf(AppError);
      expect((e as AppError).message).toBe('Product id must be a number');
    }
  });
});

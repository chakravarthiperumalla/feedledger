import { describe, it, expect } from 'vitest';
import { toPaise, toRupees, formatINR, multiplyPaise } from '../../shared/money.js';

describe('money', () => {
  it('converts rupees to integer paise', () => {
    expect(toPaise(1420)).toBe(142000);
    expect(toPaise('1420.50')).toBe(142050);
    expect(toPaise(0)).toBe(0);
  });

  it('rounds half-paise away from float error', () => {
    expect(toPaise(0.07 * 3)).toBe(21); // 0.21000000000000002 -> 21
  });

  it('converts paise back to rupees', () => {
    expect(toRupees(142050)).toBe(1420.5);
  });

  it('multiplies without float drift', () => {
    expect(multiplyPaise(142000, 40)).toBe(5680000);
    expect(multiplyPaise(10033, 3)).toBe(30099);
  });

  it('formats in Indian digit grouping', () => {
    expect(formatINR(5680000)).toBe('₹56,800.00');
    expect(formatINR(120000000)).toBe('₹12,00,000.00');
  });
});

import { describe, it, expect } from 'vitest';
import {
  computeBalance, withRunningBalance, splitAmount, sortEntries,
  type LedgerRow,
} from '../src/services/ledger.js';

const row = (p: Partial<LedgerRow> & { id: number }): LedgerRow => ({
  date: '2026-08-01', type: 'SALE', debit: 0, credit: 0, voidedAt: null, ...p,
});

describe('splitAmount', () => {
  it('puts a sale in debit and a payment in credit', () => {
    expect(splitAmount('SALE', 5680000)).toEqual({ debit: 5680000, credit: 0 });
    expect(splitAmount('PAYMENT', 1200000)).toEqual({ debit: 0, credit: 1200000 });
    expect(splitAmount('OPENING', 426000)).toEqual({ debit: 426000, credit: 0 });
  });

  it('routes a negative adjustment to the correct column', () => {
    expect(splitAmount('ADJUSTMENT', 5000)).toEqual({ debit: 5000, credit: 0 });
    expect(splitAmount('ADJUSTMENT', -5000)).toEqual({ debit: 0, credit: 5000 });
  });

  it('handles negative opening balance (customer paid in advance)', () => {
    expect(splitAmount('OPENING', -50000)).toEqual({ debit: 0, credit: 50000 });
  });

  it('handles negative payment (bounced cheque)', () => {
    expect(splitAmount('PAYMENT', -400000)).toEqual({ debit: 400000, credit: 0 });
  });

  it('handles negative sale', () => {
    expect(splitAmount('SALE', -5000)).toEqual({ debit: 0, credit: 5000 });
  });

  it('returns zero without negative zero', () => {
    expect(splitAmount('SALE', 0)).toEqual({ debit: 0, credit: 0 });
    expect(splitAmount('PAYMENT', 0)).toEqual({ debit: 0, credit: 0 });
  });
});

describe('computeBalance', () => {
  it('is the opening balance when there are no entries', () => {
    expect(computeBalance(426000, [])).toBe(426000);
  });

  it('adds sales and subtracts payments', () => {
    const rows = [
      row({ id: 1, debit: 5680000 }),
      row({ id: 2, type: 'PAYMENT', credit: 1200000 }),
    ];
    expect(computeBalance(426000, rows)).toBe(4906000);
  });

  it('counts a voided entry and its reversal, netting to zero', () => {
    const rows = [
      row({ id: 1, debit: 5680000, voidedAt: new Date() }),
      row({ id: 2, type: 'ADJUSTMENT', credit: 5680000 }),
    ];
    expect(computeBalance(0, rows)).toBe(0);
  });

  it('can go negative when a customer has paid in advance', () => {
    expect(computeBalance(0, [row({ id: 1, type: 'PAYMENT', credit: 100000 })])).toBe(-100000);
  });

  it('handles negative opening balance through splitAmount end to end', () => {
    const { debit, credit } = splitAmount('OPENING', -50000);
    const openingRow = row({ id: 1, debit, credit });
    const saleRow = row({ id: 2, type: 'SALE', debit: 20000, credit: 0 });
    expect(computeBalance(0, [openingRow, saleRow])).toBe(-30000);
  });
});

describe('sortEntries', () => {
  it('orders by date, then by id for same-day entries', () => {
    const rows = [
      row({ id: 9, date: '2026-08-02' }),
      row({ id: 3, date: '2026-08-01' }),
      row({ id: 7, date: '2026-08-01' }),
    ];
    expect(sortEntries(rows).map((r) => r.id)).toEqual([3, 7, 9]);
  });
});

describe('withRunningBalance', () => {
  it('carries the balance down the page in date order', () => {
    const rows = [
      row({ id: 2, date: '2026-08-02', type: 'PAYMENT', credit: 1000000 }),
      row({ id: 1, date: '2026-08-01', debit: 5680000 }),
    ];
    const out = withRunningBalance(426000, rows);
    expect(out.map((r) => [r.id, r.runningBalance])).toEqual([
      [1, 6106000],
      [2, 5106000],
    ]);
  });

  it('leaves the input array untouched', () => {
    const rows = [row({ id: 2, date: '2026-08-02' }), row({ id: 1, date: '2026-08-01' })];
    withRunningBalance(0, rows);
    expect(rows.map((r) => r.id)).toEqual([2, 1]);
  });
});

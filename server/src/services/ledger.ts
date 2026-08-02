/**
 * Balance arithmetic. The only module allowed to add up money.
 *
 * Sign convention: a positive balance means the customer owes the shop.
 * Every entry counts — including one marked voided, because voiding appends a
 * linked reversal that cancels it. Both rows stay visible, as in the book.
 */

export type EntryType = 'SALE' | 'PAYMENT' | 'OPENING' | 'ADJUSTMENT';

export type LedgerRow = {
  id: number;
  date: string;
  type: EntryType;
  debit: number;
  credit: number;
  voidedAt: Date | null;
};

/** Which column an amount lands in. Sales increase what is owed; payments reduce it. */
export function splitAmount(type: EntryType, amount: number): { debit: number; credit: number } {
  if (type === 'PAYMENT') return { debit: 0, credit: Math.abs(amount) };
  if (type === 'ADJUSTMENT' && amount < 0) return { debit: 0, credit: Math.abs(amount) };
  return { debit: Math.abs(amount), credit: 0 };
}

/** Page order: by date, then by insertion order for entries on the same day. */
export function sortEntries<T extends LedgerRow>(rows: T[]): T[] {
  return [...rows].sort((a, b) => (a.date === b.date ? a.id - b.id : a.date < b.date ? -1 : 1));
}

/** opening + Σdebit − Σcredit. */
export function computeBalance(openingPaise: number, rows: LedgerRow[]): number {
  return rows.reduce((bal, r) => bal + r.debit - r.credit, openingPaise);
}

/** Each row with the balance as it stood after that row was written. */
export function withRunningBalance<T extends LedgerRow>(
  openingPaise: number,
  rows: T[],
): (T & { runningBalance: number })[] {
  let balance = openingPaise;
  return sortEntries(rows).map((r) => {
    balance = balance + r.debit - r.credit;
    return { ...r, runningBalance: balance };
  });
}

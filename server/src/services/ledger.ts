/**
 * Balance arithmetic. The only module allowed to add up money.
 *
 * Sign convention: a positive balance means the customer owes the shop.
 * Every entry counts — including one marked voided, because voiding appends a
 * linked reversal that cancels it. Both rows stay visible, as in the book.
 */

export type EntryType = 'SALE' | 'PAYMENT' | 'OPENING' | 'ADJUSTMENT';

/** The purchase-side counterpart. Declared here so LedgerRow can admit both sides. */
export type PurchaseType = 'PURCHASE' | 'PAYMENT' | 'OPENING' | 'ADJUSTMENT';

/**
 * A row reduced to what the arithmetic below actually reads. `type` admits both the
 * sales and purchase vocabularies because every function here works purely off
 * debit/credit -- the two sides differ only in which helper you hand the row to
 * (computeBalance vs computeSupplierBalance), never in how a row is shaped.
 */
export type LedgerRow = {
  id: number;
  date: string;
  type: EntryType | PurchaseType;
  debit: number;
  credit: number;
  voidedAt: Date | null;
};

/** Which column an amount lands in. Sales, openings, and adjustments naturally go to debit; payments to credit.
 * A negative amount flips the entry to the opposite column, using its magnitude.
 */
export function splitAmount(type: EntryType, amount: number): { debit: number; credit: number } {
  const naturalDebit = type !== 'PAYMENT';
  const magnitude = Math.abs(amount);

  if (amount > 0) {
    return naturalDebit ? { debit: magnitude, credit: 0 } : { debit: 0, credit: magnitude };
  } else if (amount < 0) {
    return naturalDebit ? { debit: 0, credit: magnitude } : { debit: magnitude, credit: 0 };
  } else {
    return { debit: 0, credit: 0 };
  }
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

/* ---------------------------------------------------------------------------
 * Purchase side. The shop is the debtor here, so the sign convention is mirrored:
 * a positive SUPPLIER balance means the SHOP OWES the supplier.
 * ------------------------------------------------------------------------- */

/**
 * The mirror of splitAmount. Buying stock on credit increases what the shop owes, so a
 * purchase lands in CREDIT; paying the supplier reduces it, so a payment lands in DEBIT
 * -- exactly the opposite of the customer ledger, where a sale is a debit.
 *
 * Deliberately a separate function rather than a `side` argument threaded through
 * splitAmount: the customer path is the hot one and must stay impossible to accidentally
 * flip, and a caller that picks the wrong helper here fails loudly in tests rather than
 * booking money against the wrong column with a stray boolean.
 */
export function splitPurchaseAmount(type: PurchaseType, amount: number): { debit: number; credit: number } {
  const naturalCredit = type !== 'PAYMENT';
  const magnitude = Math.abs(amount);

  if (amount > 0) {
    return naturalCredit ? { debit: 0, credit: magnitude } : { debit: magnitude, credit: 0 };
  } else if (amount < 0) {
    return naturalCredit ? { debit: magnitude, credit: 0 } : { debit: 0, credit: magnitude };
  } else {
    return { debit: 0, credit: 0 };
  }
}

/** opening + Σcredit − Σdebit — the mirror of computeBalance. */
export function computeSupplierBalance(openingPaise: number, rows: LedgerRow[]): number {
  return rows.reduce((bal, r) => bal + r.credit - r.debit, openingPaise);
}

/** Each purchase row with the supplier balance as it stood after that row was written. */
export function withSupplierRunningBalance<T extends LedgerRow>(
  openingPaise: number,
  rows: T[],
): (T & { runningBalance: number })[] {
  let balance = openingPaise;
  return sortEntries(rows).map((r) => {
    balance = balance + r.credit - r.debit;
    return { ...r, runningBalance: balance };
  });
}

export type CountableRow = { voidedAt: Date | null; reversalOfId: number | null };

/**
 * A row counts toward money TOTALS (day sheet, dashboard) unless it was voided or is
 * itself the reversal that cancels one -- together the pair nets to zero, so counting
 * either would inflate a total with cancelled trade.
 *
 * Never use this to filter balance math: withRunningBalance/computeBalance must still see
 * every row, voided ones included, because the reversal is exactly what cancels the
 * original in the running balance. This predicate is for totals only.
 */
export function isCountedRow(row: CountableRow): boolean {
  return !row.voidedAt && !row.reversalOfId;
}

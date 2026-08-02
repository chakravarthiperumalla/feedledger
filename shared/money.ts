/**
 * All money in FeedLedger is an integer count of paise.
 * Floats are never stored, summed, or compared — only produced at display time.
 */

/** Rupees (from a form field or a literal) -> integer paise. */
export function toPaise(rupees: number | string): number {
  const n = typeof rupees === 'string' ? Number(rupees) : rupees;
  if (!Number.isFinite(n)) throw new Error(`Not a number: ${rupees}`);
  return Math.round(n * 100);
}

/** Integer paise -> rupees, for display or export only. */
export function toRupees(paise: number): number {
  return paise / 100;
}

/** Multiply a paise amount by a whole or fractional quantity, staying integral. */
export function multiplyPaise(paise: number, qty: number): number {
  return Math.round(paise * qty);
}

const INR = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
});

/** Integer paise -> "₹56,800.00" with Indian digit grouping. */
export function formatINR(paise: number): string {
  return INR.format(toRupees(paise)).replace(/ /g, '');
}

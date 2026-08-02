/**
 * All money in FeedLedger is an integer count of paise.
 * Floats are never stored, summed, or compared — only produced at display time.
 */

/** Rupees (from a form field or a literal) -> integer paise. Rounds half away from zero. */
export function toPaise(rupees: number | string): number {
  const n = typeof rupees === 'string' ? Number(rupees) : rupees;
  if (!Number.isFinite(n)) throw new Error(`Not a number: ${rupees}`);
  const scaled = n * 100;
  return Math.sign(scaled) * Math.round(Math.abs(scaled));
}

/** Integer paise -> rupees, for display or export only. */
export function toRupees(paise: number): number {
  return paise / 100;
}

/** Multiply a paise amount by a whole or fractional quantity, staying integral. Rounds half away from zero. */
export function multiplyPaise(paise: number, qty: number): number {
  const product = paise * qty;
  return Math.sign(product) * Math.round(Math.abs(product));
}

const INR = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
});

/** Integer paise -> "₹56,800.00" with Indian digit grouping. Strips whitespace between ₹ and digits (some Node/ICU builds emit U+00A0 non-breaking space after the currency symbol). */
export function formatINR(paise: number): string {
  return INR.format(toRupees(paise)).replace(/\s/g, '');
}

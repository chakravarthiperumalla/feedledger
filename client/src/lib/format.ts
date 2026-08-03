import { formatINR as sharedFormat } from '@shared/money';

export const formatINR = sharedFormat;

/**
 * A negative balance means the customer has paid in advance -- the shop owes THEM,
 * not the other way round. A bare "-₹4,000.00" reads to a shopkeeper skimming the
 * page like a typo or a misplaced entry, so a credit balance is shown as the
 * absolute amount plus an explicit credit tag instead of a naked minus sign. A zero
 * or positive balance (the ordinary "customer owes the shop" case) renders exactly
 * as `formatINR` gives it, unchanged.
 *
 * `creditLabel` is passed in already translated (e.g. `t('ledger.credit')`) since
 * this module has no access to i18n. The single shared implementation LedgerPage
 * and Dashboard's own credit treatment established -- IndexLadder, CustomerPicker
 * and GlobalSearch reuse it here rather than each copying the same rule again.
 */
export function formatBalance(paise: number, creditLabel: string): string {
  return paise >= 0 ? formatINR(paise) : `${formatINR(Math.abs(paise))} (${creditLabel})`;
}

/** Integer kg -> "1.000" tons, blank when unknown. */
export function formatTons(weightKg: number | null | undefined): string {
  return weightKg == null ? '' : (weightKg / 1000).toFixed(3);
}

/** "2026-08-02" -> "02-08-2026", the way it is written in the book. */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}-${m}-${y}`;
}

/**
 * Today's date as "YYYY-MM-DD" in the LOCAL calendar day.
 * Deliberately not `new Date().toISOString().slice(0, 10)`: that reads the UTC
 * date, which is still yesterday in India (UTC+5:30) before 05:30 local time.
 */
export function today(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

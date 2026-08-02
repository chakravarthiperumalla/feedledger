import { formatINR as sharedFormat } from '@shared/money';

export const formatINR = sharedFormat;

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

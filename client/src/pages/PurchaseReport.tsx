import { useEffect, useState } from 'react';
import { api, ServerDownError } from '@/lib/api';
import { formatINR, formatTons, today } from '@/lib/format';
import { useT } from '@/i18n';
import { BookPage } from '@/components/book/BookPage';
import { LedgerTable, type Column } from '@/components/book/LedgerTable';
import { Input } from '@/components/ui/input';

type ReportRow = {
  productId: number | null; label: string; bags: number; weightKg: number; amount: number;
};
type Report = {
  from: string; to: string; rows: ReportRow[];
  totals: { bags: number; weightKg: number; amount: number };
};

/** First day of the month the given date falls in. */
function monthStart(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

/**
 * What the shop bought over a period, grouped by feed. Defaults to the current month,
 * which is the window the shopkeeper actually reconciles against the mill's statement.
 */
export function PurchaseReport() {
  const { t } = useT();
  const [from, setFrom] = useState(monthStart(today()));
  const [to, setTo] = useState(today());
  const [report, setReport] = useState<Report | null>(null);
  const [loadError, setLoadError] = useState<'down' | 'unknown' | null>(null);

  useEffect(() => {
    api
      .get<Report>(`/api/reports/purchases?from=${from}&to=${to}`)
      .then((r) => { setReport(r); setLoadError(null); })
      .catch((err) => setLoadError(err instanceof ServerDownError ? 'down' : 'unknown'));
  }, [from, to]);

  // LedgerTable keys rows by `id`; a report row is a grouping, not an entry, so it gets a
  // stable synthetic id from the product it groups (0 for the ungrouped "no feed" bucket).
  const rows = (report?.rows ?? []).map((r) => ({ ...r, id: r.productId ?? 0 }));

  const columns: Column<(typeof rows)[number]>[] = [
    { key: 'feed', header: t('entry.feed'), render: (r) => r.label },
    { key: 'bags', header: t('ledger.bags'), align: 'right', render: (r) => r.bags },
    { key: 'tons', header: t('ledger.tons'), align: 'right', render: (r) => formatTons(r.weightKg) },
    { key: 'amount', header: t('ledger.amount'), align: 'right', render: (r) => formatINR(r.amount) },
  ];

  return (
    <BookPage
      title={t('purchase.report')}
      actions={
        <div className="flex items-center gap-2 text-sm">
          <Input type="date" aria-label={t('purchase.from')} value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
          <Input type="date" aria-label={t('purchase.to')} value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
        </div>
      }
    >
      {loadError ? (
        <p className="py-6 text-center font-book text-due">
          {loadError === 'down' ? t('common.serverDown') : t('common.loadError')}
        </p>
      ) : (
        <>
          <LedgerTable columns={columns} rows={rows} empty={t('purchase.noRows')} voidedLabel={t('ledger.voided')} />
          {report && report.rows.length > 0 && (
            <div className="mt-4 flex justify-end gap-6 font-book text-lg">
              <span>
                {t('purchase.totalBags')}{' '}
                <span data-testid="report-bags" className="font-bold tabular-nums">{report.totals.bags}</span>
              </span>
              <span>
                {t('purchase.totalAmount')}{' '}
                <span data-testid="report-amount" className="font-bold tabular-nums text-due">
                  {formatINR(report.totals.amount)}
                </span>
              </span>
            </div>
          )}
        </>
      )}
    </BookPage>
  );
}

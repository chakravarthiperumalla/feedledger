import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiError, ServerDownError } from '@/lib/api';
import { formatDate, formatINR, formatTons } from '@/lib/format';
import { useT } from '@/i18n';
import { BookPage } from '@/components/book/BookPage';
import { LedgerTable, type Column } from '@/components/book/LedgerTable';
import { Button } from '@/components/ui/button';

type Row = {
  id: number; date: string; type: string; invoiceNo: string | null;
  bags: number | null; weightKg: number | null; rate: number | null; amount: number;
  debit: number; credit: number; runningBalance: number; remarks: string | null;
  voidedAt: string | null; reversalOfId: number | null;
  product: { company: string; name: string; size: string } | null;
};

type Ledger = {
  customer: { id: number; nameTe: string; nameEn: string; pageNumber: number; village?: string | null };
  openingBalance: number;
  closingBalance: number;
  rows: Row[];
};

/** The three ways this fetch can end up without a `Ledger` to show. */
type LoadError = 'notFound' | 'down' | 'unknown';

/** Fetches one customer's ledger, mapping a rejection onto the same three
 *  outcomes the initial load and a post-void refresh both need to react to. */
async function fetchLedger(id: string | undefined): Promise<{ data: Ledger } | { error: LoadError }> {
  try {
    const data = await api.get<Ledger>(`/api/customers/${id}/ledger`);
    return { data };
  } catch (err) {
    // A shopkeeper who mistyped a URL or clicked a stale link gets a readable
    // message, never a blank screen or an uncaught rejection.
    if (err instanceof ApiError && err.status === 404) return { error: 'notFound' };
    if (err instanceof ServerDownError) return { error: 'down' };
    return { error: 'unknown' };
  }
}

export function LedgerPage() {
  const { id } = useParams();
  const { t, lang } = useT();
  const [data, setData] = useState<Ledger | null>(null);
  const [error, setError] = useState<LoadError | null>(null);
  // The entry id currently asking "are you sure?" before it is voided -- an inline
  // confirmation, translated, never `window.confirm()` (its OK/Cancel chrome can't
  // be translated, and DailySheet's duplicate-warning bar already establishes this
  // in-page pattern for exactly the same reason).
  const [pendingVoidId, setPendingVoidId] = useState<number | null>(null);
  const [voiding, setVoiding] = useState(false);
  const [voidError, setVoidError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    fetchLedger(id).then((result) => {
      if (cancelled) return;
      if ('data' in result) setData(result.data);
      else setError(result.error);
    });
    return () => {
      cancelled = true;
    };
  }, [id]);

  function askVoid(rowId: number) {
    setVoidError(null);
    setPendingVoidId(rowId);
  }

  function cancelVoid() {
    setPendingVoidId(null);
  }

  async function confirmVoid(rowId: number) {
    setVoiding(true);
    setVoidError(null);
    try {
      await api.post(`/api/entries/${rowId}/void`, {});
      setPendingVoidId(null);
      // Reload from the server rather than patching local state by hand: the
      // reversal row, the new running balances and the new closing balance all
      // come from the same recompute the server already did on void.
      const result = await fetchLedger(id);
      if ('data' in result) setData(result.data);
      else setError(result.error);
    } catch (err) {
      // Never the raw server message -- a translated one, same fallback pattern
      // every other screen uses.
      setVoidError(err instanceof ServerDownError ? t('common.serverDown') : t('common.saveError'));
    } finally {
      setVoiding(false);
    }
  }

  if (error) {
    const message = error === 'notFound' ? t('ledger.notFound')
      : error === 'down' ? t('common.serverDown')
        : t('common.loadError');
    return (
      <div className="rounded-lg border border-paper-edge bg-paper p-6 text-center font-book text-ink-soft shadow-sm">
        {message}
      </div>
    );
  }

  if (!data) return <p className="font-book text-ink-soft">{t('common.loading')}</p>;

  // `remarks` now has its own column (see below), so it must not double as the
  // particulars fallback too — a row with no product (a PAYMENT, say) instead
  // falls back to a translated label for its transaction type.
  const particulars = (r: Row) =>
    r.product ? `${r.product.company} ${r.product.name} ${r.product.size}` : t(`ledger.types.${r.type}`);

  // A negative balance means the customer has paid in advance — the shop owes THEM,
  // not the other way round. A bare "-₹4,000.00" in a money column reads to a
  // shopkeeper skimming the page like a typo or a misplaced entry, so a credit
  // balance is shown as the absolute amount plus an explicit "(Credit)" tag instead
  // of a naked minus sign. A zero or positive balance (the ordinary "customer owes
  // the shop" case) renders exactly as `formatINR` gives it, unchanged.
  const renderBalance = (paise: number): React.ReactNode => {
    if (paise >= 0) return formatINR(paise);
    return (
      <>
        {formatINR(Math.abs(paise))}
        <span className="ml-1 text-sm font-normal text-ink-soft">({t('ledger.credit')})</span>
      </>
    );
  };

  const columns: Column<Row>[] = [
    { key: 'date', header: t('ledger.date'), render: (r) => formatDate(r.date) },
    { key: 'particulars', header: t('ledger.particulars'), render: particulars },
    { key: 'invoice', header: t('ledger.invoice'), render: (r) => r.invoiceNo ?? '' },
    { key: 'bags', header: t('ledger.bags'), align: 'right', render: (r) => r.bags ?? '' },
    { key: 'tons', header: t('ledger.tons'), align: 'right', render: (r) => formatTons(r.weightKg) },
    { key: 'rate', header: t('ledger.rate'), align: 'right', render: (r) => (r.rate ? formatINR(r.rate) : '') },
    { key: 'debit', header: t('ledger.debit'), align: 'right', render: (r) => (r.debit ? formatINR(r.debit) : '') },
    { key: 'credit', header: t('ledger.credit'), align: 'right', render: (r) => (r.credit ? formatINR(r.credit) : '') },
    { key: 'balance', header: t('ledger.balance'), align: 'right', render: (r) => renderBalance(r.runningBalance) },
    // The brief's reference columns dropped `remarks` even though the row payload,
    // the string bundle (`ledger.remarks`) and the design brief all carry it. Without
    // its own column, a remark on a row that ALSO has a product (e.g. a sale with a
    // note) was silently lost — `particulars` only ever fell back to `remarks` when
    // there was no product. A dedicated column means a remark is never dropped.
    { key: 'remarks', header: t('ledger.remarks'), render: (r) => r.remarks ?? '' },
    {
      key: 'actions',
      header: '',
      render: (r) => {
        // A voided row and the reversal that cancels it both refuse the server's
        // own void endpoint with a 400 -- neither offers the action at all here.
        if (r.voidedAt || r.reversalOfId) return null;
        if (pendingVoidId === r.id) {
          return (
            <span className="flex items-center justify-end gap-2 whitespace-nowrap">
              <span className="text-sm text-due">{t('entry.voidConfirm')}</span>
              <Button
                type="button"
                variant="danger"
                size="sm"
                disabled={voiding}
                onClick={() => void confirmVoid(r.id)}
              >
                {t('entry.confirm')}
              </Button>
              <Button type="button" variant="outline" size="sm" disabled={voiding} onClick={cancelVoid}>
                {t('entry.cancel')}
              </Button>
            </span>
          );
        }
        return (
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid={`void-${r.id}`}
            onClick={() => askVoid(r.id)}
          >
            {t('entry.void')}
          </Button>
        );
      },
    },
  ];

  const name = lang === 'en' ? data.customer.nameEn : data.customer.nameTe;

  return (
    <BookPage
      title={name}
      subtitle={data.customer.village ?? undefined}
      pageNumber={data.customer.pageNumber}
      actions={
        <>
          {/* The natural place to fix or fill in a customer's details -- mobile, village,
              mandal, GSTIN and the opening balance can otherwise never be entered or
              corrected, since nothing else in the app links to the edit form. */}
          <Button variant="outline" asChild>
            <Link to={`/customers/${data.customer.id}/edit`}>{t('common.edit')}</Link>
          </Button>
          <Button variant="outline" onClick={() => window.print()}>
            {t('common.print')}
          </Button>
        </>
      }
    >
      {/* Same reasoning as the closing-balance line below: keep the label and the
          amount in one text run rather than isolating the amount in its own span,
          so this line can never expose an element with text byte-identical to some
          row's cell (e.g. a customer whose opening balance happens to equal a row's
          rate or debit). */}
      <div className="mb-2 flex justify-between font-book text-sm text-ink-soft">
        <span className="tabular-nums">{t('ledger.opening')}: {renderBalance(data.openingBalance)}</span>
      </div>

      <LedgerTable
        columns={columns}
        rows={data.rows}
        empty={t('ledger.noEntries')}
        voidedLabel={t('ledger.voided')}
      />

      {voidError && (
        <p role="alert" className="mt-2 text-due">
          {voidError}
        </p>
      )}

      {/* Label and amount share one span, not two, deliberately: the closing balance
          is structurally always equal to the LAST row's running balance (that is
          what "closing balance" means), so an isolated span holding only the amount
          would render text byte-identical to the last row's balance cell — two real
          elements with the same exact text, which breaks any exact `getByText` match
          on that figure. Keeping the label and amount in one text run (as the opening
          balance line already does) avoids exposing that duplicate. */}
      <div className="mt-3 flex justify-end border-t-2 border-brand pt-2 font-book text-lg font-bold">
        <span className="tabular-nums">{t('ledger.closing')}: {renderBalance(data.closingBalance)}</span>
      </div>
    </BookPage>
  );
}

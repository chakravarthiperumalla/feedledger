import { useEffect, useRef, useState } from 'react';
import { api, ApiError, ServerDownError } from '@/lib/api';
import { formatINR, formatDate, formatTons, today } from '@/lib/format';
import { toPaise, multiplyPaise } from '@shared/money';
import { useT } from '@/i18n';
import { BookPage } from '@/components/book/BookPage';
import { LedgerTable, type Column } from '@/components/book/LedgerTable';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SupplierPicker, type PickedSupplier } from '@/components/SupplierPicker';
import type { Product } from './DailySheet';

type PurchaseRow = {
  id: number; date: string; type: string; invoiceNo: string | null;
  bags: number | null; weightKg: number | null; rate: number | null;
  amount: number; debit: number; credit: number; voidedAt: string | null;
  supplier: { name: string };
  product: { company: string; name: string; size: string } | null;
};
type PaymentMode = 'CASH' | 'UPI' | 'BANK' | 'CHEQUE';
const PAYMENT_MODES: PaymentMode[] = ['CASH', 'UPI', 'BANK', 'CHEQUE'];

const EMPTY = { invoiceNo: '', bags: '', rate: '', amount: '', remarks: '' };

/** See the note on DailySheet's copy: toPaise throws mid-type, and this is display only. */
function safeToPaise(text: string): number {
  const n = Number(text);
  return Number.isFinite(n) ? toPaise(n) : 0;
}

/**
 * The Purchase Payment half of the daily transaction screen: what the shop buys, from
 * whom, at what cost. Saving posts to the supplier ledger, raises stock, and feeds the
 * purchase report -- the mirror of what a sale does on the customer side.
 *
 * `mode` is owned by DailySheet and rendered here as the shared toggle so both halves
 * present the same control in the same place.
 */
export function PurchaseSheet({ modeToggle }: { modeToggle: React.ReactNode }) {
  const { t } = useT();
  const [date, setDate] = useState(today());
  const [sheet, setSheet] = useState<{ entries: PurchaseRow[]; totals: { purchases: number; payments: number } }>({
    entries: [], totals: { purchases: 0, payments: 0 },
  });
  const [products, setProducts] = useState<Product[]>([]);
  const [supplier, setSupplier] = useState<PickedSupplier | null>(null);
  const [supplierQuery, setSupplierQuery] = useState('');
  const [newName, setNewName] = useState<string | null>(null);
  const [productId, setProductId] = useState<number | ''>('');
  const [type, setType] = useState<'PURCHASE' | 'PAYMENT'>('PURCHASE');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('CASH');
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [pendingDuplicate, setPendingDuplicate] = useState<{ andNew: boolean } | null>(null);
  const [loadError, setLoadError] = useState<'down' | 'unknown' | null>(null);
  const supplierRef = useRef<HTMLInputElement | null>(null);
  const typeRef = useRef<HTMLSelectElement | null>(null);

  async function load() {
    try {
      setSheet(await api.get<typeof sheet>(`/api/purchases?date=${date}`));
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ServerDownError ? 'down' : 'unknown');
    }
  }

  useEffect(() => { void load(); }, [date]);
  useEffect(() => {
    api.get<Product[]>('/api/products').then(setProducts).catch(() => {});
  }, []);

  const selected = products.find((p) => p.id === productId);
  const computedAmount =
    type === 'PAYMENT'
      ? safeToPaise(form.amount)
      : multiplyPaise(safeToPaise(form.rate), Number(form.bags) || 0);
  // Tons follow from the bags and the feed's own bag weight -- shown, never typed, so
  // the two figures can never disagree on the same row.
  const computedKg = selected && form.bags ? selected.bagWeightKg * Number(form.bags) : null;

  function resetRow() {
    setForm(EMPTY);
    setSupplier(null);
    setSupplierQuery('');
    setNewName(null);
    setProductId('');
    setPaymentMode('CASH');
  }

  async function save(andNew: boolean, confirmDuplicate = false) {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);

    // Same keyboard/mouse reconciliation as the sales side: a name typed but never
    // committed via Enter or the "create" row is still the supplier they meant.
    const typedName = supplier ? null : (newName ?? (supplierQuery.trim() || null));
    const supplierRef_ = supplier
      ? { supplierId: supplier.id }
      : typedName
        ? { newSupplier: { name: typedName } }
        : {};
    const body: Record<string, unknown> =
      type === 'PURCHASE'
        ? {
            date,
            type,
            remarks: form.remarks || undefined,
            confirmDuplicate,
            ...supplierRef_,
            ...(form.invoiceNo ? { invoiceNo: form.invoiceNo } : {}),
            ...(productId !== '' ? { productId } : {}),
            ...(form.bags ? { bags: Number(form.bags) } : {}),
            ...(form.rate ? { rate: Number(form.rate) } : {}),
          }
        : {
            date,
            type,
            remarks: form.remarks || undefined,
            confirmDuplicate,
            ...supplierRef_,
            ...(form.invoiceNo ? { invoiceNo: form.invoiceNo } : {}),
            ...(form.amount ? { amount: Number(form.amount) } : {}),
            paymentMode,
          };

    try {
      await api.post('/api/purchases', body);
      resetRow();
      setPendingDuplicate(null);
      await load();
      if (andNew) supplierRef.current?.focus();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'DUPLICATE') {
        setPendingDuplicate({ andNew });
        return;
      }
      setError(e instanceof ServerDownError ? t('common.serverDown') : t('common.saveError'));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function confirmDuplicateSave() {
    if (!pendingDuplicate) return;
    void save(pendingDuplicate.andNew, true);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLFormElement>) {
    if (e.key === 'Enter' && e.ctrlKey) {
      e.preventDefault();
      if (pendingDuplicate) confirmDuplicateSave();
      else void save(true);
      return;
    }
    if (
      e.key === 'Enter' &&
      (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)
    ) {
      e.preventDefault();
      const fields = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('input, select, button'));
      fields[fields.indexOf(e.target) + 1]?.focus();
    }
    if (e.key === 'Escape') {
      resetRow();
      setPendingDuplicate(null);
      setError(null);
    }
  }

  const columns: Column<PurchaseRow>[] = [
    { key: 'supplier', header: t('purchase.supplier'), render: (r) => r.supplier.name },
    { key: 'invoice', header: t('ledger.invoice'), render: (r) => r.invoiceNo ?? '' },
    {
      key: 'particulars', header: t('entry.feed'),
      render: (r) => (r.product ? `${r.product.company} ${r.product.name} ${r.product.size}` : t(`ledger.types.${r.type}`)),
    },
    { key: 'bags', header: t('ledger.bags'), align: 'right', render: (r) => r.bags ?? '' },
    { key: 'tons', header: t('ledger.tons'), align: 'right', render: (r) => formatTons(r.weightKg) },
    { key: 'rate', header: t('purchase.rate'), align: 'right', render: (r) => (r.rate ? formatINR(r.rate) : '') },
    { key: 'debit', header: t('ledger.debit'), align: 'right', render: (r) => (r.debit ? formatINR(r.debit) : '') },
    { key: 'credit', header: t('ledger.credit'), align: 'right', render: (r) => (r.credit ? formatINR(r.credit) : '') },
  ];

  return (
    <BookPage
      title={t('nav.daily')}
      subtitle={formatDate(date)}
      actions={
        <div className="flex items-center gap-3 text-sm">
          <span className="text-due">↑ {formatINR(sheet.totals.purchases)}</span>
          <span className="text-ink-soft">↓ {formatINR(sheet.totals.payments)}</span>
          <Input type="date" aria-label={t('ledger.date')} value={date} onChange={(e) => setDate(e.target.value)} className="w-40" />
        </div>
      }
    >
      {modeToggle}

      <LedgerTable columns={columns} rows={sheet.entries} empty={t('ledger.noEntries')} voidedLabel={t('ledger.voided')} />

      {loadError && (
        <p className="mt-4 text-center font-book text-due">
          {loadError === 'down' ? t('common.serverDown') : t('common.loadError')}
        </p>
      )}

      <form
        onKeyDown={onKeyDown}
        onSubmit={(e) => { e.preventDefault(); void save(true); }}
        hidden={!!loadError}
        className="mt-4 rounded-md border-2 border-due bg-due/5 p-3"
      >
        <div className="grid grid-cols-1 gap-2 md:grid-cols-7">
          <div className="md:col-span-2">
            <SupplierPicker
              inputRef={supplierRef}
              value={supplier}
              query={supplierQuery}
              onQueryChange={setSupplierQuery}
              onPick={(s) => { setSupplier(s); setNewName(null); if (s) typeRef.current?.focus(); }}
              onCreate={(name) => { setNewName(name); setSupplier(null); typeRef.current?.focus(); }}
            />
            {newName && <p className="mt-1 text-sm text-brand">+ {newName}</p>}
          </div>

          <select
            ref={typeRef}
            data-testid="purchase-type"
            aria-label={t('entry.type')}
            value={type}
            onChange={(e) => setType(e.target.value as 'PURCHASE' | 'PAYMENT')}
            className="h-11 rounded-md border border-paper-edge bg-paper px-2"
          >
            <option value="PURCHASE">{t('ledger.types.PURCHASE')}</option>
            <option value="PAYMENT">{t('ledger.types.PAYMENT')}</option>
          </select>

          <Input
            data-testid="purchase-invoice"
            aria-label={t('ledger.invoice')} placeholder={t('ledger.invoice')}
            value={form.invoiceNo} onChange={(e) => setForm({ ...form, invoiceNo: e.target.value })}
          />

          {type === 'PURCHASE' ? (
            <>
              <select
                data-testid="purchase-feed"
                aria-label={t('entry.feed')}
                value={productId}
                onChange={(e) => setProductId(e.target.value ? Number(e.target.value) : '')}
                className="h-11 rounded-md border border-paper-edge bg-paper px-2"
              >
                <option value="">—</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>{`${p.company} ${p.name} ${p.size}`}</option>
                ))}
              </select>

              <Input
                data-testid="purchase-bags"
                aria-label={t('ledger.bags')} type="number" inputMode="numeric" placeholder={t('ledger.bags')}
                value={form.bags} onChange={(e) => setForm({ ...form, bags: e.target.value })}
              />
              <Input
                data-testid="purchase-rate"
                aria-label={t('purchase.rate')} type="number" inputMode="decimal" placeholder={t('purchase.rate')}
                value={form.rate} onChange={(e) => setForm({ ...form, rate: e.target.value })}
              />
            </>
          ) : (
            <>
              <Input
                data-testid="purchase-amount-input"
                aria-label={t('ledger.amount')} type="number" inputMode="decimal" placeholder={t('ledger.amount')}
                value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })}
              />
              <select
                data-testid="purchase-payment-mode"
                aria-label={t('entry.paymentMode')}
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
                className="h-11 rounded-md border border-paper-edge bg-paper px-2"
              >
                {PAYMENT_MODES.map((m) => (
                  <option key={m} value={m}>{t(`entry.paymentModes.${m}`)}</option>
                ))}
              </select>
            </>
          )}
        </div>

        <div className="mt-3 flex items-center gap-3">
          <span className="text-sm text-ink-soft">{t('ledger.amount')}</span>
          <span data-testid="purchase-amount" className="font-book text-2xl font-bold text-due tabular-nums">
            {formatINR(computedAmount)}
          </span>
          {computedKg !== null && (
            <span data-testid="purchase-tons" className="text-sm text-ink-soft">
              {t('ledger.tons')} {formatTons(computedKg)}
            </span>
          )}
          <Input
            data-testid="purchase-remarks"
            aria-label={t('ledger.remarks')} placeholder={t('ledger.remarks')} className="max-w-xs"
            value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })}
          />

          {pendingDuplicate ? (
            <div className="ml-auto flex items-center gap-3 text-due">
              <span className="text-sm">{t('purchase.duplicate')}</span>
              <Button type="button" variant="danger" size="md" onClick={confirmDuplicateSave}>
                {t('entry.confirm')}
              </Button>
              <Button type="button" variant="outline" size="md" onClick={() => setPendingDuplicate(null)}>
                {t('entry.cancel')}
              </Button>
            </div>
          ) : (
            <>
              <Button type="submit" size="lg" className="ml-auto" disabled={saving}>
                {t('entry.saveNew')}
              </Button>
              <Button type="button" variant="outline" size="lg" onClick={() => void save(false)} disabled={saving}>
                {t('entry.save')}
              </Button>
            </>
          )}
        </div>

        {error && <p className="mt-2 text-due">{error}</p>}
      </form>
    </BookPage>
  );
}

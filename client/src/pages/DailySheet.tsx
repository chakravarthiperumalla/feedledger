import { useEffect, useRef, useState } from 'react';
import { api, ApiError, ServerDownError } from '@/lib/api';
import { formatINR, formatDate, formatTons, today } from '@/lib/format';
import { toPaise, multiplyPaise } from '@shared/money';
import { useT } from '@/i18n';
import { BookPage } from '@/components/book/BookPage';
import { LedgerTable, type Column } from '@/components/book/LedgerTable';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CustomerPicker, type PickedCustomer } from '@/components/CustomerPicker';
import { PurchaseSheet } from './PurchaseSheet';

/** Product information only -- deliberately no price field. See routes/products.ts. */
export type Product = {
  id: number; company: string; name: string; size: string;
  bagWeightKg: number; unit: string; currentStock: number; minimumStock: number;
};
type SheetRow = {
  id: number; date: string; type: string; invoiceNo: string | null;
  bags: number | null; weightKg: number | null; rate: number | null;
  amount: number; debit: number; credit: number;
  voidedAt: string | null;
  customer: { nameTe: string; nameEn: string; pageNumber: number };
  product: { company: string; name: string; size: string } | null;
};
type PaymentMode = 'CASH' | 'UPI' | 'BANK' | 'CHEQUE';
const PAYMENT_MODES: PaymentMode[] = ['CASH', 'UPI', 'BANK', 'CHEQUE'];

const EMPTY = { invoiceNo: '', bags: '', rate: '', amount: '', remarks: '' };

/**
 * Rupees-typed-as-text -> integer paise for the live preview only. `toPaise` throws on
 * non-finite input (e.g. a bare "-" mid-type), which would crash the preview on every
 * keystroke -- fall back to 0 instead of letting that escape. The server remains the
 * only authority on the amount actually stored; this is display, never posted back.
 */
function safeToPaise(text: string): number {
  const n = Number(text);
  return Number.isFinite(n) ? toPaise(n) : 0;
}

/** Telugu occupies U+0C00-U+0C7F. */
const TELUGU_CHAR = /[ఀ-౿]/;

/**
 * Which script field a typed name goes in. The server already fills in whichever
 * field is missing -- it transliterates English -> Telugu, and reuses the Telugu
 * name when only Telugu is given -- so this must send ONLY the field the shopkeeper
 * actually typed, never mirror the same string into both. Mirroring an English-typed
 * name into nameTe too would store it as the customer's TELUGU name (the server only
 * transliterates when nameTe is blank), landing them under the '#' catch-all section
 * at the bottom of the last Telugu index page instead of where they belong.
 */
function nameFieldForScript(name: string): { nameTe: string } | { nameEn: string } {
  return TELUGU_CHAR.test(name) ? { nameTe: name } : { nameEn: name };
}

/**
 * The two halves of the daily transaction screen. Sales is the default: it is the screen
 * the shop lives in all day, and a purchase is the occasional delivery.
 */
type EntryMode = 'SALES' | 'PURCHASE';

export function DailySheet() {
  const [mode, setMode] = useState<EntryMode>('SALES');
  const toggle = <EntryModeToggle mode={mode} onChange={setMode} />;
  return mode === 'PURCHASE' ? <PurchaseSheet modeToggle={toggle} /> : <SalesSheet modeToggle={toggle} />;
}

function EntryModeToggle({ mode, onChange }: { mode: EntryMode; onChange: (m: EntryMode) => void }) {
  const { t } = useT();
  return (
    <div className="mb-4 flex gap-2" role="group" aria-label={t('entry.mode')}>
      {(['SALES', 'PURCHASE'] as const).map((m) => (
        <button
          key={m}
          type="button"
          data-testid={`mode-${m}`}
          aria-pressed={mode === m}
          onClick={() => onChange(m)}
          className={`rounded-md border px-4 py-2 text-sm font-semibold ${
            mode === m
              ? 'border-brand bg-brand text-white'
              : 'border-paper-edge bg-paper text-ink-soft hover:bg-brand/5'
          }`}
        >
          {t(`entry.modes.${m}`)}
        </button>
      ))}
    </div>
  );
}

function SalesSheet({ modeToggle }: { modeToggle: React.ReactNode }) {
  const { t, lang } = useT();
  const [date, setDate] = useState(today());
  const [sheet, setSheet] = useState<{ entries: SheetRow[]; totals: { sales: number; collections: number } }>({
    entries: [], totals: { sales: 0, collections: 0 },
  });
  const [products, setProducts] = useState<Product[]>([]);
  const [customer, setCustomer] = useState<PickedCustomer | null>(null);
  const [customerQuery, setCustomerQuery] = useState('');
  const [newName, setNewName] = useState<string | null>(null);
  const [productId, setProductId] = useState<number | ''>('');
  const [type, setType] = useState<'SALE' | 'PAYMENT'>('SALE');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('CASH');
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  // Synchronous re-entrancy guard for save(): a ref, not state, because two saves can
  // be triggered in the same tick (a held Ctrl+Enter, a double-click) before React has
  // re-rendered the disabled buttons -- state alone would still let the second call
  // through and double-post the sale.
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  // Set only on a 409 DUPLICATE response. The row's typed data is deliberately left
  // untouched while this is truthy -- confirming re-sends the SAME entry, cancelling
  // loses nothing. A native window.confirm() was the brief's original approach, but it
  // blocks the whole browser tab and its OK/Cancel buttons cannot be translated, so a
  // shopkeeper reading Telugu would hit English browser chrome mid-row. This inline bar
  // uses entry.duplicate / entry.confirm / entry.cancel from the bundles instead.
  const [pendingDuplicate, setPendingDuplicate] = useState<{ andNew: boolean } | null>(null);
  // Never left to reject silently: an uncaught rejection here (server down, network
  // hiccup) would otherwise vanish as an unhandled promise -- no message, blank sheet,
  // and a shopkeeper unable to tell whether the day's rows never loaded.
  const [loadError, setLoadError] = useState<'down' | 'unknown' | null>(null);
  const customerRef = useRef<HTMLInputElement | null>(null);
  const typeRef = useRef<HTMLSelectElement | null>(null);

  async function load() {
    try {
      const data = await api.get<typeof sheet>(`/api/entries?date=${date}`);
      setSheet(data);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ServerDownError ? 'down' : 'unknown');
    }
  }

  useEffect(() => { void load(); }, [date]);
  useEffect(() => {
    // The product list names the feeds and gives their bag weight (for the tons figure).
    // It is a convenience, not something the sheet must have to function, so its own
    // failure is swallowed rather than blocking the page the way a failed entries fetch does.
    api.get<Product[]>('/api/products').then(setProducts).catch(() => {});
  }, []);

  // Bags x rate, computed as you type, done through the shared paise helpers so this
  // never repeats the classic `19.99 * 100 !== 1999` float mistake. This is a DISPLAY
  // convenience only -- the server recomputes and stores its own figure; this value is
  // never posted as if it were authoritative.
  const computedAmount =
    type === 'PAYMENT'
      ? safeToPaise(form.amount)
      : multiplyPaise(safeToPaise(form.rate), Number(form.bags) || 0);
  const selected = products.find((p) => p.id === productId);
  // Tons follow from the bags and the feed's own bag weight -- shown, never typed, so
  // the two figures on a row can never disagree.
  const computedKg = selected && form.bags ? selected.bagWeightKg * Number(form.bags) : null;

  /**
   * Picking a feed selects the feed. It does NOT fill in a rate.
   *
   * This used to prefill from `product.lastRate` -- the rate the previous sale of this
   * feed happened to be charged at, to whoever bought it. That is exactly the automatic
   * pricing the shop must not have: the customer's rate is agreed per transaction, and a
   * prefilled figure is one Enter away from being posted as an agreement that never
   * happened. The rate field is now always typed by hand, every sale, every time.
   */
  function pickProduct(id: number | '') {
    setProductId(id);
  }

  function resetRow() {
    setForm(EMPTY);
    setCustomer(null);
    setCustomerQuery('');
    setNewName(null);
    setProductId('');
    setPaymentMode('CASH');
  }

  /** Money on the wire is RUPEES -- everything below posts the raw typed strings/numbers
   *  as rupees, exactly what the server's zod schema (and toPaise inside it) expects. */
  async function save(andNew: boolean, confirmDuplicate = false) {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    // `newName` is only ever set by CustomerPicker's Enter handler or a click on its
    // "create" row -- a shopkeeper who types a name and then reaches for the feed
    // dropdown WITH THE MOUSE commits neither, leaving `newName` null even though the
    // typed text is still sitting in `customerQuery`. Falling back to the live query
    // here means the keyboard and mouse paths always agree on what gets saved.
    const typedName = customer ? null : (newName ?? (customerQuery.trim() || null));
    const customerRef_ = customer
      ? { customerId: customer.id }
      : typedName
        ? { newCustomer: nameFieldForScript(typedName) }
        : {};
    const body: Record<string, unknown> =
      type === 'SALE'
        ? {
            date,
            type,
            remarks: form.remarks || undefined,
            confirmDuplicate,
            ...customerRef_,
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
            ...customerRef_,
            ...(form.invoiceNo ? { invoiceNo: form.invoiceNo } : {}),
            ...(form.amount ? { amount: Number(form.amount) } : {}),
            paymentMode,
          };

    try {
      await api.post('/api/entries', body);
      resetRow();
      setPendingDuplicate(null);
      await load();
      if (andNew) customerRef.current?.focus();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'DUPLICATE') {
        // Do NOT reset the row here: the shopkeeper's typing must survive until they
        // decide. Confirming replays this exact save with confirmDuplicate: true.
        setPendingDuplicate({ andNew });
        return;
      }
      // Never the server's raw (English-only) message on this Telugu-first screen --
      // a translated one always, same fallback pattern CustomerForm/Products/Settings
      // already use for a code this screen has no more specific handling for.
      setError(e instanceof ServerDownError ? t('common.serverDown') : t('common.saveError'));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function confirmDuplicateSave() {
    const pending = pendingDuplicate;
    if (!pending) return;
    void save(pending.andNew, true);
  }

  function cancelDuplicate() {
    setPendingDuplicate(null);
  }

  /** Enter moves to the next field; Ctrl+Enter saves and starts a new row; Esc clears. */
  function onKeyDown(e: React.KeyboardEvent<HTMLFormElement>) {
    if (e.key === 'Enter' && e.ctrlKey) {
      e.preventDefault();
      // A duplicate warning is already showing: re-running a plain save() here would
      // resend the same body without confirmDuplicate and draw a second, guaranteed 409.
      // The keyboard path must resolve the pending confirmation instead.
      if (pendingDuplicate) {
        confirmDuplicateSave();
      } else {
        void save(true);
      }
      return;
    }
    if (
      e.key === 'Enter' &&
      (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)
    ) {
      // Buttons are deliberately excluded above: Enter on the submit button must submit
      // the form natively, not get reinterpreted as "advance to the next field".
      e.preventDefault();
      const fields = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('input, select, button'));
      const next = fields[fields.indexOf(e.target) + 1];
      next?.focus();
    }
    if (e.key === 'Escape') {
      resetRow();
      setPendingDuplicate(null);
      setError(null);
    }
  }

  const columns: Column<SheetRow>[] = [
    {
      key: 'customer', header: t('entry.customer'),
      render: (r) => `${lang === 'en' ? r.customer.nameEn : r.customer.nameTe} · p.${r.customer.pageNumber}`,
    },
    { key: 'invoice', header: t('ledger.invoice'), render: (r) => r.invoiceNo ?? '' },
    {
      key: 'particulars', header: t('entry.feed'),
      render: (r) => (r.product ? `${r.product.company} ${r.product.name} ${r.product.size}` : t(`ledger.types.${r.type}`)),
    },
    { key: 'bags', header: t('ledger.bags'), align: 'right', render: (r) => r.bags ?? '' },
    { key: 'tons', header: t('ledger.tons'), align: 'right', render: (r) => formatTons(r.weightKg) },
    // The rate this row was actually sold at -- read back from the entry itself, which is
    // the only place it is ever stored.
    { key: 'rate', header: t('ledger.rate'), align: 'right', render: (r) => (r.rate ? formatINR(r.rate) : '') },
    { key: 'debit', header: t('ledger.debit'), align: 'right', render: (r) => (r.debit ? formatINR(r.debit) : '') },
    { key: 'credit', header: t('ledger.credit'), align: 'right', render: (r) => (r.credit ? formatINR(r.credit) : '') },
  ];

  return (
    <BookPage
      title={t('nav.daily')}
      subtitle={formatDate(date)}
      actions={
        <div className="flex items-center gap-3 text-sm">
          <span className="text-brand">↑ {formatINR(sheet.totals.sales)}</span>
          <span className="text-ink-soft">↓ {formatINR(sheet.totals.collections)}</span>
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
        className="mt-4 rounded-md border-2 border-brand bg-brand/5 p-3"
      >
        <div className="grid grid-cols-1 gap-2 md:grid-cols-7">
          <div className="md:col-span-2">
            <CustomerPicker
              inputRef={customerRef}
              value={customer}
              query={customerQuery}
              onQueryChange={setCustomerQuery}
              onPick={(c) => { setCustomer(c); setNewName(null); if (c) typeRef.current?.focus(); }}
              onCreate={(name) => { setNewName(name); setCustomer(null); typeRef.current?.focus(); }}
            />
            {newName && <p className="mt-1 text-sm text-brand">+ {newName}</p>}
          </div>

          <select
            ref={typeRef}
            data-testid="type"
            aria-label={t('entry.type')}
            value={type}
            onChange={(e) => setType(e.target.value as 'SALE' | 'PAYMENT')}
            className="h-11 rounded-md border border-paper-edge bg-paper px-2"
          >
            <option value="SALE">{t('ledger.types.SALE')}</option>
            <option value="PAYMENT">{t('ledger.types.PAYMENT')}</option>
          </select>

          {/* Left blank, the server issues the next number in the FL-YYYY-NNNN series. */}
          <Input
            data-testid="invoice"
            aria-label={t('ledger.invoice')} placeholder={t('ledger.invoice')}
            value={form.invoiceNo} onChange={(e) => setForm({ ...form, invoiceNo: e.target.value })}
          />

          {type === 'SALE' ? (
            <>
              <select
                data-testid="feed"
                aria-label={t('entry.feed')}
                value={productId}
                onChange={(e) => pickProduct(e.target.value ? Number(e.target.value) : '')}
                className="h-11 rounded-md border border-paper-edge bg-paper px-2"
              >
                <option value="">—</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>{`${p.company} ${p.name} ${p.size}`}</option>
                ))}
              </select>

              <Input
                data-testid="bags"
                aria-label={t('ledger.bags')} type="number" inputMode="numeric" placeholder={t('ledger.bags')}
                value={form.bags} onChange={(e) => setForm({ ...form, bags: e.target.value })}
              />
              {/* Always typed by hand, never prefilled — this is the customer's rate for
                  this sale, not a figure carried over from the feed master or a past row. */}
              <Input
                data-testid="rate"
                aria-label={t('ledger.rate')} type="number" inputMode="decimal" placeholder={t('ledger.rate')}
                value={form.rate}
                onChange={(e) => setForm({ ...form, rate: e.target.value })}
              />
            </>
          ) : (
            <>
              <Input
                data-testid="amount-input"
                aria-label={t('ledger.amount')} type="number" inputMode="decimal" placeholder={t('ledger.amount')}
                value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })}
              />
              <select
                data-testid="payment-mode"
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
          <span data-testid="amount" className="font-book text-2xl font-bold text-brand tabular-nums">
            {formatINR(computedAmount)}
          </span>
          {computedKg !== null && (
            <span data-testid="tons" className="text-sm text-ink-soft">
              {t('ledger.tons')} {formatTons(computedKg)}
            </span>
          )}
          <Input
            data-testid="remarks"
            aria-label={t('ledger.remarks')} placeholder={t('ledger.remarks')} className="max-w-xs"
            value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })}
          />

          {pendingDuplicate ? (
            <div className="ml-auto flex items-center gap-3 text-due">
              <span className="text-sm">{t('entry.duplicate')}</span>
              <Button type="button" variant="danger" size="md" onClick={confirmDuplicateSave}>
                {t('entry.confirm')}
              </Button>
              <Button type="button" variant="outline" size="md" onClick={cancelDuplicate}>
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

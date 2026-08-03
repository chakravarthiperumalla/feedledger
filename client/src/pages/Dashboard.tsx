import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipProps,
} from 'recharts';
import { api, ServerDownError } from '@/lib/api';
import { formatDate, formatINR, formatBalance } from '@/lib/format';
import { useT } from '@/i18n';
import { BookPage } from '@/components/book/BookPage';
import { DottedLeader } from '@/components/book/DottedLeader';
import { LedgerTable, type Column } from '@/components/book/LedgerTable';

/** One row of `GET /api/dashboard`'s `recent` array -- the same shape
 * LedgerPage and DailySheet already render (a ledger entry with its
 * customer and product joined in), not a bespoke summary shape. */
type RecentRow = {
  id: number;
  date: string;
  type: string;
  invoiceNo: string | null;
  bags: number | null;
  weightKg: number | null;
  rate: number | null;
  amount: number;
  debit: number;
  credit: number;
  remarks: string | null;
  voidedAt: string | null;
  customer: { id: number; nameTe: string; nameEn: string; pageNumber: number };
  product: { company: string; name: string; size: string } | null;
};

type Summary = {
  today: { sales: number; collections: number };
  outstanding: number;
  customerCount: number;
  topCustomers: { id: number; nameTe: string; nameEn: string; currentBalance: number; pageNumber: number }[];
  recent: RecentRow[];
  monthly: { month: string; sales: number; collections: number }[];
};

/** The two ways this fetch can end up without a `Summary` to show. */
type LoadError = 'down' | 'unknown';

/** One row in the chart's plot data: rupee figures for the axes/bars, plus the
 * original integer paise alongside so the tooltip can still show a properly
 * formatted rupee amount instead of the bare divided-by-100 float. */
type ChartRow = {
  month: string;
  sales: number;
  collections: number;
  salesPaise: number;
  collectionsPaise: number;
};

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-paper-edge bg-paper px-4 py-3">
      <div className="text-sm text-ink-soft">{label}</div>
      <div className="font-book text-2xl font-bold text-ink tabular-nums">{value}</div>
    </div>
  );
}

/**
 * "2026-08" -> a short, translated label a shopkeeper can actually read as a
 * month, e.g. "Aug-26" / "ఆగ-26". The brief's `m.month.slice(5)` produced a bare
 * "08", which is just a number with no month context in either script. Joined
 * with a hyphen rather than a space on purpose: recharts wraps a space-separated
 * axis tick onto two lines whenever it estimates the label won't fit (which it
 * does conservatively without a real canvas to measure text with) -- a single
 * unbroken token stays on one line at any chart width.
 */
function monthLabel(month: string, t: (key: string) => string): string {
  const [year, mm] = month.split('-');
  return `${t(`dashboard.months.${mm}`)}-${year.slice(2)}`;
}

/** Renders properly formatted rupees in the tooltip, never the raw /100 float
 * recharts would otherwise plot straight from the chart's axis data. */
function ChartTooltip({ active, payload, label }: TooltipProps<number, string>) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-md border border-paper-edge bg-paper px-3 py-2 text-sm shadow-lg">
      <div className="mb-1 font-semibold text-ink">{label}</div>
      {payload.map((p) => {
        const row = p.payload as ChartRow;
        const paise = p.dataKey === 'collections' ? row.collectionsPaise : row.salesPaise;
        return (
          <div key={String(p.dataKey)} style={{ color: p.color }} className="tabular-nums">
            {p.name}: {formatINR(paise)}
          </div>
        );
      })}
    </div>
  );
}

export function Dashboard() {
  const { t, lang } = useT();
  const navigate = useNavigate();
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState<LoadError | null>(null);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    api.get<Summary>('/api/dashboard').then(
      (d) => {
        if (!cancelled) setData(d);
      },
      (err) => {
        if (cancelled) return;
        // Same distinction every other page makes: the local service being down is a
        // different, more actionable message than a generic load failure.
        setError(err instanceof ServerDownError ? 'down' : 'unknown');
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) {
    const message = error === 'down' ? t('common.serverDown') : t('common.loadError');
    return (
      <div className="rounded-lg border border-paper-edge bg-paper p-6 text-center font-book text-ink-soft shadow-sm">
        {message}
      </div>
    );
  }

  if (!data) return <p className="font-book text-ink-soft">{t('common.loading')}</p>;

  // The server's "highest balances" list is simply the top 5 customers ordered by
  // balance, not filtered to debtors only -- a shop with fewer than 5 customers in
  // debt will have a zero- or negative-balance (credit / advance) customer show up
  // here too. Same shared rule LedgerPage, IndexLadder, CustomerPicker and
  // GlobalSearch all render a balance through: a bare "-₹400.00" reads like a typo,
  // so a credit balance gets the absolute figure plus an explicit tag instead of a
  // naked minus sign.
  const renderBalance = (paise: number): string => formatBalance(paise, t('ledger.credit'));

  const chart: ChartRow[] = data.monthly.map((m) => ({
    month: monthLabel(m.month, t),
    sales: m.sales / 100,
    collections: m.collections / 100,
    salesPaise: m.sales,
    collectionsPaise: m.collections,
  }));

  // Same particulars fallback LedgerPage and DailySheet already use: a row with
  // no product (e.g. a PAYMENT) falls back to its translated transaction type.
  const particulars = (r: RecentRow) =>
    r.product ? `${r.product.company} ${r.product.name} ${r.product.size}` : t(`ledger.types.${r.type}`);

  const recentColumns: Column<RecentRow>[] = [
    { key: 'date', header: t('ledger.date'), render: (r) => formatDate(r.date) },
    {
      key: 'customer',
      header: t('entry.customer'),
      render: (r) => (
        // A `<button>` here, not the whole `<tr>`, for the same reason the
        // top-customers panel below uses `DottedLeader`'s onClick rather than
        // wrapping the row in a `<Link>`: LedgerTable renders a real `<table>`
        // with no per-row click hook of its own (and it is out of scope to add
        // one here), so the customer's name is the one interactive element a
        // shopkeeper activates to open that customer's ledger.
        <button
          type="button"
          onClick={() => navigate(`/ledger/${r.customer.id}`)}
          className="text-left font-semibold text-ink hover:underline focus-visible:outline-2 focus-visible:outline-brand"
        >
          {lang === 'en' ? r.customer.nameEn : r.customer.nameTe}
        </button>
      ),
    },
    { key: 'particulars', header: t('ledger.particulars'), render: particulars },
    { key: 'debit', header: t('ledger.debit'), align: 'right', render: (r) => (r.debit ? formatINR(r.debit) : '') },
    { key: 'credit', header: t('ledger.credit'), align: 'right', render: (r) => (r.credit ? formatINR(r.credit) : '') },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={t('dashboard.todaySales')} value={formatINR(data.today.sales)} />
        <Stat label={t('dashboard.todayCollection')} value={formatINR(data.today.collections)} />
        <Stat label={t('dashboard.outstanding')} value={formatINR(data.outstanding)} />
        <Stat label={t('dashboard.customers')} value={String(data.customerCount)} />
      </div>

      <BookPage title={t('dashboard.recent')}>
        <LedgerTable
          columns={recentColumns}
          rows={data.recent}
          empty={t('dashboard.noRecent')}
          voidedLabel={t('ledger.voided')}
        />
      </BookPage>

      <BookPage title={t('dashboard.monthlySales')}>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chart}>
              <CartesianGrid strokeDasharray="3 3" stroke="#ddd3b8" />
              <XAxis dataKey="month" />
              <YAxis width={70} />
              <Tooltip content={<ChartTooltip />} />
              <Bar dataKey="sales" name={t('dashboard.monthlySales')} fill="#0f7a4d" />
              <Bar dataKey="collections" name={t('dashboard.monthlyCollections')} fill="#b3a883" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </BookPage>

      <BookPage title={t('dashboard.top')}>
        {data.topCustomers.length === 0 ? (
          // First day of a fresh install: no customers exist yet. An empty list here
          // would look like the page failed to load rather than like an honest "there
          // is nothing here yet" -- match the same treatment IndexLadder gives an
          // empty book.
          <p className="py-6 text-center text-ink-soft">{t('dashboard.noTop')}</p>
        ) : (
          data.topCustomers.map((c) => (
            // A `<Link>` wrapping a clickable `DottedLeader` would nest a real <button>
            // inside an <a> (invalid HTML, and two competing interactive targets for a
            // keyboard/screen-reader user). Every other list page in this app (see
            // IndexLadder) instead gives `DottedLeader` the `onClick` directly and
            // navigates programmatically -- one interactive element, kept consistent.
            //
            // The balance and page number share ONE span (`right`), not the usual
            // separate `right`/`meta` split IndexLadder uses: a customer's individual
            // balance can easily equal the shop's total `outstanding` figure shown
            // above (trivially so when only one customer is in debt -- not a rare
            // fixture coincidence but the everyday case for a small shop). An isolated
            // span holding only `formatINR(c.currentBalance)` would then be
            // byte-identical to the Outstanding stat's own isolated value -- the same
            // duplicate-text trap the ledger's closing-balance line already had to
            // avoid (see LedgerPage). Combining them into one text run sidesteps it.
            <DottedLeader
              key={c.id}
              left={lang === 'en' ? c.nameEn : c.nameTe}
              right={`${renderBalance(c.currentBalance)} · p.${c.pageNumber}`}
              onClick={() => navigate(`/ledger/${c.id}`)}
            />
          ))
        )}
      </BookPage>
    </div>
  );
}

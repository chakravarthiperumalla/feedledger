import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { I18nProvider } from '@/i18n';
import te from '@/i18n/te.json';
import en from '@/i18n/en.json';
import { Dashboard } from './Dashboard';

const payload = {
  today: { sales: 600000, collections: 200000 },
  outstanding: 400000,
  customerCount: 2,
  topCustomers: [{ id: 1, nameTe: 'కిరణ్', nameEn: 'Kiran', currentBalance: 400000, pageNumber: 1 }],
  recent: [],
  monthly: [{ month: '2026-08', sales: 600000, collections: 200000 }],
};

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 })));
});

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <I18nProvider>
        <Routes>
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/ledger/:id" element={<div>ledger page</div>} />
        </Routes>
      </I18nProvider>
    </MemoryRouter>,
  );
}

describe('Dashboard', () => {
  it('shows the four headline numbers', async () => {
    render(<MemoryRouter><I18nProvider><Dashboard /></I18nProvider></MemoryRouter>);
    expect(await screen.findByText('₹6,000.00')).toBeInTheDocument();
    expect(screen.getByText('₹2,000.00')).toBeInTheDocument();
    expect(screen.getByText('₹4,000.00')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('lists the customers who owe the most', async () => {
    render(<MemoryRouter><I18nProvider><Dashboard /></I18nProvider></MemoryRouter>);
    expect(await screen.findByText('కిరణ్')).toBeInTheDocument();
  });

  it('shows a loading message while the fetch is in flight', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    renderPage();
    expect(screen.getByText(te.common.loading)).toBeInTheDocument();
  });

  it('shows a server-down message instead of a blank page when the service is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('fetch failed');
    }));
    renderPage();
    expect(await screen.findByText(te.common.serverDown)).toBeInTheDocument();
  });

  it('opens the customer ledger when a top-balance name is activated, via a real button (not nested inside an anchor)', async () => {
    renderPage();
    const entry = await screen.findByRole('button', { name: /కిరణ్/ });
    // A <button> nested inside a <Link>'s <a> would be invalid HTML; this must be
    // a single interactive element, not two nested ones.
    expect(entry.closest('a')).toBeNull();
    await userEvent.click(entry);
    expect(await screen.findByText('ledger page')).toBeInTheDocument();
  });

  it('does not look broken on the first day of a fresh install: zero figures, no customers, no chart data', async () => {
    const freshPayload = {
      today: { sales: 0, collections: 0 },
      outstanding: 0,
      customerCount: 0,
      topCustomers: [],
      recent: [],
      monthly: Array.from({ length: 12 }, (_, i) => ({
        month: `2026-${String(i + 1).padStart(2, '0')}`,
        sales: 0,
        collections: 0,
      })),
    };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(freshPayload), { status: 200 })));
    renderPage();

    expect(await screen.findAllByText('₹0.00')).not.toHaveLength(0);
    expect(screen.getByText('0')).toBeInTheDocument();
    expect(screen.getByText(te.dashboard.noTop)).toBeInTheDocument();
    // te/en bundles must stay structurally parallel for the new keys.
    expect(en.dashboard.noTop).toBeTruthy();
  });

  it('labels a customer in credit with a tag instead of a bare minus sign in the highest-balances list', async () => {
    // The server's top-5 list is not filtered to debtors only -- a shop with fewer
    // debtors than 5 will show a credit (advance-paid) customer here too.
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      ...payload,
      topCustomers: [{ id: 2, nameTe: 'లత', nameEn: 'Latha', currentBalance: -50000, pageNumber: 4 }],
    }), { status: 200 })));
    renderPage();
    expect(await screen.findByText('లత')).toBeInTheDocument();
    expect(screen.getByText(`₹500.00 (${te.ledger.credit})`, { exact: false })).toBeInTheDocument();
    expect(screen.queryByText(/^-₹/)).not.toBeInTheDocument();
  });

  it('labels chart months so a shopkeeper can read them, not a bare two-digit number', async () => {
    renderPage();
    // The brief's `m.month.slice(5)` would render a bare "08"; the fix must show
    // a real, translated month abbreviation instead. The chart mounts in a second
    // render pass once <ResponsiveContainer> measures its box, so this needs its
    // own `findByText` rather than a synchronous `getByText` right after the
    // headline numbers appear.
    expect(await screen.findByText(`${te.dashboard.months['08']}-26`)).toBeInTheDocument();
    expect(screen.queryByText('08')).not.toBeInTheDocument();
  });

  it('shows recent entries with the customer name and a properly formatted amount, and keeps a voided recent row available to assistive tech', async () => {
    const recentPayload = {
      ...payload,
      recent: [
        {
          id: 101,
          date: '2026-08-02',
          type: 'SALE',
          invoiceNo: 'INV-9',
          bags: 2,
          weightKg: 100,
          rate: 175000,
          amount: 350000,
          debit: 350000,
          credit: 0,
          remarks: null,
          voidedAt: null,
          customer: { id: 3, nameTe: 'రాము', nameEn: 'Ramu', pageNumber: 7 },
          product: { company: 'ABC', name: 'Feed X', size: '50kg' },
        },
        {
          id: 102,
          date: '2026-08-01',
          type: 'PAYMENT',
          invoiceNo: null,
          bags: null,
          weightKg: null,
          rate: null,
          amount: 125000,
          debit: 0,
          credit: 125000,
          remarks: null,
          voidedAt: '2026-08-01T10:00:00.000Z',
          customer: { id: 4, nameTe: 'సీత', nameEn: 'Sita', pageNumber: 9 },
          product: null,
        },
      ],
    };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(recentPayload), { status: 200 })));
    renderPage();

    expect(await screen.findByText('రాము')).toBeInTheDocument();
    expect(screen.getByText('₹3,500.00')).toBeInTheDocument();

    // The second recent row is voided: strikethrough alone is a visual-only cue,
    // so LedgerTable's sr-only announcement must still reach assistive tech here,
    // same as every other table in the app.
    expect(screen.getByText(te.ledger.voided)).toBeInTheDocument();
    const voidedRow = screen.getByText('సీత').closest('tr')!;
    expect(voidedRow.className).toMatch(/line-through/);
  });

  it('opens the customer ledger when a recent entry is activated', async () => {
    const recentPayload = {
      ...payload,
      recent: [
        {
          id: 101,
          date: '2026-08-02',
          type: 'SALE',
          invoiceNo: 'INV-9',
          bags: 2,
          weightKg: 100,
          rate: 175000,
          amount: 350000,
          debit: 350000,
          credit: 0,
          remarks: null,
          voidedAt: null,
          customer: { id: 3, nameTe: 'రాము', nameEn: 'Ramu', pageNumber: 7 },
          product: { company: 'ABC', name: 'Feed X', size: '50kg' },
        },
      ],
    };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(recentPayload), { status: 200 })));
    renderPage();

    const entry = await screen.findByRole('button', { name: /రాము/ });
    expect(entry.closest('a')).toBeNull();
    await userEvent.click(entry);
    expect(await screen.findByText('ledger page')).toBeInTheDocument();
  });

  it('does not look broken with no recent entries on a fresh install', async () => {
    const freshPayload = { ...payload, recent: [] };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(freshPayload), { status: 200 })));
    renderPage();
    expect(await screen.findByText(te.dashboard.noRecent)).toBeInTheDocument();
    expect(en.dashboard.noRecent).toBeTruthy();
  });
});

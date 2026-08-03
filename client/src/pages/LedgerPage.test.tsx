import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { I18nProvider } from '@/i18n';
import te from '@/i18n/te.json';
import { LedgerPage } from './LedgerPage';

const payload = {
  customer: { id: 1, nameTe: 'కిరణ్', nameEn: 'Kiran', pageNumber: 18, village: 'Bhimavaram' },
  openingBalance: 100000,
  closingBalance: 400000,
  rows: [
    {
      id: 1, date: '2026-08-02', type: 'SALE', invoiceNo: 'FL-2026-0001',
      bags: 40, weightKg: 1000, rate: 142000, amount: 5680000,
      debit: 5680000, credit: 0, runningBalance: 600000, remarks: null,
      voidedAt: null, reversalOfId: null, product: { company: 'CP', name: 'Grower', size: '3mm' },
    },
    {
      id: 2, date: '2026-08-03', type: 'PAYMENT', invoiceNo: null,
      bags: null, weightKg: null, rate: null, amount: 200000,
      debit: 0, credit: 200000, runningBalance: 400000, remarks: 'UPI',
      voidedAt: null, reversalOfId: null, product: null,
    },
  ],
};

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <I18nProvider>
        <Routes><Route path="/ledger/:id" element={<LedgerPage />} /></Routes>
      </I18nProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 })));
});

describe('LedgerPage', () => {
  it('shows the customer heading, page number and closing balance', async () => {
    renderAt('/ledger/1');
    expect(await screen.findByRole('heading', { name: 'కిరణ్' })).toBeInTheDocument();
    expect(screen.getByText('18')).toBeInTheDocument();
    expect(screen.getByText('₹4,000.00')).toBeInTheDocument();
  });

  it('shows a running balance on every row and tons from kg', async () => {
    renderAt('/ledger/1');
    expect(await screen.findByText('₹6,000.00')).toBeInTheDocument(); // row 1 running balance
    expect(screen.getByText('1.000')).toBeInTheDocument();            // 1000 kg -> tons
    expect(screen.getByText('CP Grower 3mm')).toBeInTheDocument();
  });

  it('shows a loading message while the fetch is in flight', () => {
    // A fetch that never resolves during this assertion — simulates the in-flight window.
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    renderAt('/ledger/1');
    expect(screen.getByText('లోడ్ అవుతోంది…')).toBeInTheDocument();
  });

  it('shows a not-found message instead of a blank page when the customer id does not exist', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ error: 'Customer not found', code: 'NOT_FOUND' }),
      { status: 404 },
    )));
    renderAt('/ledger/999');
    expect(await screen.findByText('ఈ కస్టమర్ కనబడలేదు.')).toBeInTheDocument();
    // Must not crash or render an empty screen: some text is on the page.
    expect(document.body.textContent?.length).toBeGreaterThan(0);
  });

  it('shows a remarks column so a remark is never silently dropped', async () => {
    renderAt('/ledger/1');
    expect(await screen.findByText('UPI')).toBeInTheDocument();
    expect(screen.getByText('గమనికలు')).toBeInTheDocument(); // "Remarks" column header
  });

  it('links to the edit-customer form from the ledger page -- the natural place to fix or fill in their details', async () => {
    renderAt('/ledger/1');
    const link = await screen.findByRole('link', { name: 'సవరించు' });
    expect(link).toHaveAttribute('href', '/customers/1/edit');
  });

  it('labels a negative (credit / advance) balance instead of showing a bare minus sign', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      ...payload,
      closingBalance: -400000,
      rows: [{ ...payload.rows[1], runningBalance: -400000 }],
    }), { status: 200 })));
    renderAt('/ledger/1');
    // The amount itself renders as a positive figure, disambiguated by a credit tag —
    // never a bare "-₹4,000.00" that a shopkeeper could misread as a typo.
    expect(await screen.findAllByText('₹4,000.00')).not.toHaveLength(0);
    expect(screen.queryByText(/^-₹/)).not.toBeInTheDocument();
    expect(screen.getAllByText('(జమ)').length).toBeGreaterThan(0);
  });
});

describe('LedgerPage voiding an entry', () => {
  it('offers a void action on an eligible row, asks for confirmation inline, then voids and refreshes the ledger', async () => {
    let voided = false;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/void')) {
        voided = true;
        return new Response(
          JSON.stringify({ original: { ...payload.rows[0], voidedAt: '2026-08-04T00:00:00.000Z' }, reversal: { id: 3 } }),
          { status: 200 },
        );
      }
      if (voided) {
        return new Response(JSON.stringify({
          ...payload,
          closingBalance: -5280000,
          rows: [
            { ...payload.rows[0], voidedAt: '2026-08-04T00:00:00.000Z' },
            payload.rows[1],
            {
              id: 3, date: '2026-08-04', type: 'ADJUSTMENT', invoiceNo: null,
              bags: null, weightKg: null, rate: null, amount: 5680000,
              debit: 0, credit: 5680000, runningBalance: -5280000, remarks: 'Reversal of FL-2026-0001',
              voidedAt: null, reversalOfId: 1, product: null,
            },
          ],
        }), { status: 200 });
      }
      return new Response(JSON.stringify(payload), { status: 200 });
    }));

    renderAt('/ledger/1');
    await screen.findByText('FL-2026-0001');

    await userEvent.click(screen.getByTestId('void-1'));
    expect(await screen.findByText(te.entry.voidConfirm)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: te.entry.confirm }));

    await waitFor(() => expect(voided).toBe(true));
    // Refreshed: the reversal row is now visible alongside the still-visible original.
    expect(await screen.findByText('Reversal of FL-2026-0001')).toBeInTheDocument();
    expect(screen.getByText('FL-2026-0001')).toBeInTheDocument();
  });

  it('lets the shopkeeper cancel the void confirmation without calling the endpoint', async () => {
    const postSpy = vi.fn();
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/void')) { postSpy(); return new Response('{}', { status: 200 }); }
      return new Response(JSON.stringify(payload), { status: 200 });
    }));

    renderAt('/ledger/1');
    await screen.findByText('FL-2026-0001');

    await userEvent.click(screen.getByTestId('void-1'));
    await screen.findByText(te.entry.voidConfirm);
    await userEvent.click(screen.getByRole('button', { name: te.entry.cancel }));

    expect(screen.queryByText(te.entry.voidConfirm)).not.toBeInTheDocument();
    expect(postSpy).not.toHaveBeenCalled();
  });

  it('does not offer a void action on an already-voided row or a reversal row', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      ...payload,
      rows: [
        { ...payload.rows[0], voidedAt: '2026-08-04T00:00:00.000Z' },
        {
          id: 3, date: '2026-08-04', type: 'ADJUSTMENT', invoiceNo: null,
          bags: null, weightKg: null, rate: null, amount: 5680000,
          debit: 0, credit: 5680000, runningBalance: -5280000, remarks: 'Reversal of FL-2026-0001',
          voidedAt: null, reversalOfId: 1, product: null,
        },
      ],
    }), { status: 200 })));

    renderAt('/ledger/1');
    await screen.findByText('FL-2026-0001');

    expect(screen.queryByTestId('void-1')).not.toBeInTheDocument();
    expect(screen.queryByTestId('void-3')).not.toBeInTheDocument();
  });
});

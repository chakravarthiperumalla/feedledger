import { describe, it, expect, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { I18nProvider } from '@/i18n';
import te from '@/i18n/te.json';
import { GlobalSearch } from './GlobalSearch';

const results = {
  customers: [{ id: 1, nameTe: 'కిరణ్', nameEn: 'Kiran', pageNumber: 1, currentBalance: 400000 }],
  entries: [{ id: 9, date: '2026-08-02', invoiceNo: 'FL-2026-0009', amount: 150000, customerId: 1 }],
};

/** Dispatches a genuine KeyboardEvent (not a mocked handler call) so the guard
 * against hijacking "/" while typing is proven against real event routing,
 * not just against a stubbed function. Wrapped in `act` because this bypasses
 * Testing Library's own (act-wrapped) event helpers entirely. */
function pressKey(target: EventTarget, key: string) {
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  });
}

function renderApp() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <I18nProvider>
        <div>
          <input aria-label="a plain field elsewhere on the page" />
          <GlobalSearch />
        </div>
        <Routes>
          <Route path="/" element={null} />
          <Route path="/ledger/:id" element={<div>ledger page</div>} />
        </Routes>
      </I18nProvider>
    </MemoryRouter>,
  );
}

describe('GlobalSearch', () => {
  it('does not open while the user is typing "/" into a text field elsewhere on the page', async () => {
    renderApp();
    const field = screen.getByLabelText('a plain field elsewhere on the page');
    await userEvent.click(field);
    // A remark containing a slash, e.g. an invoice-style note -- must not throw the
    // dialog over the shopkeeper mid-keystroke.
    await userEvent.type(field, 'FL-2026/09');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(field).toHaveValue('FL-2026/09');
  });

  it('opens as an accessible dialog when "/" is pressed outside any text field', () => {
    renderApp();
    pressKey(document.body, '/');
    expect(screen.getByRole('dialog', { name: te.search.title })).toBeInTheDocument();
  });

  it('moves focus into the search field the moment it opens', () => {
    renderApp();
    pressKey(document.body, '/');
    expect(document.activeElement).toBe(screen.getByTestId('global-search'));
  });

  it('is dismissible by keyboard: Escape closes it', () => {
    renderApp();
    pressKey(document.body, '/');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    pressKey(document.body, 'Escape');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('finds a matching customer and opens their ledger on click', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(results), { status: 200 })));
    renderApp();
    pressKey(document.body, '/');
    await userEvent.type(screen.getByTestId('global-search'), 'Kiran');

    const match = await screen.findByText(/కిరణ్/);
    // Formatted rupees, never a bare paise figure like "400000".
    expect(screen.getByText('₹4,000.00')).toBeInTheDocument();

    await userEvent.click(match);
    expect(await screen.findByText('ledger page')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('finds a matching entry and shows its amount as formatted rupees, not raw paise', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(results), { status: 200 })));
    renderApp();
    pressKey(document.body, '/');
    await userEvent.type(screen.getByTestId('global-search'), 'FL-2026-0009');

    expect(await screen.findByText('FL-2026-0009')).toBeInTheDocument();
    expect(screen.getByText('₹1,500.00')).toBeInTheDocument();
    expect(screen.queryByText('150000')).not.toBeInTheDocument();
  });

  it('labels a customer in credit with a tag instead of a bare minus sign, like the ledger and dashboard pages do', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      customers: [{ id: 2, nameTe: 'లత', nameEn: 'Latha', pageNumber: 4, currentBalance: -190000 }],
      entries: [],
    }), { status: 200 })));
    renderApp();
    pressKey(document.body, '/');
    await userEvent.type(screen.getByTestId('global-search'), 'Latha');

    expect(await screen.findByText(/లత/)).toBeInTheDocument();
    expect(screen.getByText(`₹1,900.00 (${te.ledger.credit})`)).toBeInTheDocument();
    expect(screen.queryByText(/^-₹/)).not.toBeInTheDocument();
  });

  it('shows a translated "no matches" message instead of an empty silent list', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ customers: [], entries: [] }),
      { status: 200 },
    )));
    renderApp();
    pressKey(document.body, '/');
    await userEvent.type(screen.getByTestId('global-search'), 'nobody');

    expect(await screen.findByText(te.search.noResults)).toBeInTheDocument();
  });
});

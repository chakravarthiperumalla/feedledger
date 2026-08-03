import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { I18nProvider } from '@/i18n';
import te from '@/i18n/te.json';
import en from '@/i18n/en.json';
import { IndexLadder } from './IndexLadder';

const payload = {
  script: 'te',
  sections: [
    {
      section: 'క',
      customers: [
        { id: 1, nameTe: 'కమల', nameEn: 'Kamala', pageNumber: 3, currentBalance: 190000, village: 'X' },
        { id: 2, nameTe: 'కిరణ్', nameEn: 'Kiran', pageNumber: 18, currentBalance: 0, village: 'Y' },
      ],
    },
    { section: 'ఖ', customers: [] },
  ],
};

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 })));
});

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/index']}>
      <I18nProvider>
        <Routes>
          <Route path="/index" element={<IndexLadder />} />
          <Route path="/ledger/:id" element={<div>ledger page</div>} />
        </Routes>
      </I18nProvider>
    </MemoryRouter>,
  );
}

describe('IndexLadder', () => {
  it('lists customers under their section with balance and page number', async () => {
    renderPage();
    expect(await screen.findByText('కమల')).toBeInTheDocument();
    expect(screen.getByText('p.18')).toBeInTheDocument();
    expect(screen.getByText('₹1,900.00')).toBeInTheDocument();
  });

  it('opens the ledger when a name is clicked', async () => {
    renderPage();
    await userEvent.click(await screen.findByText('కిరణ్'));
    expect(await screen.findByText('ledger page')).toBeInTheDocument();
  });

  it('hides empty sections from the list but keeps them in the letter rail', async () => {
    renderPage();
    await screen.findByText('కమల');
    expect(screen.getByRole('button', { name: 'ఖ' })).toBeDisabled();
  });

  it('does not go blank when switching script leaves the active letter without a match', async () => {
    // The Telugu ladder's active letter ('క') has no counterpart at all in the
    // English ladder below. If the component kept the stale `active` value across
    // the script switch, `shown` would filter down to nothing and the page would
    // render blank instead of falling back to a real English section.
    const enPayload = {
      script: 'en',
      sections: [
        { section: 'A', customers: [] },
        {
          section: 'K',
          customers: [
            { id: 1, nameTe: 'కమల', nameEn: 'Kamala', pageNumber: 3, currentBalance: 190000, village: 'X' },
          ],
        },
      ],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const body = url.includes('script=en') ? enPayload : payload;
        return new Response(JSON.stringify(body), { status: 200 });
      }),
    );

    renderPage();
    expect(await screen.findByText('కమల')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'English' }));

    expect(await screen.findByText('Kamala')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'K' })).toBeInTheDocument();
  });

  it('shows a helpful empty state on the first day, when there are no customers at all', async () => {
    const emptyPayload = {
      script: 'te',
      sections: [
        { section: 'అ', customers: [] },
        { section: 'ఆ', customers: [] },
      ],
    };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(emptyPayload), { status: 200 })));

    renderPage();

    expect(await screen.findByText(te.index.empty)).toBeInTheDocument();
    // Every letter is still present in the rail, and every one of them is disabled —
    // there is nothing to page through yet, but the rail itself is not hidden.
    expect(screen.getByRole('button', { name: 'అ' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'ఆ' })).toBeDisabled();
    // te/en bundles must stay structurally parallel.
    expect(en.index.empty).toBeTruthy();
  });

  it('shows a server-down message instead of a blank rail when the service is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('fetch failed');
    }));
    renderPage();
    expect(await screen.findByText(te.common.serverDown)).toBeInTheDocument();
  });

  it('shows a generic load-error message instead of a blank rail on a non-network failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'boom' }), { status: 500 })));
    renderPage();
    expect(await screen.findByText(te.common.loadError)).toBeInTheDocument();
  });

  it('labels a customer in credit with a tag instead of a bare minus sign, like the ledger and dashboard pages do', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      script: 'te',
      sections: [
        { section: 'ల', customers: [{ id: 3, nameTe: 'లత', nameEn: 'Latha', pageNumber: 4, currentBalance: -190000, village: 'X' }] },
      ],
    }), { status: 200 })));
    renderPage();
    expect(await screen.findByText('లత')).toBeInTheDocument();
    expect(screen.getByText(`₹1,900.00 (${te.ledger.credit})`)).toBeInTheDocument();
    expect(screen.queryByText(/^-₹/)).not.toBeInTheDocument();
  });
});

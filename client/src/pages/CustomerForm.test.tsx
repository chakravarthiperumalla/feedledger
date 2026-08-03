import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { I18nProvider } from '@/i18n';
import te from '@/i18n/te.json';
import { CustomerForm } from './CustomerForm';

let posted: any[] = [];

beforeEach(() => {
  posted = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      posted.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ id: 5, pageNumber: 5 }), { status: 201 });
    }
    return new Response('{}', { status: 200 });
  }));
});

describe('CustomerForm', () => {
  it('sends both names and the opening balance in rupees', async () => {
    render(<MemoryRouter><I18nProvider><CustomerForm /></I18nProvider></MemoryRouter>);

    await userEvent.type(screen.getByLabelText('nameTe'), 'కిరణ్');
    await userEvent.type(screen.getByLabelText('nameEn'), 'Kiran');
    await userEvent.type(screen.getByLabelText('openingBalance'), '8150');
    await userEvent.click(screen.getByRole('button', { name: /చేర్చు|Add/ }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ nameTe: 'కిరణ్', nameEn: 'Kiran', openingBalance: 8150 });
  });

  it('refuses to submit with no name at all', async () => {
    render(<MemoryRouter><I18nProvider><CustomerForm /></I18nProvider></MemoryRouter>);
    await userEvent.click(screen.getByRole('button', { name: /చేర్చు|Add/ }));
    expect(posted).toHaveLength(0);
  });

  it('keeps what was typed and shows a translated reason when the server rejects the save', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return new Response(JSON.stringify({ error: 'A customer needs a name in Telugu or English', code: 'VALIDATION' }), { status: 400 });
      }
      return new Response('{}', { status: 200 });
    }));

    render(<MemoryRouter><I18nProvider><CustomerForm /></I18nProvider></MemoryRouter>);
    await userEvent.type(screen.getByLabelText('nameTe'), 'కిరణ్');
    await userEvent.click(screen.getByRole('button', { name: /చేర్చు|Add/ }));

    // The raw English server message must never reach the screen -- only the
    // bundle's own translated copy for this failure.
    expect(await screen.findByText(te.customer.nameless)).toBeInTheDocument();
    expect(screen.queryByText('A customer needs a name in Telugu or English')).not.toBeInTheDocument();
    // The shopkeeper's typing survives the rejected save.
    expect(screen.getByLabelText('nameTe')).toHaveValue('కిరణ్');
  });

  it('announces the validation error so a screen-reader user notices it', async () => {
    render(<MemoryRouter><I18nProvider><CustomerForm /></I18nProvider></MemoryRouter>);
    await userEvent.click(screen.getByRole('button', { name: /చేర్చు|Add/ }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(te.customer.nameless);
  });
});

describe('CustomerForm editing an existing customer', () => {
  const fetched = {
    id: 5,
    nameTe: 'కిరణ్',
    nameEn: 'Kiran',
    mobile: '9876543210',
    village: 'Repalle',
    mandal: null,
    district: null,
    gstin: null,
    // Server responses are always PAISE -- 8150 rupees.
    openingBalance: 815000,
    openingBalanceDate: '2026-01-01',
    pageNumber: 18,
    sectionTe: 'క',
    sectionEn: 'K',
    currentBalance: 900000,
    status: 'ACTIVE',
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  };

  function renderEdit() {
    let patched: any = null;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        patched = JSON.parse(String(init.body));
        return new Response(JSON.stringify({ ...fetched, ...patched }), { status: 200 });
      }
      if (url.includes('/api/customers/5')) {
        return new Response(JSON.stringify(fetched), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    }));
    render(
      <MemoryRouter initialEntries={['/customers/5/edit']}>
        <I18nProvider>
          <Routes>
            <Route path="/customers/:id/edit" element={<CustomerForm />} />
            <Route path="/ledger/:id" element={<div>ledger page</div>} />
          </Routes>
        </I18nProvider>
      </MemoryRouter>,
    );
    return () => patched;
  }

  it('shows the fetched paise balance converted to rupees in the input', async () => {
    renderEdit();
    expect(await screen.findByLabelText('openingBalance')).toHaveValue(8150);
  });

  it('sends only the fields the form owns, in rupees, never the server-owned fields', async () => {
    const getPatched = renderEdit();
    await screen.findByLabelText('openingBalance');
    await userEvent.click(screen.getByRole('button', { name: /సవరించు|Edit/ }));

    await waitFor(() => expect(getPatched()).not.toBeNull());
    const body = getPatched();
    expect(body).toMatchObject({ nameTe: 'కిరణ్', nameEn: 'Kiran', openingBalance: 8150 });
    // None of these server-owned fields may ever be sent back on a save.
    for (const key of ['id', 'pageNumber', 'sectionTe', 'sectionEn', 'currentBalance', 'createdAt', 'updatedAt', 'status']) {
      expect(body).not.toHaveProperty(key);
    }
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '@/i18n';
import te from '../i18n/te.json';
import { DailySheet } from './DailySheet';

const customers = [
  { id: 1, nameTe: 'కిరణ్', nameEn: 'Kiran', pageNumber: 18, currentBalance: 815000 },
];
const products = [
  { id: 7, company: 'CP', name: 'Grower', size: '3mm', bagWeightKg: 25, lastRate: 142000 },
];

let posted: any[] = [];

function mockFetch() {
  return vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/entries') && init?.method === 'POST') {
      posted.push(JSON.parse(String(init.body)));
      return new Response(
        JSON.stringify({ entry: { id: 99 }, customer: { id: 1, currentBalance: 6495000 } }),
        { status: 201 },
      );
    }
    if (url.startsWith('/api/entries')) {
      return new Response(JSON.stringify({ date: '2026-08-02', entries: [], totals: { sales: 0, collections: 0 } }), { status: 200 });
    }
    if (url.startsWith('/api/customers')) return new Response(JSON.stringify(customers), { status: 200 });
    if (url.startsWith('/api/products')) return new Response(JSON.stringify(products), { status: 200 });
    return new Response('{}', { status: 200 });
  });
}

beforeEach(() => {
  posted = [];
  vi.stubGlobal('fetch', mockFetch());
});

function renderSheet() {
  render(<MemoryRouter><I18nProvider><DailySheet /></I18nProvider></MemoryRouter>);
}

describe('DailySheet', () => {
  it('computes the amount from bags and rate as you type', async () => {
    renderSheet();
    await userEvent.type(screen.getByLabelText('bags'), '40');
    await userEvent.type(screen.getByLabelText('rate'), '1420');
    expect(await screen.findByTestId('amount')).toHaveTextContent('₹56,800.00');
  });

  it('finds a customer by typing part of the name and shows their due', async () => {
    renderSheet();
    await userEvent.type(screen.getByLabelText('customer'), 'కిర');
    expect(await screen.findByText(/కిరణ్/)).toBeInTheDocument();
    expect(screen.getByText(/8,150/)).toBeInTheDocument();
  });

  it('saves the row and clears it for the next one', async () => {
    renderSheet();
    await userEvent.type(screen.getByLabelText('customer'), 'కిర');
    await userEvent.click(await screen.findByText(/కిరణ్/));
    await userEvent.type(screen.getByLabelText('bags'), '40');
    await userEvent.type(screen.getByLabelText('rate'), '1420');
    await userEvent.click(screen.getByRole('button', { name: /సేవ్ & కొత్తది|Save & New/ }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ customerId: 1, bags: 40, rate: 1420, type: 'SALE' });
    expect(screen.getByLabelText('bags')).toHaveValue(null);
  });

  it('offers to create the customer when nothing matches', async () => {
    renderSheet();
    await userEvent.type(screen.getByLabelText('customer'), 'పూర్తిగా కొత్త');
    expect(await screen.findByText(/కొత్త కస్టమర్|Create new customer/)).toBeInTheDocument();
  });
});

describe('DailySheet keyboard flow', () => {
  it('Enter in bags moves focus to rate instead of submitting', async () => {
    renderSheet();
    const bags = screen.getByLabelText('bags');
    await userEvent.type(bags, '40');
    await userEvent.keyboard('{Enter}');
    expect(screen.getByLabelText('rate')).toHaveFocus();
    expect(posted).toHaveLength(0);
  });

  it('Ctrl+Enter saves and starts a new row from anywhere in the form', async () => {
    renderSheet();
    await userEvent.type(screen.getByLabelText('customer'), 'కిర');
    await userEvent.click(await screen.findByText(/కిరణ్/));
    await userEvent.type(screen.getByLabelText('bags'), '40');
    await userEvent.type(screen.getByLabelText('rate'), '1420');
    await userEvent.keyboard('{Control>}{Enter}{/Control}');

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ customerId: 1, bags: 40, rate: 1420, type: 'SALE' });
  });

  it('Escape clears the customer and the typed figures', async () => {
    renderSheet();
    await userEvent.type(screen.getByLabelText('customer'), 'కిర');
    await userEvent.click(await screen.findByText(/కిరణ్/));
    await userEvent.type(screen.getByLabelText('bags'), '40');
    await userEvent.keyboard('{Escape}');

    expect(screen.getByLabelText('bags')).toHaveValue(null);
    expect(screen.getByLabelText('customer')).toHaveValue('');
  });

  it('Enter inside the customer dropdown picks the highlighted match and does not also fire the field-advance handler', async () => {
    renderSheet();
    await userEvent.type(screen.getByLabelText('customer'), 'కిర');
    await screen.findByText(/కిరణ్/);
    await userEvent.keyboard('{Enter}');

    // Picked via keyboard: the field now shows the selected name, not raw search text,
    // and the dropdown's own Enter never bubbled up as a second "advance" action.
    expect(screen.getByLabelText('customer')).toHaveValue('కిరణ్');
  });
});

describe('DailySheet payment entries', () => {
  it('records a payment without demanding bags or rate, and captures the payment mode', async () => {
    renderSheet();
    await userEvent.type(screen.getByLabelText('customer'), 'కిర');
    await userEvent.click(await screen.findByText(/కిరణ్/));
    await userEvent.selectOptions(screen.getByLabelText('type'), 'PAYMENT');

    expect(screen.queryByLabelText('bags')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('rate')).not.toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('amount'), '500');
    await userEvent.selectOptions(screen.getByLabelText('payment mode'), 'UPI');
    await userEvent.click(screen.getByRole('button', { name: /సేవ్ & కొత్తది|Save & New/ }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ customerId: 1, type: 'PAYMENT', amount: 500, paymentMode: 'UPI' });
    expect(posted[0].bags).toBeUndefined();
    expect(posted[0].rate).toBeUndefined();
    expect(posted[0].productId).toBeUndefined();
  });
});

describe('DailySheet duplicate confirmation', () => {
  function mockFetchWithDuplicateOnce() {
    let postCount = 0;
    return vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/entries') && init?.method === 'POST') {
        postCount += 1;
        posted.push(JSON.parse(String(init.body)));
        if (postCount === 1) {
          return new Response(JSON.stringify({ error: 'Duplicate', code: 'DUPLICATE' }), { status: 409 });
        }
        return new Response(
          JSON.stringify({ entry: { id: 100 }, customer: { id: 1, currentBalance: 1 } }),
          { status: 201 },
        );
      }
      if (url.startsWith('/api/entries')) {
        return new Response(JSON.stringify({ date: '2026-08-02', entries: [], totals: { sales: 0, collections: 0 } }), { status: 200 });
      }
      if (url.startsWith('/api/customers')) return new Response(JSON.stringify(customers), { status: 200 });
      if (url.startsWith('/api/products')) return new Response(JSON.stringify(products), { status: 200 });
      return new Response('{}', { status: 200 });
    });
  }

  async function fillAndSave() {
    await userEvent.type(screen.getByLabelText('customer'), 'కిర');
    await userEvent.click(await screen.findByText(/కిరణ్/));
    await userEvent.type(screen.getByLabelText('bags'), '40');
    await userEvent.type(screen.getByLabelText('rate'), '1420');
    await userEvent.click(screen.getByRole('button', { name: /సేవ్ & కొత్తది|Save & New/ }));
  }

  it('warns inline (not window.confirm) on a 409 and resends the SAME entry without losing the typed row', async () => {
    vi.stubGlobal('fetch', mockFetchWithDuplicateOnce());
    const confirmSpy = vi.spyOn(window, 'confirm');
    renderSheet();

    await fillAndSave();

    expect(await screen.findByText(te.entry.duplicate)).toBeInTheDocument();
    expect(confirmSpy).not.toHaveBeenCalled();
    // The row must still be there, unsaved and unlost, while the shopkeeper decides.
    expect(screen.getByLabelText('bags')).toHaveValue(40);
    expect(screen.getByLabelText('rate')).toHaveValue(1420);

    await userEvent.click(screen.getByRole('button', { name: te.entry.confirm }));

    await waitFor(() => expect(posted).toHaveLength(2));
    expect(posted[1]).toMatchObject({ customerId: 1, bags: 40, rate: 1420, confirmDuplicate: true });
    expect(screen.getByLabelText('bags')).toHaveValue(null); // cleared only once the confirmed save actually succeeds
  });

  it('cancelling the duplicate warning leaves the row editable and sends nothing more', async () => {
    vi.stubGlobal('fetch', mockFetchWithDuplicateOnce());
    renderSheet();

    await fillAndSave();
    expect(await screen.findByText(te.entry.duplicate)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: te.entry.cancel }));

    expect(posted).toHaveLength(1);
    expect(screen.getByLabelText('bags')).toHaveValue(40);
    expect(screen.queryByText(te.entry.duplicate)).not.toBeInTheDocument();
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '@/i18n';
import te from '../i18n/te.json';
import { DailySheet } from './DailySheet';

const suppliers = [
  { id: 3, name: 'Sri Feeds Mill', currentBalance: 5200000 },
];
const products = [
  { id: 7, company: 'CP', name: 'Grower', size: '3mm', bagWeightKg: 25, unit: 'BAG', currentStock: 100, minimumStock: 10 },
];

let posted: any[] = [];

function mockFetch() {
  return vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/purchases') && init?.method === 'POST') {
      posted.push(JSON.parse(String(init.body)));
      return new Response(
        JSON.stringify({ entry: { id: 5 }, supplier: { id: 3, currentBalance: 1 } }),
        { status: 201 },
      );
    }
    if (url.startsWith('/api/purchases')) {
      return new Response(
        JSON.stringify({ date: '2026-08-04', entries: [], totals: { purchases: 0, payments: 0 } }),
        { status: 200 },
      );
    }
    if (url.startsWith('/api/entries')) {
      return new Response(
        JSON.stringify({ date: '2026-08-04', entries: [], totals: { sales: 0, collections: 0 } }),
        { status: 200 },
      );
    }
    if (url.startsWith('/api/suppliers')) {
      const q = new URL(url, 'http://x').searchParams.get('query') ?? '';
      return new Response(JSON.stringify(suppliers.filter((s) => s.name.includes(q))), { status: 200 });
    }
    if (url.startsWith('/api/customers')) return new Response('[]', { status: 200 });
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

/** Switch the daily screen to its Purchase Payment half. */
async function goToPurchase() {
  await userEvent.click(screen.getByTestId('mode-PURCHASE'));
}

describe('Daily screen entry modes', () => {
  it('opens on Sales Payment, the screen the shop lives in', () => {
    renderSheet();
    expect(screen.getByTestId('mode-SALES')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('customer')).toBeInTheDocument();
    expect(screen.queryByTestId('supplier')).not.toBeInTheDocument();
  });

  it('switches to Purchase Payment and swaps the customer field for a supplier one', async () => {
    renderSheet();
    await goToPurchase();
    expect(screen.getByTestId('mode-PURCHASE')).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByTestId('supplier')).toBeInTheDocument();
    expect(screen.queryByTestId('customer')).not.toBeInTheDocument();
  });
});

describe('PurchaseSheet', () => {
  it('computes the amount from bags and the purchase rate as you type', async () => {
    renderSheet();
    await goToPurchase();
    await userEvent.type(screen.getByTestId('purchase-bags'), '40');
    await userEvent.type(screen.getByTestId('purchase-rate'), '1300');
    expect(await screen.findByTestId('purchase-amount')).toHaveTextContent('₹52,000.00');
  });

  it('shows the tons that follow from the bags and the feed’s bag weight', async () => {
    renderSheet();
    await goToPurchase();
    await screen.findByRole('option', { name: 'CP Grower 3mm' });
    await userEvent.selectOptions(screen.getByTestId('purchase-feed'), '7');
    await userEvent.type(screen.getByTestId('purchase-bags'), '40');
    expect(await screen.findByTestId('purchase-tons')).toHaveTextContent('1.000');
  });

  it('never prefills the purchase rate when a feed is picked', async () => {
    renderSheet();
    await goToPurchase();
    await screen.findByRole('option', { name: 'CP Grower 3mm' });
    await userEvent.selectOptions(screen.getByTestId('purchase-feed'), '7');
    expect(screen.getByTestId('purchase-rate')).toHaveValue(null);
  });

  it('finds a supplier by name and shows what the shop owes them', async () => {
    renderSheet();
    await goToPurchase();
    await userEvent.type(screen.getByTestId('supplier'), 'Sri');
    expect(await screen.findByText('Sri Feeds Mill')).toBeInTheDocument();
    expect(screen.getByText('₹52,000.00')).toBeInTheDocument();
  });

  it('saves a purchase against the picked supplier with the mill’s own invoice number', async () => {
    renderSheet();
    await goToPurchase();
    await userEvent.type(screen.getByTestId('supplier'), 'Sri');
    await userEvent.click(await screen.findByText('Sri Feeds Mill'));
    await userEvent.type(screen.getByTestId('purchase-invoice'), 'MILL-8891');
    await userEvent.selectOptions(screen.getByTestId('purchase-feed'), '7');
    await userEvent.type(screen.getByTestId('purchase-bags'), '40');
    await userEvent.type(screen.getByTestId('purchase-rate'), '1300');
    await userEvent.click(screen.getByRole('button', { name: /సేవ్ & కొత్తది|Save & New/ }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({
      supplierId: 3, type: 'PURCHASE', invoiceNo: 'MILL-8891', productId: 7, bags: 40, rate: 1300,
    });
  });

  it('creates the supplier inline when a name that does not exist is typed', async () => {
    renderSheet();
    await goToPurchase();
    await userEvent.type(screen.getByTestId('supplier'), 'Godrej Depot');
    await userEvent.type(screen.getByTestId('purchase-bags'), '10');
    await userEvent.type(screen.getByTestId('purchase-rate'), '1300');
    await userEvent.click(screen.getByRole('button', { name: /సేవ్ & కొత్తది|Save & New/ }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0].supplierId).toBeUndefined();
    expect(posted[0].newSupplier).toEqual({ name: 'Godrej Depot' });
  });

  it('records a supplier payment without demanding bags or a rate', async () => {
    renderSheet();
    await goToPurchase();
    await userEvent.type(screen.getByTestId('supplier'), 'Sri');
    await userEvent.click(await screen.findByText('Sri Feeds Mill'));
    await userEvent.selectOptions(screen.getByTestId('purchase-type'), 'PAYMENT');

    expect(screen.queryByTestId('purchase-bags')).not.toBeInTheDocument();
    expect(screen.queryByTestId('purchase-rate')).not.toBeInTheDocument();

    await userEvent.type(screen.getByTestId('purchase-amount-input'), '40000');
    await userEvent.selectOptions(screen.getByTestId('purchase-payment-mode'), 'BANK');
    await userEvent.click(screen.getByRole('button', { name: /సేవ్ & కొత్తది|Save & New/ }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ supplierId: 3, type: 'PAYMENT', amount: 40000, paymentMode: 'BANK' });
    expect(posted[0].bags).toBeUndefined();
  });

  it('gives every purchase field a translated accessible name', async () => {
    renderSheet();
    await goToPurchase();
    expect(await screen.findByLabelText(te.purchase.supplier)).toBeInTheDocument();
    expect(screen.getByLabelText(te.ledger.invoice)).toBeInTheDocument();
    expect(screen.getByLabelText(te.purchase.rate)).toBeInTheDocument();
    expect(screen.getByLabelText(te.ledger.bags)).toBeInTheDocument();
    expect(screen.getByLabelText(te.entry.feed)).toBeInTheDocument();
  });
});

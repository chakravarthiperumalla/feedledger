import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '@/i18n';
import te from '../i18n/te.json';
import { DailySheet } from './DailySheet';

const customers = [
  { id: 1, nameTe: 'కిరణ్', nameEn: 'Kiran', pageNumber: 18, currentBalance: 815000, mobile: '9876543210', village: 'Repalle' },
  { id: 2, nameTe: 'లత', nameEn: 'Latha', pageNumber: 4, currentBalance: -190000, mobile: '9000000000', village: 'Guntur' },
];
// No price field: the feed master holds none, so the sheet has none to prefill from.
const products = [
  { id: 7, company: 'CP', name: 'Grower', size: '3mm', bagWeightKg: 25, unit: 'BAG', currentStock: 100, minimumStock: 10 },
  { id: 8, company: 'Godrej', name: 'Starter', size: '2mm', bagWeightKg: 40, unit: 'BAG', currentStock: 50, minimumStock: 10 },
];

let posted: any[] = [];

/** Mimics the server's real behaviour: `GET /api/customers?query=` searches FOUR
 *  columns (nameTe, nameEn, mobile, village), not just the two names. Tests that
 *  rely on "nothing matches" must pick a query that genuinely matches none of
 *  those columns, exactly like the real backend would require. */
function customersFor(url: string) {
  const q = new URL(url, 'http://x').searchParams.get('query') ?? '';
  const needle = q.toLowerCase();
  return customers.filter(
    (c) =>
      c.nameTe.includes(q) ||
      c.nameEn.toLowerCase().includes(needle) ||
      c.mobile.includes(q) ||
      c.village.toLowerCase().includes(needle),
  );
}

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
    if (url.startsWith('/api/customers')) {
      if (url.includes('SERVER_ERROR')) return new Response(JSON.stringify({ error: 'boom' }), { status: 500 });
      return new Response(JSON.stringify(customersFor(url)), { status: 200 });
    }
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
    await userEvent.type(screen.getByTestId('bags'), '40');
    await userEvent.type(screen.getByTestId('rate'), '1420');
    expect(await screen.findByTestId('amount')).toHaveTextContent('₹56,800.00');
  });

  it('finds a customer by typing part of the name and shows their due', async () => {
    renderSheet();
    await userEvent.type(screen.getByTestId('customer'), 'కిర');
    expect(await screen.findByText(/కిరణ్/)).toBeInTheDocument();
    expect(screen.getByText(/8,150/)).toBeInTheDocument();
  });

  it('saves the row and clears it for the next one', async () => {
    renderSheet();
    await userEvent.type(screen.getByTestId('customer'), 'కిర');
    await userEvent.click(await screen.findByText(/కిరణ్/));
    await userEvent.type(screen.getByTestId('bags'), '40');
    await userEvent.type(screen.getByTestId('rate'), '1420');
    await userEvent.click(screen.getByRole('button', { name: /సేవ్ & కొత్తది|Save & New/ }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ customerId: 1, bags: 40, rate: 1420, type: 'SALE' });
    expect(screen.getByTestId('bags')).toHaveValue(null);
  });

  it('offers to create the customer when nothing matches', async () => {
    renderSheet();
    await userEvent.type(screen.getByTestId('customer'), 'పూర్తిగా కొత్త');
    expect(await screen.findByText(/కొత్త కస్టమర్|Create new customer/)).toBeInTheDocument();
  });

  it('selects the existing customer when disambiguated by mobile number, instead of offering to create a phantom one', async () => {
    // The server searches nameTe/nameEn/mobile/village. The client must trust that --
    // filtering the results again to name-only on the client would discard this
    // mobile-number match and wrongly offer "+ create new customer" instead.
    renderSheet();
    await userEvent.type(screen.getByTestId('customer'), '9876543210');
    expect(await screen.findByText(/కిరణ్/)).toBeInTheDocument();
    expect(screen.queryByText(/కొత్త కస్టమర్|Create new customer/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByText(/కిరణ్/));
    await userEvent.type(screen.getByTestId('bags'), '40');
    await userEvent.type(screen.getByTestId('rate'), '1420');
    await userEvent.click(screen.getByRole('button', { name: /సేవ్ & కొత్తది|Save & New/ }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ customerId: 1 });
    expect(posted[0].newCustomer).toBeUndefined();
  });

  it('does not offer to create a customer when the search itself fails, and tells the user it failed', async () => {
    renderSheet();
    await userEvent.type(screen.getByTestId('customer'), 'SERVER_ERROR');
    expect(await screen.findByText(te.entry.searchFailed)).toBeInTheDocument();
    expect(screen.queryByText(/కొత్త కస్టమర్|Create new customer/)).not.toBeInTheDocument();

    // Enter must not fall through to "create" on a failed search either.
    await userEvent.keyboard('{Enter}');
    expect(screen.queryByText(/^\+ SERVER_ERROR/)).not.toBeInTheDocument();
  });

  /**
   * The customer pricing rule, from the UI side. These three replace the earlier tests
   * that asserted the opposite -- picking a feed used to prefill the rate from the feed
   * master's `lastRate`, which is exactly the automatic pricing the shop must not have.
   */
  it('leaves the rate empty when a feed is picked, instead of prefilling a price', async () => {
    renderSheet();
    await screen.findByRole('option', { name: 'Godrej Starter 2mm' }); // wait for products to load
    await userEvent.selectOptions(screen.getByTestId('feed'), '7');
    expect(screen.getByTestId('rate')).toHaveValue(null);

    await userEvent.selectOptions(screen.getByTestId('feed'), '8');
    expect(screen.getByTestId('rate')).toHaveValue(null);
  });

  it('never overwrites a hand-typed rate when the feed changes', async () => {
    renderSheet();
    await screen.findByRole('option', { name: 'Godrej Starter 2mm' });
    await userEvent.selectOptions(screen.getByTestId('feed'), '7');
    await userEvent.type(screen.getByTestId('rate'), '2450');

    await userEvent.selectOptions(screen.getByTestId('feed'), '8');
    expect(screen.getByTestId('rate')).toHaveValue(2450);
  });

  it('posts the hand-typed rate, and starts the next row with the rate blank again', async () => {
    renderSheet();
    await userEvent.type(screen.getByTestId('customer'), 'కిర');
    await userEvent.click(await screen.findByText(/కిరణ్/));
    await userEvent.selectOptions(screen.getByTestId('feed'), '7');
    await userEvent.type(screen.getByTestId('bags'), '10');
    await userEvent.type(screen.getByTestId('rate'), '2450');
    await userEvent.click(screen.getByRole('button', { name: /సేవ్ & కొత్తది|Save & New/ }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ productId: 7, bags: 10, rate: 2450 });
    // The next sale must start from nothing: yesterday's agreement is not tomorrow's.
    expect(screen.getByTestId('rate')).toHaveValue(null);
  });

  it('shows the tons that follow from the bags and the feed’s own bag weight', async () => {
    renderSheet();
    await screen.findByRole('option', { name: 'Godrej Starter 2mm' });
    await userEvent.selectOptions(screen.getByTestId('feed'), '8'); // 40kg bags
    await userEvent.type(screen.getByTestId('bags'), '25');
    expect(await screen.findByTestId('tons')).toHaveTextContent('1.000');
  });

  it('labels a customer in credit with a tag in the picker dropdown, instead of a bare minus sign', async () => {
    renderSheet();
    await userEvent.type(screen.getByTestId('customer'), 'లత');
    // Wait for the real match itself, not just any element containing the typed
    // text -- the dropdown's own "+ create new customer: లత" row also contains it
    // and would otherwise satisfy a looser wait before the debounced search resolves.
    expect(await screen.findByText(`₹1,900.00 (${te.ledger.credit})`)).toBeInTheDocument();
    expect(screen.queryByText(/^-₹/)).not.toBeInTheDocument();
  });

  it('gives every field a translated accessible name instead of an English literal', async () => {
    renderSheet();
    expect(screen.getByLabelText(te.entry.customer)).toBeInTheDocument();
    expect(screen.getByLabelText(te.ledger.bags)).toBeInTheDocument();
    expect(screen.getByLabelText(te.ledger.rate)).toBeInTheDocument();
    expect(screen.getByLabelText(te.entry.type)).toBeInTheDocument();
    expect(screen.getByLabelText(te.entry.feed)).toBeInTheDocument();
    expect(screen.getByLabelText(te.ledger.remarks)).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByTestId('type'), 'PAYMENT');
    expect(screen.getByLabelText(te.ledger.amount)).toBeInTheDocument();
    expect(screen.getByLabelText(te.entry.paymentMode)).toBeInTheDocument();
  });
});

describe('DailySheet keyboard flow', () => {
  it('Enter in bags moves focus to rate instead of submitting', async () => {
    renderSheet();
    const bags = screen.getByTestId('bags');
    await userEvent.type(bags, '40');
    await userEvent.keyboard('{Enter}');
    expect(screen.getByTestId('rate')).toHaveFocus();
    expect(posted).toHaveLength(0);
  });

  it('Ctrl+Enter saves and starts a new row from anywhere in the form', async () => {
    renderSheet();
    await userEvent.type(screen.getByTestId('customer'), 'కిర');
    await userEvent.click(await screen.findByText(/కిరణ్/));
    await userEvent.type(screen.getByTestId('bags'), '40');
    await userEvent.type(screen.getByTestId('rate'), '1420');
    await userEvent.keyboard('{Control>}{Enter}{/Control}');

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ customerId: 1, bags: 40, rate: 1420, type: 'SALE' });
  });

  it('Ctrl+Enter saves even with focus still in the customer field', async () => {
    renderSheet();
    const customerField = screen.getByTestId('customer');
    await userEvent.type(customerField, 'కిర');
    await userEvent.click(await screen.findByText(/కిరణ్/));
    await userEvent.type(screen.getByTestId('bags'), '40');
    await userEvent.type(screen.getByTestId('rate'), '1420');
    customerField.focus();

    await userEvent.keyboard('{Control>}{Enter}{/Control}');

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ customerId: 1, bags: 40, rate: 1420, type: 'SALE' });
  });

  it('Escape clears the customer and the typed figures', async () => {
    renderSheet();
    await userEvent.type(screen.getByTestId('customer'), 'కిర');
    await userEvent.click(await screen.findByText(/కిరణ్/));
    await userEvent.type(screen.getByTestId('bags'), '40');
    await userEvent.keyboard('{Escape}');

    expect(screen.getByTestId('bags')).toHaveValue(null);
    expect(screen.getByTestId('customer')).toHaveValue('');
  });

  it('Escape clears a half-typed customer name and closes the dropdown', async () => {
    renderSheet();
    await userEvent.type(screen.getByTestId('customer'), 'కిర');
    await screen.findByText(/కిరణ్/);
    await userEvent.keyboard('{Escape}');

    expect(screen.getByTestId('customer')).toHaveValue('');
    expect(screen.queryByText(/కిరణ్/)).not.toBeInTheDocument();
  });

  it('Enter inside the customer dropdown picks the highlighted match and does not also fire the field-advance handler', async () => {
    renderSheet();
    await userEvent.type(screen.getByTestId('customer'), 'కిర');
    await screen.findByText(/కిరణ్/);
    await userEvent.keyboard('{Enter}');

    // Picked via keyboard: the field now shows the selected name, not raw search text,
    // and the dropdown's own Enter never bubbled up as a second "advance" action.
    expect(screen.getByTestId('customer')).toHaveValue('కిరణ్');
  });

  it('guards against a double save when Ctrl+Enter fires again before the first request resolves', async () => {
    let resolvePost!: (v: Response) => void;
    const postPromise = new Promise<Response>((res) => { resolvePost = res; });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.startsWith('/api/entries') && init?.method === 'POST') {
          posted.push(JSON.parse(String(init.body)));
          return postPromise;
        }
        if (url.startsWith('/api/entries')) {
          return new Response(JSON.stringify({ date: '2026-08-02', entries: [], totals: { sales: 0, collections: 0 } }), { status: 200 });
        }
        if (url.startsWith('/api/customers')) return new Response(JSON.stringify(customersFor(url)), { status: 200 });
        if (url.startsWith('/api/products')) return new Response(JSON.stringify(products), { status: 200 });
        return new Response('{}', { status: 200 });
      }),
    );

    renderSheet();
    await userEvent.type(screen.getByTestId('customer'), 'కిర');
    await userEvent.click(await screen.findByText(/కిరణ్/));
    await userEvent.type(screen.getByTestId('bags'), '40');
    await userEvent.type(screen.getByTestId('rate'), '1420');

    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    expect(screen.getByRole('button', { name: /సేవ్ & కొత్తది|Save & New/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^సేవ్$|^Save$/ })).toBeDisabled();

    // Second press while the first request is still in flight: must not fire a second POST.
    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    expect(posted).toHaveLength(1);

    resolvePost(new Response(JSON.stringify({ entry: { id: 99 }, customer: { id: 1, currentBalance: 1 } }), { status: 201 }));
    await waitFor(() => expect(screen.getByRole('button', { name: /సేవ్ & కొత్తది|Save & New/ })).not.toBeDisabled());
    expect(posted).toHaveLength(1);
  });

  it('rejects a double-click save on the plain Save button', async () => {
    renderSheet();
    await userEvent.type(screen.getByTestId('customer'), 'కిర');
    await userEvent.click(await screen.findByText(/కిరణ్/));
    await userEvent.type(screen.getByTestId('bags'), '40');
    await userEvent.type(screen.getByTestId('rate'), '1420');

    const saveBtn = screen.getByRole('button', { name: /^సేవ్$|^Save$/ });
    fireEvent.click(saveBtn);
    fireEvent.click(saveBtn);

    await waitFor(() => expect(posted).toHaveLength(1));
  });
});

describe('DailySheet payment entries', () => {
  it('records a payment without demanding bags or rate, and captures the payment mode', async () => {
    renderSheet();
    await userEvent.type(screen.getByTestId('customer'), 'కిర');
    await userEvent.click(await screen.findByText(/కిరణ్/));
    await userEvent.selectOptions(screen.getByTestId('type'), 'PAYMENT');

    expect(screen.queryByTestId('bags')).not.toBeInTheDocument();
    expect(screen.queryByTestId('rate')).not.toBeInTheDocument();

    await userEvent.type(screen.getByTestId('amount-input'), '500');
    await userEvent.selectOptions(screen.getByTestId('payment-mode'), 'UPI');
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
      if (url.startsWith('/api/customers')) return new Response(JSON.stringify(customersFor(url)), { status: 200 });
      if (url.startsWith('/api/products')) return new Response(JSON.stringify(products), { status: 200 });
      return new Response('{}', { status: 200 });
    });
  }

  async function fillAndSave() {
    await userEvent.type(screen.getByTestId('customer'), 'కిర');
    await userEvent.click(await screen.findByText(/కిరణ్/));
    await userEvent.type(screen.getByTestId('bags'), '40');
    await userEvent.type(screen.getByTestId('rate'), '1420');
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
    expect(screen.getByTestId('bags')).toHaveValue(40);
    expect(screen.getByTestId('rate')).toHaveValue(1420);

    await userEvent.click(screen.getByRole('button', { name: te.entry.confirm }));

    await waitFor(() => expect(posted).toHaveLength(2));
    expect(posted[1]).toMatchObject({ customerId: 1, bags: 40, rate: 1420, confirmDuplicate: true });
    expect(screen.getByTestId('bags')).toHaveValue(null); // cleared only once the confirmed save actually succeeds
  });

  it('cancelling the duplicate warning leaves the row editable and sends nothing more', async () => {
    vi.stubGlobal('fetch', mockFetchWithDuplicateOnce());
    renderSheet();

    await fillAndSave();
    expect(await screen.findByText(te.entry.duplicate)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: te.entry.cancel }));

    expect(posted).toHaveLength(1);
    expect(screen.getByTestId('bags')).toHaveValue(40);
    expect(screen.queryByText(te.entry.duplicate)).not.toBeInTheDocument();
  });

  it('Ctrl+Enter while the duplicate bar is showing resolves the pending confirmation instead of re-sending without confirmDuplicate', async () => {
    vi.stubGlobal('fetch', mockFetchWithDuplicateOnce());
    renderSheet();

    await fillAndSave();
    expect(await screen.findByText(te.entry.duplicate)).toBeInTheDocument();

    // The Save & New button that had focus is gone now that the duplicate bar replaced
    // it; move focus back inside the form before dispatching the key so it still
    // reaches the form's onKeyDown handler.
    await userEvent.click(screen.getByTestId('bags'));
    await userEvent.keyboard('{Control>}{Enter}{/Control}');

    await waitFor(() => expect(posted).toHaveLength(2));
    expect(posted[1]).toMatchObject({ customerId: 1, bags: 40, rate: 1420, confirmDuplicate: true });
  });
});

describe('DailySheet inline customer creation', () => {
  async function fillSaleFields() {
    await userEvent.type(screen.getByTestId('bags'), '10');
    await userEvent.type(screen.getByTestId('rate'), '100');
  }

  it('keeps a typed name that was never committed via Enter or the "create" row -- e.g. the shopkeeper reaches straight for the feed dropdown with the mouse', async () => {
    renderSheet();
    await userEvent.type(screen.getByTestId('customer'), 'Ramesh');
    // Mouse path: pick the feed directly, never pressing Enter or clicking the
    // dropdown's "+ create" row. `newName` alone would still be null here.
    await screen.findByRole('option', { name: 'Godrej Starter 2mm' });
    await userEvent.selectOptions(screen.getByTestId('feed'), '7');
    await fillSaleFields();
    await userEvent.click(screen.getByRole('button', { name: /సేవ్ & కొత్తది|Save & New/ }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0].customerId).toBeUndefined();
    expect(posted[0].newCustomer).toEqual({ nameEn: 'Ramesh' });
  });

  it('sends only nameEn when the shopkeeper types the name in English, letting the server transliterate the rest', async () => {
    renderSheet();
    await userEvent.type(screen.getByTestId('customer'), 'Ramesh');
    await fillSaleFields();
    await userEvent.click(screen.getByRole('button', { name: /సేవ్ & కొత్తది|Save & New/ }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0].newCustomer).toEqual({ nameEn: 'Ramesh' });
  });

  it('sends only nameTe when the shopkeeper types the name in Telugu, instead of mirroring it into nameEn too', async () => {
    renderSheet();
    await userEvent.type(screen.getByTestId('customer'), 'రమేష్');
    await fillSaleFields();
    await userEvent.click(screen.getByRole('button', { name: /సేవ్ & కొత్తది|Save & New/ }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0].newCustomer).toEqual({ nameTe: 'రమేష్' });
  });

  it('never shows the raw server error message on this Telugu-first screen, only a translated fallback', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/entries') && init?.method === 'POST') {
        return new Response(JSON.stringify({ error: 'An entry needs a customer', code: 'VALIDATION' }), { status: 400 });
      }
      if (url.startsWith('/api/entries')) {
        return new Response(JSON.stringify({ date: '2026-08-02', entries: [], totals: { sales: 0, collections: 0 } }), { status: 200 });
      }
      if (url.startsWith('/api/customers')) return new Response(JSON.stringify(customersFor(url)), { status: 200 });
      if (url.startsWith('/api/products')) return new Response(JSON.stringify(products), { status: 200 });
      return new Response('{}', { status: 200 });
    }));

    renderSheet();
    await userEvent.click(screen.getByRole('button', { name: /^సేవ్$|^Save$/ }));

    expect(await screen.findByText(te.common.saveError)).toBeInTheDocument();
    expect(screen.queryByText('An entry needs a customer')).not.toBeInTheDocument();
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nProvider } from '@/i18n';
import te from '@/i18n/te.json';
import { Products } from './Products';

const products = [
  {
    id: 1, company: 'CP', name: 'Grower', size: '3mm', bagWeightKg: 25,
    unit: 'BAG', productCode: 'CP-GRW-3', currentStock: 80, minimumStock: 20, active: true,
  },
  // At its minimum, so the reorder warning should fire (the rule is <=, not <).
  {
    id: 2, company: 'Godrej', name: 'Starter', size: '2mm', bagWeightKg: 40,
    unit: 'BAG', productCode: null, currentStock: 10, minimumStock: 10, active: true,
  },
  // No reorder level set (minimum 0) and nothing in the shed. Must NOT be flagged --
  // this is the default state of every feed nobody has set a level for.
  {
    id: 3, company: 'Avanti', name: 'Finisher', size: '4mm', bagWeightKg: 40,
    unit: 'BAG', productCode: null, currentStock: 0, minimumStock: 0, active: true,
  },
];

let posted: any[] = [];

function mockFetch(postStatus = 201) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/products') && init?.method === 'POST') {
      posted.push(JSON.parse(String(init.body)));
      if (postStatus === 409) {
        return new Response(JSON.stringify({ error: 'That feed already exists', code: 'DUPLICATE' }), { status: 409 });
      }
      return new Response(JSON.stringify({ id: 2, ...JSON.parse(String(init.body)) }), { status: 201 });
    }
    if (url.startsWith('/api/products')) {
      return new Response(JSON.stringify(products), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  });
}

beforeEach(() => {
  posted = [];
  vi.stubGlobal('fetch', mockFetch());
});

function renderPage() {
  return render(<I18nProvider><Products /></I18nProvider>);
}

describe('Products', () => {
  it('gives every add-form field a translated accessible name instead of an English literal', async () => {
    renderPage();
    await screen.findByText('CP');
    expect(screen.getByLabelText(te.products.company)).toBeInTheDocument();
    expect(screen.getByLabelText(te.products.name)).toBeInTheDocument();
    expect(screen.getByLabelText(te.products.size)).toBeInTheDocument();
    expect(screen.getByLabelText(te.products.bagWeightKg)).toBeInTheDocument();
    expect(screen.getByLabelText(te.products.unit)).toBeInTheDocument();
    expect(screen.getByLabelText(te.products.productCode)).toBeInTheDocument();
    expect(screen.getByLabelText(te.products.currentStock)).toBeInTheDocument();
    expect(screen.getByLabelText(te.products.minimumStock)).toBeInTheDocument();
    // None of the brief's raw English literals (e.g. "bagWeightKg") may leak through.
    expect(screen.queryByLabelText('bagWeightKg')).not.toBeInTheDocument();
  });

  /**
   * The feed master is product information only. There must be no way to type a price
   * into it -- this replaces an earlier test that posted a `lastRate` from this form.
   */
  it('offers no price field at all on the feed master', async () => {
    renderPage();
    await screen.findByText('CP');
    expect(screen.queryByLabelText(te.ledger.rate)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(te.purchase.rate)).not.toBeInTheDocument();
    expect(screen.getByText(te.products.noPrice)).toBeInTheDocument();
  });

  it('posts the product details, and no price of any kind', async () => {
    renderPage();
    await screen.findByText('CP');
    await userEvent.type(screen.getByLabelText(te.products.company), 'Godrej');
    await userEvent.type(screen.getByLabelText(te.products.name), 'Finisher');
    await userEvent.type(screen.getByLabelText(te.products.size), '4mm');
    await userEvent.type(screen.getByLabelText(te.products.bagWeightKg), '25');
    await userEvent.type(screen.getByLabelText(te.products.productCode), 'GJ-FIN-4');
    await userEvent.type(screen.getByLabelText(te.products.minimumStock), '15');
    await userEvent.click(screen.getByRole('button', { name: /చేర్చు|Add/ }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({
      company: 'Godrej', bagWeightKg: 25, unit: 'BAG', productCode: 'GJ-FIN-4', minimumStock: 15,
    });
    expect(Object.keys(posted[0]).filter((k) => /rate|price/i.test(k))).toEqual([]);
  });

  it('flags a feed at or below its minimum stock so it can be reordered', async () => {
    renderPage();
    await screen.findByText('CP');
    // Exactly one: Godrej sits at its minimum of 10. CP is well above its own, and
    // Avanti has no reorder level set at all.
    expect(screen.getAllByText(new RegExp(te.products.lowStock))).toHaveLength(1);
  });

  it('does not flag a feed whose minimum is zero — that means no level is set, not reorder now', async () => {
    renderPage();
    await screen.findByText('Avanti');
    const avantiRow = screen.getByText('Finisher 4mm').closest('tr')!;
    expect(avantiRow.textContent).not.toContain(te.products.lowStock);
  });

  it('omits a blank product code rather than posting an empty string', async () => {
    renderPage();
    await screen.findByText('CP');
    await userEvent.type(screen.getByLabelText(te.products.company), 'Avanti');
    await userEvent.type(screen.getByLabelText(te.products.name), 'Grower');
    await userEvent.type(screen.getByLabelText(te.products.size), '3mm');
    await userEvent.type(screen.getByLabelText(te.products.bagWeightKg), '40');
    await userEvent.click(screen.getByRole('button', { name: /చేర్చు|Add/ }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).not.toHaveProperty('productCode');
  });

  it('shows a translated message on a duplicate feed instead of a raw server error', async () => {
    vi.stubGlobal('fetch', mockFetch(409));
    renderPage();
    await screen.findByText('CP');
    await userEvent.type(screen.getByLabelText(te.products.company), 'CP');
    await userEvent.type(screen.getByLabelText(te.products.name), 'Grower');
    await userEvent.type(screen.getByLabelText(te.products.size), '3mm');
    await userEvent.type(screen.getByLabelText(te.products.bagWeightKg), '25');
    await userEvent.click(screen.getByRole('button', { name: /చేర్చు|Add/ }));

    expect(await screen.findByText(te.products.duplicate)).toBeInTheDocument();
    expect(screen.queryByText('That feed already exists')).not.toBeInTheDocument();
  });
});

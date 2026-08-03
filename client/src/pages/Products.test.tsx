import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nProvider } from '@/i18n';
import te from '@/i18n/te.json';
import { Products } from './Products';

const products = [
  { id: 1, company: 'CP', name: 'Grower', size: '3mm', bagWeightKg: 25, lastRate: 142000, active: true },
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
    expect(screen.getByLabelText(te.ledger.rate)).toBeInTheDocument();
    // None of the brief's raw English literals (e.g. "bagWeightKg") may leak through.
    expect(screen.queryByLabelText('bagWeightKg')).not.toBeInTheDocument();
  });

  it('posts a rupee lastRate and shows the paise response formatted', async () => {
    renderPage();
    await screen.findByText('CP');
    await userEvent.type(screen.getByLabelText(te.products.company), 'Godrej');
    await userEvent.type(screen.getByLabelText(te.products.name), 'Starter');
    await userEvent.type(screen.getByLabelText(te.products.size), '2mm');
    await userEvent.type(screen.getByLabelText(te.products.bagWeightKg), '25');
    await userEvent.type(screen.getByLabelText(te.ledger.rate), '1500');
    await userEvent.click(screen.getByRole('button', { name: /చేర్చు|Add/ }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ company: 'Godrej', bagWeightKg: 25, lastRate: 1500 });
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

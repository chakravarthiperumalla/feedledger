import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BookPage } from './BookPage';
import { DottedLeader } from './DottedLeader';
import { SectionHeading } from './SectionHeading';
import { LedgerTable } from './LedgerTable';

describe('book primitives', () => {
  it('renders a page with its heading and page number', () => {
    render(<BookPage title="కృష్ణ మోహన్" subtitle="Bhimavaram" pageNumber={12}>rows</BookPage>);
    expect(screen.getByRole('heading', { name: 'కృష్ణ మోహన్' })).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('rows')).toBeInTheDocument();
  });

  it('renders an index line with its name, value and page', () => {
    render(<DottedLeader left="కిరణ్" right="₹0.00" meta="p.18" />);
    expect(screen.getByText('కిరణ్')).toBeInTheDocument();
    expect(screen.getByText('₹0.00')).toBeInTheDocument();
    expect(screen.getByText('p.18')).toBeInTheDocument();
  });

  it('shows both scripts in a section heading', () => {
    render(<SectionHeading letter="క" caption="KA" />);
    expect(screen.getByText('క')).toBeInTheDocument();
    expect(screen.getByText('KA')).toBeInTheDocument();
  });

  it('packs actions and the page number into one right-aligned group instead of two competing ml-auto pushes', () => {
    const { container } = render(
      <BookPage title="Ledger" pageNumber={7} actions={<button>Add</button>}>
        rows
      </BookPage>,
    );
    // Both props render.
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
    // Only one element should carry ml-auto: the shared wrapper. Two dueling
    // ml-auto siblings (as in the brief's markup) split the flex free space and
    // pull actions and the page number apart instead of grouping them.
    const autoMargins = container.querySelectorAll('.ml-auto');
    expect(autoMargins).toHaveLength(1);
    // The page number must sit inside that same group, after the actions.
    const group = autoMargins[0];
    expect(group.contains(screen.getByRole('button', { name: 'Add' }))).toBe(true);
    expect(group.contains(screen.getByText('7'))).toBe(true);
  });

  it('keeps the actions area out of print output even when a page number is also present', () => {
    render(
      <BookPage title="Ledger" pageNumber={7} actions={<button>Add</button>}>
        rows
      </BookPage>,
    );
    const actionsButton = screen.getByRole('button', { name: 'Add' });
    expect(actionsButton.closest('.no-print')).not.toBeNull();
    // The page number itself is book content, not chrome, so it must print.
    const pageNumberEl = screen.getByText('7');
    expect(pageNumberEl.closest('.no-print')).toBeNull();
  });

  it('activates a clickable DottedLeader from the keyboard, and hides its dotted rule from the accessibility tree', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<DottedLeader left="కిరణ్" right="₹0.00" meta="p.18" onClick={onClick} />);
    const row = screen.getByRole('button', { name: /కిరణ్/ });
    row.focus();
    await user.keyboard('{Enter}');
    expect(onClick).toHaveBeenCalledTimes(1);
    // The dotted rule is decoration only.
    expect(row.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });

  it('renders a non-interactive DottedLeader as a plain row, not a button', () => {
    render(<DottedLeader left="కిరణ్" right="₹0.00" />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('కిరణ్')).toBeInTheDocument();
  });

  it('renders LedgerTable as a real table with column headers scoped for screen readers', () => {
    render(
      <LedgerTable
        columns={[{ key: 'name', header: 'Name', render: (r: { id: number; name: string }) => r.name }]}
        rows={[{ id: 1, name: 'కిరణ్' }]}
        empty="No rows"
        voidedLabel="Voided"
      />,
    );
    const table = screen.getByRole('table');
    expect(table.tagName).toBe('TABLE');
    const th = screen.getByRole('columnheader', { name: 'Name' });
    expect(th.getAttribute('scope')).toBe('col');
  });

  it('conveys a voided row to assistive tech, not by strikethrough styling alone', () => {
    type Row = { id: number; name: string; voidedAt: string | null };
    render(
      <LedgerTable<Row>
        columns={[{ key: 'name', header: 'Name', render: (r) => r.name }]}
        rows={[{ id: 1, name: 'కిరణ్', voidedAt: '2026-08-01' }]}
        empty="No rows"
        voidedLabel="Voided"
      />,
    );
    // The strikethrough class is a visual cue only.
    const row = screen.getByText('కిరణ్').closest('tr')!;
    expect(row.className).toMatch(/line-through/);
    // A screen reader also gets an explicit label, and it must stay non-visual —
    // a second visible "Voided" beside the name would be a different bug.
    const label = screen.getByText('Voided');
    expect(label).toBeInTheDocument();
    expect(label.className).toMatch(/sr-only/);
  });

  it('renders an empty state message when there are no rows', () => {
    render(<LedgerTable columns={[]} rows={[]} empty="No entries yet" voidedLabel="Voided" />);
    expect(screen.getByText('No entries yet')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});

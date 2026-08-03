import { cn } from '@/lib/cn';

export type Column<T> = {
  key: string;
  header: string;
  align?: 'left' | 'right';
  render: (row: T) => React.ReactNode;
};

/** Ruled rows, tabular numerals, struck-through when voided — the book's grid. */
export function LedgerTable<T extends { id: number; voidedAt?: string | null }>({
  columns, rows, empty, voidedLabel,
}: {
  columns: Column<T>[];
  rows: T[];
  empty: string;
  /**
   * Screen-reader-only text announced on a voided row, e.g. "Voided" / "రద్దు".
   * Strikethrough alone is a visual-only cue; this makes the state audible too.
   * Supplied by the calling page via useT() — never hardcoded here (see notes).
   *
   * Required on purpose: an optional prop lets a caller forget it and silently
   * ship a table whose voided rows are invisible to assistive tech. Every table
   * in this app can receive a voided row, so every caller must answer for it.
   */
  voidedLabel: string;
}) {
  if (rows.length === 0) {
    return <p className="py-6 text-center font-book text-ink-soft">{empty}</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse font-book text-base">
        <thead>
          <tr className="border-b border-paper-edge text-sm uppercase tracking-wide text-ink-soft">
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={cn('px-2 py-2 font-semibold', c.align === 'right' ? 'text-right' : 'text-left')}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.id}
              className={cn(
                'border-b border-paper-edge/60',
                row.voidedAt && 'text-ink-soft line-through',
              )}
            >
              {columns.map((c, i) => (
                <td
                  key={c.key}
                  className={cn('px-2 py-2 tabular-nums', c.align === 'right' && 'text-right')}
                >
                  {i === 0 && row.voidedAt && <span className="sr-only">{voidedLabel} </span>}
                  {c.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

import { cn } from '@/lib/cn';

/** A sheet of the ledger book: cream paper, green rule under the heading. */
export function BookPage({
  title, subtitle, pageNumber, actions, children, className,
}: {
  title: string;
  subtitle?: string;
  pageNumber?: number;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const hasCorner = actions !== undefined || pageNumber !== undefined;
  return (
    <section
      className={cn(
        'rounded-lg border border-paper-edge bg-paper shadow-sm print:border-0 print:shadow-none',
        className,
      )}
    >
      <header className="flex items-baseline gap-3 border-b-2 border-brand px-5 py-3">
        <div>
          <h1 className="font-book text-2xl font-bold text-ink">{title}</h1>
          {subtitle && <p className="text-sm text-ink-soft">{subtitle}</p>}
        </div>
        {hasCorner && (
          <div className="ml-auto flex items-baseline gap-3">
            {actions && <div className="no-print flex gap-2">{actions}</div>}
            {pageNumber !== undefined && (
              <span className="font-book text-sm text-ink-soft">{pageNumber}</span>
            )}
          </div>
        )}
      </header>
      <div className="px-5 py-4">{children}</div>
    </section>
  );
}

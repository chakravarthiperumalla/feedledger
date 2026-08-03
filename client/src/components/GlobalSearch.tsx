import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '@/lib/api';
import { formatINR, formatDate, formatBalance } from '@/lib/format';
import { useT } from '@/i18n';
import { Input } from '@/components/ui/input';

type Results = {
  customers: { id: number; nameTe: string; nameEn: string; pageNumber: number; currentBalance: number }[];
  entries: { id: number; date: string; invoiceNo: string | null; amount: number; customerId: number }[];
};

const EMPTY_RESULTS: Results = { customers: [], entries: [] };

/**
 * True for any element that counts as "the user is typing text" -- "/" must be
 * left alone there instead of throwing a search dialog over a shopkeeper mid
 * keystroke (e.g. a remark or invoice number that happens to contain "/").
 */
function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement
    || target instanceof HTMLTextAreaElement
    || target instanceof HTMLSelectElement
    || (target instanceof HTMLElement && target.isContentEditable)
  );
}

/**
 * Opened by pressing "/" anywhere outside a text field, closed with Escape or a
 * click on the backdrop. Searches customers and entries at once (Task 8's
 * `GET /api/search`). A real modal dialog, not a div with a click handler: it
 * carries `role="dialog"` + `aria-modal` + a translated accessible name, and
 * focus moves into the search field the moment it opens.
 */
export function GlobalSearch() {
  const { t, lang } = useT();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Results>(EMPTY_RESULTS);
  const [searchFailed, setSearchFailed] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    setQ('');
    setResults(EMPTY_RESULTS);
    setSearchFailed(false);
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === '/' && !isTypingTarget(e.target)) {
        e.preventDefault();
        setOpen(true);
      } else if (e.key === 'Escape') {
        close();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);

  // Focus moves into the dialog the moment it opens -- runs after the dialog
  // (and its input) has actually mounted, not before.
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!q.trim()) {
      setResults(EMPTY_RESULTS);
      setSearchFailed(false);
      return;
    }
    const id = setTimeout(() => {
      api.get<Results>(`/api/search?q=${encodeURIComponent(q)}`).then(
        (r) => {
          setResults(r);
          setSearchFailed(false);
        },
        () => {
          setResults(EMPTY_RESULTS);
          setSearchFailed(true);
        },
      );
    }, 150);
    return () => clearTimeout(id);
  }, [q]);

  if (!open) return null;

  const hasResults = results.customers.length > 0 || results.entries.length > 0;

  return (
    <div className="fixed inset-0 z-50 bg-black/40 p-8" onClick={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('search.title')}
        className="mx-auto max-w-xl rounded-lg border border-paper-edge bg-paper p-4"
        onClick={(e) => e.stopPropagation()}
      >
        <Input
          ref={inputRef}
          data-testid="global-search"
          aria-label={t('search.title')}
          placeholder={t('common.search')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <ul className="mt-3 max-h-96 overflow-y-auto font-book">
          {results.customers.map((c) => (
            <li key={`c${c.id}`}>
              <button
                type="button"
                className="flex w-full justify-between px-2 py-2 text-left hover:bg-brand/10"
                onClick={() => {
                  navigate(`/ledger/${c.id}`);
                  close();
                }}
              >
                <span>{lang === 'en' ? c.nameEn : c.nameTe} · p.{c.pageNumber}</span>
                <span className="tabular-nums">{formatBalance(c.currentBalance, t('ledger.credit'))}</span>
              </button>
            </li>
          ))}
          {results.entries.map((e) => (
            <li key={`e${e.id}`}>
              <button
                type="button"
                className="flex w-full justify-between px-2 py-2 text-left text-ink-soft hover:bg-brand/10"
                onClick={() => {
                  navigate(`/ledger/${e.customerId}`);
                  close();
                }}
              >
                <span>{e.invoiceNo ?? formatDate(e.date)}</span>
                <span className="tabular-nums">{formatINR(e.amount)}</span>
              </button>
            </li>
          ))}
        </ul>
        {q.trim() && !hasResults && !searchFailed && (
          <p className="py-3 text-center text-sm text-ink-soft">{t('search.noResults')}</p>
        )}
        {searchFailed && <p className="py-3 text-center text-sm text-due">{t('entry.searchFailed')}</p>}
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { formatBalance } from '@/lib/format';
import { useT } from '@/i18n';
import { Input } from '@/components/ui/input';

export type PickedCustomer = {
  id: number; nameTe: string; nameEn: string; pageNumber: number; currentBalance: number;
};

/**
 * Searches Telugu and English together. Enter picks the highlighted match;
 * with no match, Enter takes the "create" option so entry never stalls.
 *
 * `onPick` takes `PickedCustomer | null` -- clearing a selection (the shopkeeper
 * types over an already-picked name) is a real, admitted case in the type, not a
 * `null as never` lie told to the compiler for a case the prop's type didn't allow.
 *
 * `query`/`onQueryChange` lift the typed search text to the parent: `DailySheet`'s
 * `resetRow()` (Esc, a successful save) must be able to clear a half-typed name even
 * though this component owns the dropdown/matches state around it.
 */
export function CustomerPicker({
  value, onPick, onCreate, inputRef, query, onQueryChange,
}: {
  value: PickedCustomer | null;
  onPick: (c: PickedCustomer | null) => void;
  onCreate: (name: string) => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  query: string;
  onQueryChange: (q: string) => void;
}) {
  const { t, lang } = useT();
  const [matches, setMatches] = useState<PickedCustomer[]>([]);
  const [highlight, setHighlight] = useState(0);
  // Distinguishes "nothing matched" from "we couldn't ask the server". Conflating the
  // two would offer "+ create new customer" on a network hiccup just as readily as on
  // a genuine no-match -- the same phantom-account outcome the search-filtering bug
  // caused, just triggered by a rejection instead of an over-eager client-side filter.
  const [searchFailed, setSearchFailed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setMatches([]);
      setSearchFailed(false);
      return;
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      api
        .get<PickedCustomer[]>(`/api/customers?query=${encodeURIComponent(q)}`)
        .then((cs) => {
          // Trust the server: `GET /api/customers?query=` already searches nameTe,
          // nameEn, mobile, AND village. Re-filtering here to name-only would throw
          // away a real match (e.g. disambiguating by mobile number) and wrongly
          // offer to create a duplicate/phantom customer instead.
          setMatches(cs);
          setHighlight(0);
          setSearchFailed(false);
        })
        .catch(() => {
          setMatches([]);
          setSearchFailed(true);
        });
    }, 120);
  }, [query]);

  const label = (c: PickedCustomer) => (lang === 'en' ? c.nameEn : c.nameTe);

  function handleKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.ctrlKey && e.key === 'Enter') {
      // Ctrl+Enter belongs to the sheet's save shortcut, not this dropdown -- let it
      // bubble untouched so the form's onKeyDown handler can save from this field too.
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlight((h) => Math.min(h + 1, matches.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      // Stop here: this Enter belongs to the dropdown (pick the highlighted match,
      // or take the "create" option), not to the sheet's Enter-to-advance handler
      // listening further up the form. Letting it bubble would risk the outer
      // handler treating this same keypress as "move to the next field" before
      // the pick/create above has actually landed.
      e.stopPropagation();
      if (matches[highlight]) {
        onPick(matches[highlight]);
        onQueryChange('');
        setMatches([]);
      } else if (query.trim() && !searchFailed) {
        // Do NOT offer/accept "create" on a failed search -- the customer may well
        // already exist and we simply couldn't ask.
        onCreate(query.trim());
        onQueryChange('');
      }
    }
  }

  return (
    <div className="relative">
      <Input
        ref={inputRef}
        data-testid="customer"
        aria-label={t('entry.customer')}
        value={value ? label(value) : query}
        onChange={(e) => {
          onQueryChange(e.target.value);
          if (value) onPick(null);
        }}
        onKeyDown={handleKey}
        placeholder={t('entry.customer')}
        autoComplete="off"
      />
      {!value && query.trim() && (
        <ul className="absolute z-10 mt-1 w-full rounded-md border border-paper-edge bg-paper shadow-lg">
          {matches.map((c, i) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => { onPick(c); onQueryChange(''); }}
                className={`flex w-full justify-between px-3 py-2 text-left ${
                  i === highlight ? 'bg-brand/10' : ''
                }`}
              >
                <span>{label(c)} · p.{c.pageNumber}</span>
                <span className={c.currentBalance > 0 ? 'text-due' : 'text-brand'}>
                  {formatBalance(c.currentBalance, t('ledger.credit'))}
                </span>
              </button>
            </li>
          ))}
          {matches.length === 0 && !searchFailed && (
            <li>
              <button
                type="button"
                data-testid="create-customer"
                onClick={() => { onCreate(query.trim()); onQueryChange(''); }}
                className="w-full px-3 py-2 text-left text-brand"
              >
                + {t('entry.newCustomer')}: {query}
              </button>
            </li>
          )}
          {searchFailed && (
            <li className="px-3 py-2 text-left text-due">{t('entry.searchFailed')}</li>
          )}
        </ul>
      )}
    </div>
  );
}

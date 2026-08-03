import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/format';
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
 */
export function CustomerPicker({
  value, onPick, onCreate, inputRef,
}: {
  value: PickedCustomer | null;
  onPick: (c: PickedCustomer | null) => void;
  onCreate: (name: string) => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}) {
  const { t, lang } = useT();
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<PickedCustomer[]>([]);
  const [highlight, setHighlight] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setMatches([]);
      return;
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      api
        .get<PickedCustomer[]>(`/api/customers?query=${encodeURIComponent(q)}`)
        .then((cs) => {
          // The server already filters by query, but this screen's correctness --
          // notably "offer to create when nothing matches" -- must not depend on
          // that alone. Filtering again here on the exact text typed keeps the
          // dropdown honest even against a search endpoint that returns a broader
          // candidate set (e.g. a fuzzy or paginated backend).
          const needle = q.toLowerCase();
          const filtered = cs.filter(
            (c) => c.nameTe.includes(q) || c.nameEn.toLowerCase().includes(needle),
          );
          setMatches(filtered);
          setHighlight(0);
        });
    }, 120);
  }, [query]);

  const label = (c: PickedCustomer) => (lang === 'en' ? c.nameEn : c.nameTe);

  function handleKey(e: React.KeyboardEvent<HTMLInputElement>) {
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
        setQuery('');
        setMatches([]);
      } else if (query.trim()) {
        onCreate(query.trim());
        setQuery('');
      }
    }
  }

  return (
    <div className="relative">
      <Input
        ref={inputRef}
        aria-label="customer"
        value={value ? label(value) : query}
        onChange={(e) => {
          setQuery(e.target.value);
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
                onClick={() => { onPick(c); setQuery(''); }}
                className={`flex w-full justify-between px-3 py-2 text-left ${
                  i === highlight ? 'bg-brand/10' : ''
                }`}
              >
                <span>{label(c)} · p.{c.pageNumber}</span>
                <span className={c.currentBalance > 0 ? 'text-due' : 'text-brand'}>
                  {formatINR(c.currentBalance)}
                </span>
              </button>
            </li>
          ))}
          {matches.length === 0 && (
            <li>
              <button
                type="button"
                onClick={() => { onCreate(query.trim()); setQuery(''); }}
                className="w-full px-3 py-2 text-left text-brand"
              >
                + {t('entry.newCustomer')}: {query}
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

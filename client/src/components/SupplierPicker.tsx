import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/format';
import { useT } from '@/i18n';
import { Input } from '@/components/ui/input';

export type PickedSupplier = {
  id: number; name: string; currentBalance: number;
};

/**
 * The purchase-side counterpart of CustomerPicker: type a mill's name, pick the match,
 * or create it inline so recording a delivery never stalls on missing master data.
 *
 * Suppliers carry ONE name (not the Telugu/English pair customers do), so there is no
 * script-detection here -- what the shopkeeper types is the name, whichever script the
 * mill prints on its invoice.
 *
 * The balance shown next to a match is what the SHOP OWES that supplier, the mirror of
 * the customer dropdown's "what they owe us".
 */
export function SupplierPicker({
  value, onPick, onCreate, inputRef, query, onQueryChange,
}: {
  value: PickedSupplier | null;
  onPick: (s: PickedSupplier | null) => void;
  onCreate: (name: string) => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  query: string;
  onQueryChange: (q: string) => void;
}) {
  const { t } = useT();
  const [matches, setMatches] = useState<PickedSupplier[]>([]);
  const [highlight, setHighlight] = useState(0);
  // Same distinction CustomerPicker draws: "nothing matched" must never be conflated
  // with "we couldn't ask", or a network hiccup silently offers to create a duplicate
  // supplier that already exists.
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
        .get<PickedSupplier[]>(`/api/suppliers?query=${encodeURIComponent(q)}`)
        .then((ss) => {
          setMatches(ss);
          setHighlight(0);
          setSearchFailed(false);
        })
        .catch(() => {
          setMatches([]);
          setSearchFailed(true);
        });
    }, 120);
  }, [query]);

  function handleKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.ctrlKey && e.key === 'Enter') return; // belongs to the sheet's save shortcut
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlight((h) => Math.min(h + 1, matches.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (matches[highlight]) {
        onPick(matches[highlight]);
        onQueryChange('');
        setMatches([]);
      } else if (query.trim() && !searchFailed) {
        onCreate(query.trim());
        onQueryChange('');
      }
    }
  }

  return (
    <div className="relative">
      <Input
        ref={inputRef}
        data-testid="supplier"
        aria-label={t('purchase.supplier')}
        value={value ? value.name : query}
        onChange={(e) => {
          onQueryChange(e.target.value);
          if (value) onPick(null);
        }}
        onKeyDown={handleKey}
        placeholder={t('purchase.supplier')}
        autoComplete="off"
      />
      {!value && query.trim() && (
        <ul className="absolute z-10 mt-1 w-full rounded-md border border-paper-edge bg-paper shadow-lg">
          {matches.map((s, i) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => { onPick(s); onQueryChange(''); }}
                className={`flex w-full justify-between px-3 py-2 text-left ${
                  i === highlight ? 'bg-brand/10' : ''
                }`}
              >
                <span>{s.name}</span>
                <span className={s.currentBalance > 0 ? 'text-due' : 'text-brand'}>
                  {formatINR(s.currentBalance)}
                </span>
              </button>
            </li>
          ))}
          {matches.length === 0 && !searchFailed && (
            <li>
              <button
                type="button"
                data-testid="create-supplier"
                onClick={() => { onCreate(query.trim()); onQueryChange(''); }}
                className="w-full px-3 py-2 text-left text-brand"
              >
                + {t('purchase.newSupplier')}: {query}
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

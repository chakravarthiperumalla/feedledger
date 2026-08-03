import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ServerDownError } from '@/lib/api';
import { formatBalance } from '@/lib/format';
import { useT } from '@/i18n';
import { BookPage } from '@/components/book/BookPage';
import { SectionHeading } from '@/components/book/SectionHeading';
import { DottedLeader } from '@/components/book/DottedLeader';
import { Button } from '@/components/ui/button';

type IndexCustomer = {
  id: number; nameTe: string; nameEn: string;
  pageNumber: number; currentBalance: number; village?: string | null;
};
type Section = { section: string; customers: IndexCustomer[] };

/** The two ways this fetch can end up without sections to show. */
type LoadError = 'down' | 'unknown';

export function IndexLadder() {
  const { t, lang } = useT();
  const navigate = useNavigate();
  const [script, setScript] = useState<'te' | 'en'>(lang);
  const [sections, setSections] = useState<Section[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<LoadError | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    api.get<{ sections: Section[] }>(`/api/index?script=${script}`).then(
      (d) => {
        if (cancelled) return;
        setSections(d.sections);
        // `cur` may be a letter from the *previous* script (e.g. Telugu 'క' has no
        // counterpart at all in the English ladder, and even a letter that exists in
        // both can be empty on one side). Keeping it via a bare `cur ?? ...` fallback
        // would filter `shown` down to nothing and leave the page blank after a script
        // switch. Re-validate the active letter against the freshly loaded sections
        // every time, and only fall back to the first non-empty section when it no
        // longer holds up.
        setActive((cur) => {
          const stillValid = cur != null
            && d.sections.some((s) => s.section === cur && s.customers.length > 0);
          return stillValid ? cur : (d.sections.find((s) => s.customers.length)?.section ?? null);
        });
      },
      (err) => {
        if (cancelled) return;
        // Left unhandled, this would reject silently -- an empty letter rail and
        // nothing else, no message at all. Same distinction every other page in the
        // app makes: the local service being down is a different, more actionable
        // message than a generic load failure.
        setSections([]);
        setLoadError(err instanceof ServerDownError ? 'down' : 'unknown');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [script]);

  if (loadError) {
    return (
      <div className="rounded-lg border border-paper-edge bg-paper p-6 text-center font-book text-ink-soft shadow-sm">
        {loadError === 'down' ? t('common.serverDown') : t('common.loadError')}
      </div>
    );
  }

  const shown = active ? sections.filter((s) => s.section === active) : sections;
  const loaded = sections.length > 0;
  const totalCustomers = sections.reduce((sum, s) => sum + s.customers.length, 0);
  // A shopkeeper's very first day: the ladder has loaded, every letter is a real
  // page, but nothing has been written on any of them yet. Rendering all 34 (or 27)
  // empty sections one after another would be a wall of nothing; say so instead.
  const isEmpty = loaded && totalCustomers === 0;

  return (
    <div className="space-y-4">
      <div className="no-print flex items-center gap-2">
        <Button
          variant={script === 'te' ? 'primary' : 'outline'}
          onClick={() => setScript('te')}
        >
          తెలుగు
        </Button>
        <Button
          variant={script === 'en' ? 'primary' : 'outline'}
          onClick={() => setScript('en')}
        >
          English
        </Button>
        <Button variant="ghost" className="ml-auto" onClick={() => window.print()}>
          {t('common.print')}
        </Button>
      </div>

      {/* The letter rail: every page of the book, whether or not it has names on it. */}
      <div className="no-print flex flex-wrap gap-1">
        {sections.map((s) => (
          <button
            key={s.section}
            type="button"
            disabled={s.customers.length === 0}
            onClick={() => setActive(s.section)}
            className={`h-10 min-w-10 rounded font-book text-lg ${
              active === s.section
                ? 'bg-brand text-white'
                : s.customers.length
                  ? 'bg-paper text-ink hover:bg-brand/10'
                  : 'cursor-not-allowed bg-paper/40 text-ink-soft/40'
            }`}
          >
            {s.section}
          </button>
        ))}
      </div>

      {isEmpty ? (
        <BookPage title={t('nav.index')}>
          <p className="py-6 text-center text-ink-soft">{t('index.empty')}</p>
        </BookPage>
      ) : (
        shown.map((s) => (
          <BookPage key={s.section} title={t('nav.index')} className="print:break-after-page">
            <SectionHeading
              letter={s.section}
              caption={`${s.customers.length} ${t('dashboard.customers')}`}
            />
            <div className="mt-3">
              {s.customers.map((c) => (
                <DottedLeader
                  key={c.id}
                  left={script === 'en' ? c.nameEn : c.nameTe}
                  right={formatBalance(c.currentBalance, t('ledger.credit'))}
                  meta={`p.${c.pageNumber}`}
                  muted={c.currentBalance === 0}
                  onClick={() => navigate(`/ledger/${c.id}`)}
                />
              ))}
            </div>
          </BookPage>
        ))
      )}
    </div>
  );
}

import { useEffect, useId, useState } from 'react';
import { api, ApiError, ServerDownError } from '@/lib/api';
import { formatINR } from '@/lib/format';
import { useT } from '@/i18n';
import { BookPage } from '@/components/book/BookPage';
import { LedgerTable, type Column } from '@/components/book/LedgerTable';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Product = {
  id: number; company: string; name: string; size: string;
  bagWeightKg: number; lastRate: number; active: boolean;
};

const EMPTY = { company: '', name: '', size: '', bagWeightKg: '', lastRate: '' };
type FieldName = keyof typeof EMPTY;

/**
 * Field labels for the add-form. The brief's reference rendered these with
 * `placeholder={k}` / `aria-label={k}` -- raw English property names like
 * `bagWeightKg` shown directly to a Telugu-first, non-technical shopkeeper.
 * Every one of these now goes through useT() with a real translated label,
 * matching the pattern already established in DailySheet.
 */
const FORM_FIELDS: { name: FieldName; labelKey: string }[] = [
  { name: 'company', labelKey: 'products.company' },
  { name: 'name', labelKey: 'products.name' },
  { name: 'size', labelKey: 'products.size' },
  { name: 'bagWeightKg', labelKey: 'products.bagWeightKg' },
  { name: 'lastRate', labelKey: 'ledger.rate' },
];

/** The ways loading the product list can end up without rows to show. */
type LoadError = 'down' | 'unknown';

export function Products() {
  const { t } = useT();
  const [products, setProducts] = useState<Product[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<LoadError | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const errorId = useId();

  const load = () =>
    api.get<Product[]>('/api/products?all=true').then(
      (ps) => {
        setProducts(ps);
        setLoadError(null);
      },
      (err) => setLoadError(err instanceof ServerDownError ? 'down' : 'unknown'),
    );

  useEffect(() => {
    setLoading(true);
    load().finally(() => setLoading(false));
  }, []);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!form.company.trim() || !form.name.trim() || !form.size.trim() || !form.bagWeightKg.trim()) {
      setError(t('common.requiredFields'));
      return;
    }
    setSaving(true);
    try {
      await api.post('/api/products', {
        company: form.company.trim(),
        name: form.name.trim(),
        size: form.size.trim(),
        bagWeightKg: Number(form.bagWeightKg),
        lastRate: Number(form.lastRate || 0),
      });
      setForm(EMPTY);
      await load();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DUPLICATE') setError(t('products.duplicate'));
      else if (err instanceof ServerDownError) setError(t('common.serverDown'));
      else setError(t('common.saveError'));
    } finally {
      setSaving(false);
    }
  }

  const columns: Column<Product>[] = [
    { key: 'company', header: t('products.company'), render: (p) => p.company },
    { key: 'name', header: t('entry.feed'), render: (p) => `${p.name} ${p.size}` },
    { key: 'weight', header: t('products.bagWeightKg'), align: 'right', render: (p) => p.bagWeightKg },
    { key: 'rate', header: t('ledger.rate'), align: 'right', render: (p) => formatINR(p.lastRate) },
  ];

  if (loading) return <p className="font-book text-ink-soft">{t('common.loading')}</p>;

  return (
    <BookPage title={t('nav.products')}>
      {loadError ? (
        <p className="py-6 text-center font-book text-due">
          {loadError === 'down' ? t('common.serverDown') : t('common.loadError')}
        </p>
      ) : (
        <LedgerTable columns={columns} rows={products} empty={t('ledger.noEntries')} voidedLabel={t('ledger.voided')} />
      )}

      <form onSubmit={add} className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-6">
        {FORM_FIELDS.map((f) => (
          <Input
            key={f.name}
            aria-label={t(f.labelKey)}
            placeholder={t(f.labelKey)}
            aria-describedby={error ? errorId : undefined}
            type={f.name === 'bagWeightKg' || f.name === 'lastRate' ? 'number' : 'text'}
            value={form[f.name]}
            onChange={(e) => setForm({ ...form, [f.name]: e.target.value })}
          />
        ))}
        <Button type="submit" disabled={saving}>{t('common.add')}</Button>
      </form>
      {error && (
        <p id={errorId} role="alert" className="mt-2 text-due">
          {error}
        </p>
      )}
    </BookPage>
  );
}

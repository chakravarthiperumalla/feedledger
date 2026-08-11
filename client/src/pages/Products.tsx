import { useEffect, useId, useState } from 'react';
import { api, ApiError, ServerDownError } from '@/lib/api';
import { useT } from '@/i18n';
import { BookPage } from '@/components/book/BookPage';
import { LedgerTable, type Column } from '@/components/book/LedgerTable';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Product = {
  id: number; company: string; name: string; size: string;
  bagWeightKg: number; unit: string; productCode: string | null;
  currentStock: number; minimumStock: number; active: boolean;
};

/**
 * No price field, deliberately. The feed master describes the product -- what it is, how
 * heavy a bag is, how much is in the shed -- and holds no sale rate for a transaction to
 * inherit. The rate is typed per sale on the day sheet.
 */
const EMPTY = {
  company: '', name: '', size: '', bagWeightKg: '',
  unit: 'BAG', productCode: '', currentStock: '', minimumStock: '',
};
type FieldName = keyof typeof EMPTY;
const NUMERIC_FIELDS: FieldName[] = ['bagWeightKg', 'currentStock', 'minimumStock'];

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
  { name: 'unit', labelKey: 'products.unit' },
  { name: 'productCode', labelKey: 'products.productCode' },
  { name: 'currentStock', labelKey: 'products.currentStock' },
  { name: 'minimumStock', labelKey: 'products.minimumStock' },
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
        unit: form.unit.trim() || 'BAG',
        // Omitted rather than sent as '' when blank: the server stores a blank code as
        // NULL so several unnamed feeds can coexist under the UNIQUE column.
        ...(form.productCode.trim() ? { productCode: form.productCode.trim() } : {}),
        currentStock: Number(form.currentStock || 0),
        minimumStock: Number(form.minimumStock || 0),
      });
      setForm(EMPTY);
      await load();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DUPLICATE_CODE') setError(t('products.duplicateCode'));
      else if (err instanceof ApiError && err.code === 'DUPLICATE') setError(t('products.duplicate'));
      else if (err instanceof ServerDownError) setError(t('common.serverDown'));
      else setError(t('common.saveError'));
    } finally {
      setSaving(false);
    }
  }

  const columns: Column<Product>[] = [
    { key: 'company', header: t('products.company'), render: (p) => p.company },
    { key: 'name', header: t('entry.feed'), render: (p) => `${p.name} ${p.size}` },
    { key: 'code', header: t('products.productCode'), render: (p) => p.productCode ?? '' },
    { key: 'weight', header: t('products.bagWeightKg'), align: 'right', render: (p) => p.bagWeightKg },
    { key: 'unit', header: t('products.unit'), render: (p) => p.unit },
    {
      key: 'stock', header: t('products.currentStock'), align: 'right',
      // Below the minimum is the one thing on this screen worth interrupting for: it is
      // the cue to reorder. Marked with words too, not colour alone, so it survives a
      // black-and-white print of the feed list and is announced by a screen reader.
      //
      // A minimum of 0 means "no reorder level set for this feed", NOT "reorder at zero"
      // -- without that guard every feed the shop has never set a level for (the default)
      // sits permanently flagged, and a warning shown on every row warns about nothing.
      render: (p) =>
        p.minimumStock > 0 && p.currentStock <= p.minimumStock ? (
          <span className="font-semibold text-due">
            {p.currentStock} <span className="text-xs">({t('products.lowStock')})</span>
          </span>
        ) : (
          p.currentStock
        ),
    },
    { key: 'minimum', header: t('products.minimumStock'), align: 'right', render: (p) => p.minimumStock },
  ];

  if (loading) return <p className="font-book text-ink-soft">{t('common.loading')}</p>;

  return (
    <BookPage title={t('nav.products')}>
      <p className="mb-3 font-book text-sm text-ink-soft">{t('products.noPrice')}</p>

      {loadError ? (
        <p className="py-6 text-center font-book text-due">
          {loadError === 'down' ? t('common.serverDown') : t('common.loadError')}
        </p>
      ) : (
        <LedgerTable columns={columns} rows={products} empty={t('ledger.noEntries')} voidedLabel={t('ledger.voided')} />
      )}

      <form onSubmit={add} className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-5">
        {FORM_FIELDS.map((f) => (
          <Input
            key={f.name}
            aria-label={t(f.labelKey)}
            placeholder={t(f.labelKey)}
            aria-describedby={error ? errorId : undefined}
            type={NUMERIC_FIELDS.includes(f.name) ? 'number' : 'text'}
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

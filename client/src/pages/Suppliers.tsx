import { useEffect, useId, useState } from 'react';
import { api, ApiError, ServerDownError } from '@/lib/api';
import { formatINR } from '@/lib/format';
import { useT } from '@/i18n';
import { BookPage } from '@/components/book/BookPage';
import { LedgerTable, type Column } from '@/components/book/LedgerTable';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Supplier = {
  id: number; name: string; mobile: string | null; address: string | null;
  gstin: string | null; openingBalance: number; currentBalance: number; status: string;
};

const EMPTY = { name: '', mobile: '', address: '', gstin: '', openingBalance: '' };
type FieldName = keyof typeof EMPTY;

const FORM_FIELDS: { name: FieldName; labelKey: string }[] = [
  { name: 'name', labelKey: 'supplier.name' },
  { name: 'mobile', labelKey: 'common.mobile' },
  { name: 'address', labelKey: 'supplier.address' },
  { name: 'gstin', labelKey: 'customer.gstin' },
  { name: 'openingBalance', labelKey: 'supplier.openingBalance' },
];

/**
 * The supplier list, with what the shop owes each one. Suppliers can also be created
 * inline from the purchase sheet -- this screen exists for the details that entry
 * shortcut cannot capture (mobile, address, GSTIN, an opening balance carried over
 * from the paper book).
 */
export function Suppliers() {
  const { t } = useT();
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<'down' | 'unknown' | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const errorId = useId();

  const load = () =>
    api.get<Supplier[]>('/api/suppliers').then(
      (ss) => { setSuppliers(ss); setLoadError(null); },
      (err) => setLoadError(err instanceof ServerDownError ? 'down' : 'unknown'),
    );

  useEffect(() => {
    setLoading(true);
    load().finally(() => setLoading(false));
  }, []);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!form.name.trim()) {
      setError(t('common.requiredFields'));
      return;
    }
    setSaving(true);
    try {
      await api.post('/api/suppliers', {
        name: form.name.trim(),
        mobile: form.mobile.trim() || undefined,
        address: form.address.trim() || undefined,
        gstin: form.gstin.trim() || undefined,
        openingBalance: Number(form.openingBalance || 0),
      });
      setForm(EMPTY);
      await load();
    } catch (err) {
      if (err instanceof ServerDownError) setError(t('common.serverDown'));
      else if (err instanceof ApiError) setError(t('common.saveError'));
      else setError(t('common.saveError'));
    } finally {
      setSaving(false);
    }
  }

  const columns: Column<Supplier>[] = [
    { key: 'name', header: t('supplier.name'), render: (s) => s.name },
    { key: 'mobile', header: t('common.mobile'), render: (s) => s.mobile ?? '' },
    { key: 'address', header: t('supplier.address'), render: (s) => s.address ?? '' },
    {
      key: 'balance', header: t('supplier.owed'), align: 'right',
      render: (s) => (
        <span className={s.currentBalance > 0 ? 'text-due' : 'text-brand'}>
          {formatINR(s.currentBalance)}
        </span>
      ),
    },
  ];

  if (loading) return <p className="font-book text-ink-soft">{t('common.loading')}</p>;

  return (
    <BookPage title={t('supplier.title')}>
      {loadError ? (
        <p className="py-6 text-center font-book text-due">
          {loadError === 'down' ? t('common.serverDown') : t('common.loadError')}
        </p>
      ) : (
        <LedgerTable columns={columns} rows={suppliers} empty={t('supplier.none')} voidedLabel={t('ledger.voided')} />
      )}

      <form onSubmit={add} className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-6">
        {FORM_FIELDS.map((f) => (
          <Input
            key={f.name}
            data-testid={`supplier-${f.name}`}
            aria-label={t(f.labelKey)}
            placeholder={t(f.labelKey)}
            aria-describedby={error ? errorId : undefined}
            type={f.name === 'openingBalance' ? 'number' : 'text'}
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

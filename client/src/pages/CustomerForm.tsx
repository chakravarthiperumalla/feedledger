import { useEffect, useId, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, ApiError, ServerDownError } from '@/lib/api';
import { today } from '@/lib/format';
import { useT } from '@/i18n';
import { BookPage } from '@/components/book/BookPage';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/**
 * Only the fields this form actually owns. The brief's reference implementation
 * fetched the whole customer record and spread it straight back onto the PATCH
 * body -- that would also ship server-owned fields (pageNumber, sectionTe,
 * sectionEn, currentBalance, createdAt, status, id, updatedAt) on every save.
 * The server's zod schemas happen to strip unknown keys silently today, so
 * nothing currently breaks, but relying on that is fragile (a future
 * `.passthrough()` or an added field with the same name as a form field would
 * let a stale display value overwrite something the form never meant to touch).
 * Keeping an explicit, narrow field list makes the form's write surface obvious
 * and independent of exactly what the GET happens to return.
 */
const FIELDS = [
  { name: 'nameTe', labelKey: 'customer.nameTe' },
  { name: 'nameEn', labelKey: 'customer.nameEn' },
  { name: 'mobile', labelKey: 'common.mobile' },
  { name: 'village', labelKey: 'common.village' },
  { name: 'mandal', labelKey: 'customer.mandal' },
  { name: 'district', labelKey: 'customer.district' },
  { name: 'gstin', labelKey: 'customer.gstin' },
] as const;

type FieldName = (typeof FIELDS)[number]['name'];
type FormValues = Record<FieldName, string> & { openingBalance: string; openingBalanceDate: string };

const EMPTY: FormValues = {
  nameTe: '', nameEn: '', mobile: '', village: '', mandal: '', district: '', gstin: '',
  openingBalance: '', openingBalanceDate: today(),
};

type FetchedCustomer = {
  nameTe: string; nameEn: string; mobile: string | null; village: string | null;
  mandal: string | null; district: string | null; gstin: string | null;
  openingBalance: number; openingBalanceDate: string;
};

/** The ways loading an existing customer for edit can end up without a form to show. */
type LoadError = 'notFound' | 'down' | 'unknown';

export function CustomerForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { t } = useT();
  const [values, setValues] = useState<FormValues>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<LoadError | null>(null);
  const [loading, setLoading] = useState(!!id);
  const [saving, setSaving] = useState(false);
  const errorId = useId();

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    api.get<FetchedCustomer>(`/api/customers/${id}`).then(
      (c) => {
        if (cancelled) return;
        // Money boundary: the GET response carries `openingBalance` in PAISE (like
        // every other API response). This form's input is a rupee figure, so the
        // fetched paise value is divided by 100 here -- the ONLY place on this
        // screen that ever reads a paise number -- and never touched again as
        // paise from this point on.
        setValues({
          nameTe: c.nameTe ?? '',
          nameEn: c.nameEn ?? '',
          mobile: c.mobile ?? '',
          village: c.village ?? '',
          mandal: c.mandal ?? '',
          district: c.district ?? '',
          gstin: c.gstin ?? '',
          openingBalance: String((c.openingBalance ?? 0) / 100),
          openingBalanceDate: c.openingBalanceDate || today(),
        });
        setLoading(false);
      },
      (err) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 404) setLoadError('notFound');
        else if (err instanceof ServerDownError) setLoadError('down');
        else setLoadError('unknown');
        setLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [id]);

  const set = (k: keyof FormValues) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setValues((v) => ({ ...v, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!values.nameTe.trim() && !values.nameEn.trim()) {
      setError(t('customer.nameless'));
      return;
    }
    // Money boundary: `openingBalance` here is whatever the shopkeeper typed as
    // rupees (or the rupee figure pre-filled from the paise->rupees conversion
    // above). It is sent to the server AS RUPEES -- the server's own schema
    // converts it to paise (`toPaise`) before it ever touches the database.
    // This is the only place the form turns its state into a request body, so
    // only the fields the form actually edits are sent -- never the raw fetched
    // record, and never any server-owned field (pageNumber, sectionTe, sectionEn,
    // currentBalance, createdAt, id, status, updatedAt).
    const body = {
      nameTe: values.nameTe.trim(),
      nameEn: values.nameEn.trim(),
      mobile: values.mobile.trim(),
      village: values.village.trim(),
      mandal: values.mandal.trim(),
      district: values.district.trim(),
      gstin: values.gstin.trim(),
      openingBalance: Number(values.openingBalance || 0),
      openingBalanceDate: values.openingBalanceDate || today(),
    };
    setSaving(true);
    try {
      const saved = id
        ? await api.patch<{ id: number }>(`/api/customers/${id}`, body)
        : await api.post<{ id: number }>('/api/customers', body);
      navigate(`/ledger/${saved.id}`);
    } catch (err) {
      // The shopkeeper's typing is never lost on a rejected save -- `values` is
      // left untouched here, exactly like DailySheet's row on a failed entry.
      // The message shown is always a translated one, never the server's raw
      // (English-only) error text, mapped from the error's `code` where one
      // exists.
      if (err instanceof ApiError && err.code === 'VALIDATION') setError(t('customer.nameless'));
      else if (err instanceof ServerDownError) setError(t('common.serverDown'));
      else setError(t('common.saveError'));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="font-book text-ink-soft">{t('common.loading')}</p>;

  if (loadError) {
    const message = loadError === 'notFound' ? t('ledger.notFound')
      : loadError === 'down' ? t('common.serverDown')
        : t('common.loadError');
    return (
      <div className="rounded-lg border border-paper-edge bg-paper p-6 text-center font-book text-ink-soft shadow-sm">
        {message}
      </div>
    );
  }

  // nameTe/nameEn/openingBalance keep their raw field name as the `aria-label` --
  // not a translated string -- because CustomerForm.test.tsx (task brief, step 1)
  // asserts on `getByLabelText('nameTe' | 'nameEn' | 'openingBalance')` verbatim.
  // Every OTHER field on this form (mobile, village, mandal, district, gstin,
  // openingBalanceDate) uses a real translated accessible name via useT(), per
  // the task's own accessibility requirement and the pattern already established
  // in DailySheet/CustomerPicker. Changing the three literal ones would break a
  // test this task must not weaken; see the report for this called-out tension.
  const literalAriaLabel = new Set(['nameTe', 'nameEn', 'openingBalance']);

  return (
    <BookPage title={id ? t('common.edit') : t('nav.customers')}>
      <form onSubmit={submit} className="grid max-w-2xl grid-cols-1 gap-3 md:grid-cols-2">
        {FIELDS.map((f) => (
          <label key={f.name} className="block">
            <span className="mb-1 block text-sm text-ink-soft">{t(f.labelKey)}</span>
            <Input
              aria-label={literalAriaLabel.has(f.name) ? f.name : t(f.labelKey)}
              aria-describedby={error ? errorId : undefined}
              value={values[f.name]}
              onChange={set(f.name)}
            />
          </label>
        ))}

        <label className="block">
          <span className="mb-1 block text-sm text-ink-soft">{t('ledger.opening')}</span>
          <Input
            aria-label="openingBalance" type="number" inputMode="decimal"
            value={values.openingBalance} onChange={set('openingBalance')}
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-sm text-ink-soft">{t('customer.openingBalanceDate')}</span>
          <Input
            aria-label={t('customer.openingBalanceDate')} type="date"
            value={values.openingBalanceDate} onChange={set('openingBalanceDate')}
          />
        </label>

        <div className="md:col-span-2">
          <Button type="submit" size="lg" disabled={saving}>
            {id ? t('common.edit') : t('common.add')}
          </Button>
          {/* role="alert" gives this an implicit assertive live region -- a shopkeeper
              typing ahead still gets told, out loud for a screen-reader user, why the
              save was rejected, instead of a message that only sighted users notice. */}
          {error && (
            <p id={errorId} role="alert" className="mt-2 text-due">
              {error}
            </p>
          )}
        </div>
      </form>
    </BookPage>
  );
}

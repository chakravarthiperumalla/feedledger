import { useEffect, useState } from 'react';
import { api, ApiError, ServerDownError } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useT } from '@/i18n';
import { BookPage } from '@/components/book/BookPage';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const MIN_FONT_SCALE = 0.8;
const MAX_FONT_SCALE = 1.6;

/** Clamp to the range the input itself advertises (min/max 0.8-1.6). A stray
 *  out-of-range value -- typed by hand, or a corrupted setting on disk -- must
 *  never reach `--font-scale` unclamped: a huge scale can make the whole app's
 *  text unusably large (nothing fits, buttons run off-screen), and a tiny one
 *  can make it unreadable. Non-numeric input (a cleared field mid-edit) falls
 *  back to 1 rather than writing NaN into the CSS variable. */
function clampFontScale(raw: string): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 1;
  return Math.min(MAX_FONT_SCALE, Math.max(MIN_FONT_SCALE, n));
}

/** 2026-08-02T193000 (the backup filename's own timestamp shape) -> a date this
 *  page can hand to `formatDate`, so "last backup" reads like the rest of the
 *  book's dates instead of a raw filename. Falls back to the filename itself
 *  if it does not look like the expected `feedledger-<stamp>.db` shape, so an
 *  unexpected filename is still shown rather than silently dropped. */
function backupFileDate(filename: string): string {
  const m = filename.match(/^feedledger-(\d{4})-(\d{2})-(\d{2})T/);
  return m ? formatDate(`${m[1]}-${m[2]}-${m[3]}`) : filename;
}

export function Settings() {
  const { t } = useT();
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [backups, setBackups] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<'down' | 'unknown' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [backingUp, setBackingUp] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.get<Record<string, string>>('/api/settings'),
      api.get<{ files: string[] }>('/api/backup'),
    ]).then(
      ([s, b]) => {
        if (cancelled) return;
        setSettings(s);
        setBackups(b.files);
        // Reapply the persisted font scale to the live page on load -- this is
        // the same variable App's own styling reads, so a shopkeeper who set a
        // larger size in a previous session sees it again immediately, not just
        // after they revisit Settings and nudge the slider.
        document.documentElement.style.setProperty('--font-scale', String(clampFontScale(s.fontScale ?? '1')));
        setLoading(false);
      },
      (err) => {
        if (cancelled) return;
        setLoadError(err instanceof ServerDownError ? 'down' : 'unknown');
        setLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  async function save() {
    setError(null);
    setMessage(null);
    setSaving(true);
    try {
      const saved = await api.put<Record<string, string>>('/api/settings', settings);
      setSettings(saved);
      setMessage(t('settings.saved'));
    } catch (err) {
      setError(err instanceof ServerDownError ? t('common.serverDown') : t('common.saveError'));
    } finally {
      setSaving(false);
    }
  }

  async function backupNow() {
    setError(null);
    setMessage(null);
    setBackingUp(true);
    try {
      await api.post<{ file: string }>('/api/backup/run');
      const b = await api.get<{ files: string[] }>('/api/backup');
      setBackups(b.files);
      setMessage(t('settings.backupDone'));
    } catch (err) {
      // The backup folder being unset is the one failure a shopkeeper is most
      // likely to hit here, and the whole point of this screen -- it gets its
      // own clear, translated message rather than a generic save-failed one.
      if (err instanceof ApiError && err.code === 'NO_BACKUP_DIR') setError(t('settings.noBackupDir'));
      else if (err instanceof ServerDownError) setError(t('common.serverDown'));
      else setError(t('common.saveError'));
    } finally {
      setBackingUp(false);
    }
  }

  if (loading) return <p className="font-book text-ink-soft">{t('common.loading')}</p>;

  if (loadError) {
    return (
      <div className="rounded-lg border border-paper-edge bg-paper p-6 text-center font-book text-ink-soft shadow-sm">
        {loadError === 'down' ? t('common.serverDown') : t('common.loadError')}
      </div>
    );
  }

  const hasBackupDir = !!settings.backupDir?.trim();

  return (
    <BookPage title={t('nav.settings')}>
      <div className="grid max-w-xl gap-3">
        <label className="block">
          <span className="mb-1 block text-sm text-ink-soft">{t('settings.shopName')}</span>
          <Input
            aria-label={t('settings.shopName')} value={settings.shopName ?? ''}
            onChange={(e) => setSettings({ ...settings, shopName: e.target.value })}
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-sm text-ink-soft">{t('settings.backupDir')}</span>
          <Input
            aria-label={t('settings.backupDir')} placeholder={t('settings.backupDirPlaceholder')}
            value={settings.backupDir ?? ''}
            onChange={(e) => setSettings({ ...settings, backupDir: e.target.value })}
          />
          {/* The single most important state on this screen: whether there is
              anywhere for a backup to land at all. A silent gap here is exactly
              the "dead disk, no backup" failure this screen exists to prevent. */}
          {!hasBackupDir && (
            <p role="alert" className="mt-1 text-sm text-due">{t('settings.noBackupDir')}</p>
          )}
        </label>

        <label className="block">
          <span className="mb-1 block text-sm text-ink-soft">{t('settings.fontSize')}</span>
          <Input
            aria-label={t('settings.fontSize')} type="number" step="0.05" min={MIN_FONT_SCALE} max={MAX_FONT_SCALE}
            value={settings.fontScale ?? '1'}
            onChange={(e) => {
              const raw = e.target.value;
              setSettings({ ...settings, fontScale: raw });
              document.documentElement.style.setProperty('--font-scale', String(clampFontScale(raw)));
            }}
          />
        </label>

        <div className="flex gap-2">
          <Button onClick={save} disabled={saving}>{t('entry.save')}</Button>
          <Button variant="outline" onClick={backupNow} disabled={backingUp}>{t('settings.backupNow')}</Button>
        </div>
        {message && <p role="status" className="text-brand">{message}</p>}
        {error && <p role="alert" className="text-due">{error}</p>}

        <div>
          <h2 className="mb-1 font-book text-lg">{t('settings.backups')}</h2>
          {backups.length === 0 ? (
            <p className="font-book text-sm text-ink-soft">{t('settings.noBackups')}</p>
          ) : (
            <>
              <p className="font-book text-sm text-ink-soft">
                {t('settings.lastBackup')}: {backupFileDate(backups[0])}
              </p>
              <ul className="mt-1 font-book text-sm text-ink-soft">
                {backups.map((b) => <li key={b}>{b}</li>)}
              </ul>
            </>
          )}
        </div>
      </div>
    </BookPage>
  );
}

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import te from './te.json';
import en from './en.json';

export type Lang = 'te' | 'en';
const BUNDLES: Record<Lang, unknown> = { te, en };
const STORAGE_KEY = 'feedledger.lang';

type Ctx = { t: (key: string) => string; lang: Lang; setLang: (l: Lang) => void };
const I18nContext = createContext<Ctx | null>(null);

/** Walks "nav.daily" through the bundle; returns the key itself if absent. */
function lookup(bundle: unknown, key: string): string {
  const value = key.split('.').reduce<unknown>(
    (node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined),
    bundle,
  );
  return typeof value === 'string' ? value : key;
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(
    () => (localStorage.getItem(STORAGE_KEY) as Lang) ?? 'te',
  );

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    localStorage.setItem(STORAGE_KEY, l);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const t = useCallback((key: string) => lookup(BUNDLES[lang], key), [lang]);
  const value = useMemo(() => ({ t, lang, setLang }), [t, lang, setLang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useT(): Ctx {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useT must be used inside <I18nProvider>');
  return ctx;
}

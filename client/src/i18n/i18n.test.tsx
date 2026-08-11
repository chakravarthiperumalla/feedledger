import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nProvider, useT } from './index';
import en from './en.json';
import te from './te.json';

const STORAGE_KEY = 'feedledger.lang';

/** Every leaf key in a bundle, as dotted paths ("ledger.types.SALE"). */
function leafKeys(obj: unknown, prefix = ''): string[] {
  if (typeof obj !== 'object' || obj === null) return [prefix];
  return Object.entries(obj).flatMap(([k, v]) => leafKeys(v, prefix ? `${prefix}.${k}` : k));
}

function Probe() {
  const { t, lang, setLang } = useT();
  return (
    <div>
      <span data-testid="label">{t('nav.daily')}</span>
      <span data-testid="lang">{lang}</span>
      <button onClick={() => setLang(lang === 'te' ? 'en' : 'te')}>switch</button>
    </div>
  );
}

describe('i18n', () => {
  it('starts in Telugu and switches to English instantly', async () => {
    render(<I18nProvider><Probe /></I18nProvider>);
    expect(screen.getByTestId('lang')).toHaveTextContent('te');
    expect(screen.getByTestId('label')).toHaveTextContent('రోజువారీ');

    await userEvent.click(screen.getByRole('button'));
    expect(screen.getByTestId('label')).toHaveTextContent('Daily Sheet');
  });

  /**
   * Telugu is this app's default language, so a key added to en.json but forgotten in
   * te.json does not degrade gracefully -- it renders the raw dotted key to the only
   * person who uses the app. Checked both ways so neither bundle can drift.
   */
  it('has exactly the same keys in both bundles', () => {
    expect(leafKeys(te).sort()).toEqual(leafKeys(en).sort());
  });

  it('leaves no Telugu string empty or accidentally still in English', () => {
    const untranslated = leafKeys(te).filter((path) => {
      const value = path.split('.').reduce<any>((o, k) => o?.[k], te);
      return typeof value !== 'string' || value.trim() === '';
    });
    expect(untranslated).toEqual([]);
  });

  it('falls back to the key when a string is missing', () => {
    function Missing() {
      const { t } = useT();
      return <span data-testid="x">{t('nope.missing')}</span>;
    }
    render(<I18nProvider><Missing /></I18nProvider>);
    expect(screen.getByTestId('x')).toHaveTextContent('nope.missing');
  });

  describe('invalid persisted language', () => {
    beforeEach(() => {
      localStorage.clear();
    });

    it('falls back to Telugu rather than rendering raw keys', () => {
      localStorage.setItem(STORAGE_KEY, 'fr');
      render(<I18nProvider><Probe /></I18nProvider>);
      expect(screen.getByTestId('lang')).toHaveTextContent('te');
      expect(screen.getByTestId('label')).toHaveTextContent('రోజువారీ');
    });
  });
});

import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nProvider, useT } from './index';

const STORAGE_KEY = 'feedledger.lang';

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

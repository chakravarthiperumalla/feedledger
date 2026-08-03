import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from './i18n';
import en from './i18n/en.json';
import te from './i18n/te.json';
import App from './App';

function renderApp() {
  return render(
    <MemoryRouter initialEntries={['/daily']}>
      <I18nProvider>
        <App />
      </I18nProvider>
    </MemoryRouter>,
  );
}

/** Benign responses for whatever DailySheet (mounted at /daily) fetches on its
 *  own, so a test focused on the startup font-scale behaviour isn't tripped up by it. */
function stubFetchWithSettings(settings: Record<string, string>) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.startsWith('/api/settings')) return new Response(JSON.stringify(settings), { status: 200 });
    if (url.startsWith('/api/entries')) {
      return new Response(JSON.stringify({ date: '2026-08-02', entries: [], totals: { sales: 0, collections: 0 } }), { status: 200 });
    }
    if (url.startsWith('/api/products')) return new Response('[]', { status: 200 });
    return new Response('{}', { status: 200 });
  }));
}

describe('App header', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.style.removeProperty('--font-scale');
  });

  afterEach(() => {
    document.documentElement.style.removeProperty('--font-scale');
  });

  it('exposes a translated accessible name for the language toggle, in Telugu by default', () => {
    renderApp();
    expect(screen.getByRole('button', { name: te.header.langToggle })).toBeInTheDocument();
  });

  it('exposes a translated accessible name for the theme toggle, in Telugu by default', () => {
    renderApp();
    expect(screen.getByRole('button', { name: te.header.themeToggle })).toBeInTheDocument();
  });

  it('changes the accessible names when the language is switched', async () => {
    renderApp();
    const langButton = screen.getByRole('button', { name: te.header.langToggle });
    await userEvent.click(langButton);

    expect(screen.getByRole('button', { name: en.header.langToggle })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: en.header.themeToggle })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: te.header.langToggle })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: te.header.themeToggle })).not.toBeInTheDocument();
  });

  it('hides the theme glyph from the accessibility tree so only the accessible name is announced', () => {
    renderApp();
    const themeButton = screen.getByRole('button', { name: te.header.themeToggle });
    const glyph = themeButton.querySelector('[aria-hidden="true"]');
    expect(glyph).not.toBeNull();
  });

  // The customer form (`/customers/new`) is routed in App.tsx but was reachable by
  // nothing -- the only way to enter an opening balance for a customer moving off the
  // paper book. A real link from the main navigation gives it a door.
  it('links to the new-customer form from the main navigation', () => {
    renderApp();
    const link = screen.getByRole('link', { name: te.nav.addCustomer });
    expect(link).toHaveAttribute('href', '/customers/new');
  });

  // --font-scale used to be set only when Settings mounted. The app auto-starts at
  // /daily, so a shopkeeper who enlarged the text saw the default size every morning
  // until they happened to open Settings -- the one accessibility setting that
  // matters most for this user.
  it('applies the persisted font scale on startup, before Settings is ever opened', async () => {
    stubFetchWithSettings({ fontScale: '1.3' });
    renderApp();
    await waitFor(() => expect(document.documentElement.style.getPropertyValue('--font-scale')).toBe('1.3'));
  });

  it('clamps an out-of-range persisted font scale on startup too', async () => {
    stubFetchWithSettings({ fontScale: '9' });
    renderApp();
    await waitFor(() => expect(document.documentElement.style.getPropertyValue('--font-scale')).toBe('1.6'));
  });
});

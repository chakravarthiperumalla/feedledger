import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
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

describe('App header', () => {
  beforeEach(() => {
    localStorage.clear();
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
});

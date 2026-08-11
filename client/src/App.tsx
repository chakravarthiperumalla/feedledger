import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useT, type Lang } from './i18n';
import { api } from './lib/api';
import { clampFontScale } from './lib/fontScale';
import { DailySheet } from './pages/DailySheet';
import { IndexLadder } from './pages/IndexLadder';
import { LedgerPage } from './pages/LedgerPage';
import { CustomerForm } from './pages/CustomerForm';
import { Products } from './pages/Products';
import { Suppliers } from './pages/Suppliers';
import { PurchaseReport } from './pages/PurchaseReport';
import { Settings } from './pages/Settings';
import { Dashboard } from './pages/Dashboard';
import { GlobalSearch } from './components/GlobalSearch';

const NAV = [
  { to: '/daily', key: 'nav.daily' },
  { to: '/index', key: 'nav.index' },
  { to: '/dashboard', key: 'nav.dashboard' },
  // The only door into `/customers/new` (routed below, but otherwise linked from
  // nowhere): without it an opening balance can never be entered, the whole point
  // of the shop's migration off the paper book.
  { to: '/customers/new', key: 'nav.addCustomer' },
  { to: '/products', key: 'nav.products' },
  { to: '/suppliers', key: 'nav.suppliers' },
  { to: '/reports/purchases', key: 'nav.purchaseReport' },
  { to: '/settings', key: 'nav.settings' },
];

export default function App() {
  const { t, lang, setLang } = useT();
  const [dark, setDark] = useState(() => localStorage.getItem('feedledger.theme') === 'dark');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('feedledger.theme', dark ? 'dark' : 'light');
  }, [dark]);

  // The app auto-starts at /daily -- a shopkeeper who enlarged the text in a
  // previous session must see that size from the very first screen, not just
  // after they happen to revisit Settings (the only other place this ever ran).
  // Best-effort: a failed fetch here leaves the CSS variable at its default,
  // exactly like never having set it, so it is deliberately not surfaced as an
  // error the way a page's own primary data load would be.
  useEffect(() => {
    api.get<Record<string, string>>('/api/settings').then((s) => {
      document.documentElement.style.setProperty('--font-scale', String(clampFontScale(s.fontScale ?? '1')));
    }).catch(() => {});
  }, []);

  return (
    <div className="min-h-screen">
      <GlobalSearch />
      <header className="no-print bg-brand text-white">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <span className="shrink-0 text-lg font-bold tracking-wide">{t('app.name')}</span>
          <nav className="flex min-w-0 flex-1 gap-4 overflow-x-auto whitespace-nowrap text-sm">
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                className={({ isActive }) =>
                  `rounded px-2 py-1 ${isActive ? 'bg-white/20 font-semibold' : 'hover:bg-white/10'}`
                }
              >
                {t(n.key)}
              </NavLink>
            ))}
          </nav>
          <div className="flex shrink-0 items-center gap-3 text-sm">
            <button
              onClick={() => setLang(lang === 'te' ? 'en' : ('te' as Lang))}
              aria-label={t('header.langToggle')}
            >
              {/* The two-letter tag (EN / తె) is a locale identifier, not prose —
                  it is deliberately left untranslated. The aria-label above carries
                  the actual accessible name so screen readers announce what the
                  button does, not the raw tag. */}
              {lang === 'te' ? 'EN' : 'తె'}
            </button>
            <button onClick={() => setDark((d) => !d)} aria-label={t('header.themeToggle')}>
              <span aria-hidden="true">{dark ? '☀' : '☾'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6">
        <Routes>
          <Route path="/" element={<Navigate to="/daily" replace />} />
          <Route path="/daily" element={<DailySheet />} />
          <Route path="/index" element={<IndexLadder />} />
          <Route path="/ledger/:id" element={<LedgerPage />} />
          <Route path="/customers/new" element={<CustomerForm />} />
          <Route path="/customers/:id/edit" element={<CustomerForm />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/products" element={<Products />} />
          <Route path="/suppliers" element={<Suppliers />} />
          <Route path="/reports/purchases" element={<PurchaseReport />} />
          <Route path="/settings" element={<Settings />} />
        </Routes>
      </main>
    </div>
  );
}

import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useT, type Lang } from './i18n';
import { IndexLadder } from './pages/IndexLadder';
import { LedgerPage } from './pages/LedgerPage';

const NAV = [
  { to: '/daily', key: 'nav.daily' },
  { to: '/index', key: 'nav.index' },
  { to: '/dashboard', key: 'nav.dashboard' },
  { to: '/products', key: 'nav.products' },
  { to: '/settings', key: 'nav.settings' },
];

export default function App() {
  const { t, lang, setLang } = useT();
  const [dark, setDark] = useState(() => localStorage.getItem('feedledger.theme') === 'dark');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('feedledger.theme', dark ? 'dark' : 'light');
  }, [dark]);

  return (
    <div className="min-h-screen">
      <header className="no-print bg-brand text-white">
        <div className="mx-auto flex max-w-6xl items-center gap-6 px-4 py-3">
          <span className="text-lg font-bold tracking-wide">{t('app.name')}</span>
          <nav className="flex gap-4 text-sm">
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
          <div className="ml-auto flex items-center gap-3 text-sm">
            <button onClick={() => setLang(lang === 'te' ? 'en' : ('te' as Lang))}>
              {lang === 'te' ? 'EN' : 'తె'}
            </button>
            <button onClick={() => setDark((d) => !d)} aria-label="theme">
              {dark ? '☀' : '☾'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6">
        <Routes>
          <Route path="/" element={<Navigate to="/daily" replace />} />
          <Route path="/index" element={<IndexLadder />} />
          <Route path="/ledger/:id" element={<LedgerPage />} />
        </Routes>
      </main>
    </div>
  );
}

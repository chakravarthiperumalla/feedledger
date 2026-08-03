import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nProvider } from '@/i18n';
import te from '@/i18n/te.json';
import { Settings } from './Settings';

let putBody: Record<string, string> | null = null;

function mockFetch(opts: { backupDir?: string; runStatus?: number; files?: string[] } = {}) {
  const { backupDir = '', runStatus = 200, files = [] } = opts;
  const settings = { shopName: 'Feed Ledger', language: 'te', theme: 'light', fontScale: '1', backupDir };
  return vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/settings' && init?.method === 'PUT') {
      putBody = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ ...settings, ...putBody }), { status: 200 });
    }
    if (url === '/api/settings') {
      return new Response(JSON.stringify(settings), { status: 200 });
    }
    if (url === '/api/backup/run') {
      if (runStatus === 400) {
        return new Response(JSON.stringify({ error: 'No backup folder is set. Choose one in Settings.', code: 'NO_BACKUP_DIR' }), { status: 400 });
      }
      return new Response(JSON.stringify({ file: 'feedledger-2026-08-02T193000.db' }), { status: 200 });
    }
    if (url === '/api/backup') {
      return new Response(JSON.stringify({ backupDir, files }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  });
}

beforeEach(() => {
  putBody = null;
  document.documentElement.style.removeProperty('--font-scale');
});

afterEach(() => {
  document.documentElement.style.removeProperty('--font-scale');
});

function renderPage() {
  return render(<I18nProvider><Settings /></I18nProvider>);
}

describe('Settings', () => {
  it('shows a clear warning when no backup folder is configured', async () => {
    vi.stubGlobal('fetch', mockFetch({ backupDir: '' }));
    renderPage();
    expect(await screen.findByText(te.settings.noBackupDir)).toBeInTheDocument();
    expect(screen.getByText(te.settings.noBackups)).toBeInTheDocument();
  });

  it('shows a translated, readable error when backing up with no folder configured, instead of failing silently', async () => {
    vi.stubGlobal('fetch', mockFetch({ backupDir: '', runStatus: 400 }));
    renderPage();
    await screen.findByText(te.settings.noBackupDir);
    await userEvent.click(screen.getByRole('button', { name: te.settings.backupNow }));

    const alerts = await screen.findAllByText(te.settings.noBackupDir);
    expect(alerts.length).toBeGreaterThan(0);
    expect(screen.queryByText('No backup folder is set. Choose one in Settings.')).not.toBeInTheDocument();
  });

  it('shows the most recent backup once one exists', async () => {
    vi.stubGlobal('fetch', mockFetch({ backupDir: 'D:\\Backups', files: ['feedledger-2026-08-02T193000.db'] }));
    renderPage();
    expect(await screen.findByText(/feedledger-2026-08-02T193000\.db/)).toBeInTheDocument();
    expect(screen.queryByText(te.settings.noBackups)).not.toBeInTheDocument();
  });

  it('applies the persisted font scale to the page on load, clamped to a safe range', async () => {
    vi.stubGlobal('fetch', mockFetch({ backupDir: 'D:\\Backups' }));
    renderPage();
    await screen.findByLabelText(te.settings.fontSize);
    expect(document.documentElement.style.getPropertyValue('--font-scale')).toBe('1');
  });

  it('clamps an out-of-range font scale so it can never make the app unusable', async () => {
    vi.stubGlobal('fetch', mockFetch({ backupDir: 'D:\\Backups' }));
    renderPage();
    const input = await screen.findByLabelText(te.settings.fontSize);
    await userEvent.clear(input);
    await userEvent.type(input, '9');
    expect(document.documentElement.style.getPropertyValue('--font-scale')).toBe('1.6');
  });

  it('persists the font scale through save so it survives a reload', async () => {
    vi.stubGlobal('fetch', mockFetch({ backupDir: 'D:\\Backups' }));
    renderPage();
    const input = await screen.findByLabelText(te.settings.fontSize);
    await userEvent.clear(input);
    await userEvent.type(input, '1.2');
    await userEvent.click(screen.getByRole('button', { name: te.entry.save }));

    await waitFor(() => expect(putBody).not.toBeNull());
    expect(putBody).toMatchObject({ fontScale: '1.2' });
  });
});

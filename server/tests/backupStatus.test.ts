import { describe, it, expect, beforeEach } from 'vitest';
import { recordBackupOutcome, readBackupStatus } from '../src/services/backupStatus.js';
import { resetDb } from './helpers/db.js';

describe('backup status', () => {
  beforeEach(resetDb);

  it('reports nothing when no backup has ever been attempted', async () => {
    const status = await readBackupStatus();
    expect(status).toEqual({ lastBackupAt: null, lastBackupStatus: null, lastBackupError: null });
  });

  it('records a successful attempt with its timestamp', async () => {
    const at = new Date('2026-08-02T19:30:00');
    await recordBackupOutcome({ ok: true, at });
    const status = await readBackupStatus();
    expect(status.lastBackupAt).toBe(at.toISOString());
    expect(status.lastBackupStatus).toBe('ok');
    expect(status.lastBackupError).toBeNull();
  });

  it('records a failed attempt along with a readable message', async () => {
    const at = new Date('2026-08-02T19:30:00');
    await recordBackupOutcome({ ok: false, message: 'ENOSPC: no space left on device', at });
    const status = await readBackupStatus();
    expect(status.lastBackupAt).toBe(at.toISOString());
    expect(status.lastBackupStatus).toBe('failed');
    expect(status.lastBackupError).toBe('ENOSPC: no space left on device');
  });

  it('clears a stale error once a later attempt succeeds', async () => {
    await recordBackupOutcome({ ok: false, message: 'disk full', at: new Date('2026-08-01T09:00:00') });
    await recordBackupOutcome({ ok: true, at: new Date('2026-08-02T09:00:00') });
    const status = await readBackupStatus();
    expect(status.lastBackupStatus).toBe('ok');
    expect(status.lastBackupError).toBeNull();
    expect(status.lastBackupAt).toBe(new Date('2026-08-02T09:00:00').toISOString());
  });
});

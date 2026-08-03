import { prisma } from '../lib/prisma.js';

const KEY_AT = 'lastBackupAt';
const KEY_STATUS = 'lastBackupStatus';
const KEY_ERROR = 'lastBackupError';

export type BackupStatus = {
  /** ISO timestamp of the last attempt, or null if none has ever run. */
  lastBackupAt: string | null;
  lastBackupStatus: 'ok' | 'failed' | null;
  /** Only set when lastBackupStatus is 'failed'. */
  lastBackupError: string | null;
};

/**
 * Record the outcome of a backup attempt, so a client can surface a stale or failing
 * backup instead of the failure only ever reaching `console.error` in a minimized,
 * auto-started window nobody watches -- which is exactly how backups can silently stop
 * (USB stick unplugged, disk full) with the shopkeeper never finding out.
 *
 * Stored in the settings table (the same place backupDir already lives) rather than a
 * new table, since it is a handful of small scalar values a client reads alongside the
 * rest of Settings, not data with its own lifecycle.
 *
 * Call this only when an attempt was actually made -- i.e. after backupDir was already
 * confirmed non-empty -- so "no backup folder configured yet" (already its own,
 * clearly-flagged state on the Settings screen) never gets reported as a failed backup.
 */
export async function recordBackupOutcome(outcome: {
  ok: boolean;
  message?: string;
  at?: Date;
}): Promise<void> {
  const at = (outcome.at ?? new Date()).toISOString();
  await prisma.setting.upsert({ where: { key: KEY_AT }, update: { value: at }, create: { key: KEY_AT, value: at } });
  await prisma.setting.upsert({
    where: { key: KEY_STATUS },
    update: { value: outcome.ok ? 'ok' : 'failed' },
    create: { key: KEY_STATUS, value: outcome.ok ? 'ok' : 'failed' },
  });
  if (outcome.ok) {
    // Clear any stale error message from a previous failure now that a backup has
    // actually succeeded again.
    await prisma.setting.deleteMany({ where: { key: KEY_ERROR } });
  } else {
    const message = outcome.message ?? 'Unknown error';
    await prisma.setting.upsert({
      where: { key: KEY_ERROR },
      update: { value: message },
      create: { key: KEY_ERROR, value: message },
    });
  }
}

export async function readBackupStatus(): Promise<BackupStatus> {
  const rows = await prisma.setting.findMany({ where: { key: { in: [KEY_AT, KEY_STATUS, KEY_ERROR] } } });
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const status = map[KEY_STATUS];
  return {
    lastBackupAt: map[KEY_AT] ?? null,
    lastBackupStatus: status === 'ok' || status === 'failed' ? status : null,
    lastBackupError: map[KEY_ERROR] ?? null,
  };
}

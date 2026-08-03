import { Router } from 'express';
import { resolve } from 'node:path';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { listBackups, runBackup, type SnapshotStrategy } from '../services/backup.js';
import { readBackupStatus, recordBackupOutcome } from '../services/backupStatus.js';

export const backupRouter = Router();

export const DB_PATH = resolve(process.cwd(), 'prisma/feedledger.db');

/**
 * Prisma-backed snapshot strategy: `VACUUM INTO` asks SQLite itself for a
 * complete, consistent, already-compacted copy of the live database, taken
 * atomically regardless of journal mode. That makes it safe against the two
 * failure modes of a raw `copyFileSync`: committed rows sitting only in a
 * `-wal` sidecar (WAL mode) getting skipped, and a torn read if a write
 * lands mid-copy.
 *
 * `VACUUM INTO` has no parameter-binding slot for its target path -- it is
 * SQL syntax, not a bound argument -- so the path is inlined into the
 * statement text. It is escaped the way SQLite string literals require: a
 * single quote is escaped by doubling it. Backslashes (as in Windows paths)
 * are ordinary characters inside a SQLite string literal and need no
 * escaping of their own.
 *
 * `VACUUM INTO` refuses to run if the target file already exists, which is
 * exactly what we want: `reserveTarget` in the service already guarantees
 * the filename is unused, so a collision here would mean something else is
 * wrong and should surface as a clear error rather than silently clobber.
 *
 * The first parameter (`dbPath`) is intentionally unused: `VACUUM INTO` operates on
 * this connection's already-open database rather than taking a source path, so there
 * is nothing to read it from -- this is not an oversight.
 */
export const vacuumSnapshot: SnapshotStrategy = async (_dbPath, target) => {
  const escaped = target.replace(/'/g, "''");
  try {
    await prisma.$executeRawUnsafe(`VACUUM INTO '${escaped}'`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new AppError(500, `Backup snapshot failed: ${message}`, 'BACKUP_SNAPSHOT_FAILED');
  }
};

async function backupDir(): Promise<string> {
  const row = await prisma.setting.findUnique({ where: { key: 'backupDir' } });
  return row?.value ?? '';
}

backupRouter.get('/backup', async (_req, res, next) => {
  try {
    const dir = await backupDir();
    const status = await readBackupStatus();
    res.json({ backupDir: dir, files: listBackups(dir), ...status });
  } catch (e) {
    next(e);
  }
});

backupRouter.post('/backup/run', async (_req, res, next) => {
  // Resolved once, up front: whether a folder was configured at all decides whether
  // this attempt counts as a data point for "is the backup stuck" -- not the shape of
  // whatever error comes back. "Not configured yet" already has its own clear signal in
  // Settings (hasBackupDir) and must never also read as a failing backup; but a real
  // attempt against a real (mis)configured folder can fail in ways that never even
  // reach an AppError -- mkdirSync/copyFileSync can throw a raw ENOSPC/ENOTDIR/EACCES
  // directly (USB stick unplugged, disk full) -- and every one of those must still be
  // recorded, not just the ones already wrapped as AppError.
  const dir = await backupDir();
  try {
    const file = await runBackup({ dbPath: DB_PATH, backupDir: dir, snapshot: vacuumSnapshot });
    if (dir) await recordBackupOutcome({ ok: true });
    res.json({ file });
  } catch (e) {
    if (dir) {
      const message = e instanceof Error ? e.message : String(e);
      await recordBackupOutcome({ ok: false, message }).catch(() => {});
    }
    next(e);
  }
});

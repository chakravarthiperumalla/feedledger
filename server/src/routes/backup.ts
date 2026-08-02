import { Router } from 'express';
import { resolve } from 'node:path';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { listBackups, runBackup, type SnapshotStrategy } from '../services/backup.js';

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
    res.json({ backupDir: dir, files: listBackups(dir) });
  } catch (e) {
    next(e);
  }
});

backupRouter.post('/backup/run', async (_req, res, next) => {
  try {
    const file = await runBackup({
      dbPath: DB_PATH,
      backupDir: await backupDir(),
      snapshot: vacuumSnapshot,
    });
    res.json({ file });
  } catch (e) {
    next(e);
  }
});

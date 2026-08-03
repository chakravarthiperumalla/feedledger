import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { AppError } from '../lib/errors.js';

const PREFIX = 'feedledger-';

/** 2026-08-02T193000 — sorts chronologically as a filename. */
function stamp(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` +
    `T${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  );
}

/** Newest first. */
export function listBackups(backupDir: string): string[] {
  if (!backupDir || !existsSync(backupDir)) return [];
  return readdirSync(backupDir)
    .filter((f) => f.startsWith(PREFIX) && f.endsWith('.db'))
    .sort()
    .reverse();
}

/**
 * Pick a filename for this snapshot that never collides with one already on disk.
 * Two backups taken in the same wall-clock second would otherwise share a stamp()
 * and the second copyFileSync would silently clobber the first ("Backup Now" clicked
 * twice, or a manual run landing in the same second as the startup run). Collisions
 * get a zero-padded counter appended directly to the digit run (no separator) so the
 * plain name still sorts before it lexically -- '.' (0x2E) < '0'-'9' (0x30-0x39) -- and
 * listBackups() keeps ordering later-created snapshots ahead of earlier ones even
 * when their second-resolution stamps are identical.
 */
function reserveTarget(backupDir: string, now: Date): string {
  const base = `${PREFIX}${stamp(now)}`;
  let candidate = join(backupDir, `${base}.db`);
  let n = 1;
  while (existsSync(candidate)) {
    n += 1;
    candidate = join(backupDir, `${base}${String(n).padStart(2, '0')}.db`);
  }
  return candidate;
}

/**
 * Writes a consistent snapshot of the database at `dbPath` to `target`.
 * Swappable so `runBackup` stays unit-testable without a real database:
 * the default is a raw file copy (fine for a dummy file in tests); the
 * routes and startup hook inject a Prisma-backed `VACUUM INTO` strategy
 * (see routes/backup.ts) that is safe against WAL sidecars and in-flight
 * writes on the real SQLite file.
 */
export type SnapshotStrategy = (dbPath: string, target: string) => void | Promise<void>;

function copySnapshot(dbPath: string, target: string): void {
  copyFileSync(dbPath, target);
}

/**
 * Serializes calls to runBackup(): each invocation is chained onto this promise and
 * only starts once the previous one has settled. reserveTarget() below picks a free
 * filename synchronously, but the snapshot write is awaited, so two overlapping calls
 * (e.g. the daily/startup hook firing while the owner clicks "Backup Now") could
 * otherwise both reserve the same not-yet-existing filename before either write lands
 * on disk. Queueing removes the window entirely -- by the time the next call reserves
 * a name, the previous call's file already exists (or the previous call failed and
 * left nothing behind), so there is nothing left to collide with. The queue always
 * resolves (never rejects), regardless of whether the call it ran actually succeeded,
 * so one failed backup never wedges every backup queued after it.
 */
let queue: Promise<void> = Promise.resolve();

/**
 * Snapshot the SQLite file. Called on startup and once a day — the whole business
 * lives in one file, so this is the cheapest insurance available.
 */
export function runBackup(opts: {
  dbPath: string;
  backupDir: string;
  /** How many calendar days of snapshots to retain (default 14) -- see pruneBackups. */
  keep?: number;
  now?: Date;
  snapshot?: SnapshotStrategy;
}): Promise<string> {
  const result = queue.then(() => runBackupOnce(opts));
  queue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

async function runBackupOnce(opts: {
  dbPath: string;
  backupDir: string;
  keep?: number;
  now?: Date;
  snapshot?: SnapshotStrategy;
}): Promise<string> {
  const { dbPath, backupDir, keep = 14, now = new Date(), snapshot = copySnapshot } = opts;
  if (!backupDir) {
    throw new AppError(400, 'No backup folder is set. Choose one in Settings.', 'NO_BACKUP_DIR');
  }
  if (!existsSync(dbPath)) throw new AppError(500, 'Database file not found', 'NO_DB');

  mkdirSync(backupDir, { recursive: true });
  const target = reserveTarget(backupDir, now);
  try {
    await snapshot(dbPath, target);
  } catch (err) {
    // Never leave a half-written or empty file behind under the reserved name --
    // it would look like a real backup and could block a later, legitimate write
    // to the same path.
    rmSync(target, { force: true });
    if (err instanceof AppError) throw err;
    const message = err instanceof Error ? err.message : String(err);
    throw new AppError(500, `Backup failed: ${message}`, 'BACKUP_FAILED');
  }

  pruneBackups(backupDir, keep, now);
  return target;
}

/** 'YYYY-MM-DD' for a Date's local calendar day -- the same day the filename's own
 *  stamp() embeds, and the same "local day" every other date in this app uses. */
function dayString(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Retention. A snapshot is taken on every start plus once a day, and power cuts are
 * routine in rural Andhra Pradesh -- restarting the shop PC fourteen times in one day
 * (fourteen fresh snapshots, one per boot) must never evict a single day of older
 * history. Pruning by raw snapshot COUNT alone did exactly that: `keep`'s worth of
 * *slots* could all be spent on a single bad day, leaving fourteen near-identical
 * copies of the same afternoon and zero backups from before it.
 *
 * The fix: prune by AGE instead of by count. `keep` now means "retain every snapshot
 * from the last `keep` calendar days" (the day of `now` counts as one of them), full
 * stop -- however many restarts happened on any one of those days, all of their
 * snapshots stay. Only once a whole calendar day falls off the back of that window
 * does it (and everything on it) get pruned. A restart storm on today can never touch
 * an older day that is still inside the window, because which days survive depends only
 * on how many calendar days back they are from `now`, never on how many snapshots today
 * happens to have piled up.
 *
 * (Two other approaches from the brief -- collapsing every day down to its single
 * newest snapshot, or skipping a snapshot outright when a recent one already exists --
 * were rejected because both would silently throw away a snapshot moments after taking
 * it, which conflicts with two existing guarantees this module already makes: that two
 * backups taken in the same second (or genuinely concurrently) both land on disk as
 * distinct, independently restorable files rather than one clobbering or pre-empting
 * the other.)
 */
function pruneBackups(backupDir: string, keep: number, now: Date): void {
  const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (keep - 1));
  const cutoffDay = dayString(cutoff);
  for (const file of listBackups(backupDir)) {
    const day = file.slice(PREFIX.length, PREFIX.length + 10); // 'YYYY-MM-DD'
    if (day < cutoffDay) rmSync(join(backupDir, file), { force: true });
  }
}

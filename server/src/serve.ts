import { createApp } from './app.js';
import { prisma } from './lib/prisma.js';
import { runBackup } from './services/backup.js';
import { recordBackupOutcome } from './services/backupStatus.js';
import { DB_PATH, vacuumSnapshot } from './routes/backup.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Bind loopback only by default. Phase 1 has no authentication (that is Phase 4), so a
 * server bound to 0.0.0.0 would let any device on the shop's wifi read the whole ledger
 * and post entries against it, unauthenticated. Set HOST to open it up deliberately.
 */
export function resolveHost(): string {
  return process.env.HOST ?? '127.0.0.1';
}

export function resolvePort(): number {
  return Number(process.env.PORT ?? 4600);
}

/** Snapshot on every start, then once a day while the shop PC stays on. */
async function backupIfConfigured() {
  const row = await prisma.setting.findUnique({ where: { key: 'backupDir' } });
  if (!row?.value) return;
  try {
    const file = await runBackup({ dbPath: DB_PATH, backupDir: row.value, snapshot: vacuumSnapshot });
    console.log(`Backed up to ${file}`);
    await recordBackupOutcome({ ok: true });
  } catch (err) {
    // This process is normally a minimized, auto-started window nobody is watching --
    // console.error alone is not enough. Record the failure so the client can surface
    // a stale/failing backup on the Settings screen instead of the shopkeeper only
    // finding out the day they actually need a restore.
    console.error('Backup failed:', err);
    const message = err instanceof Error ? err.message : String(err);
    await recordBackupOutcome({ ok: false, message }).catch((e) => {
      console.error('Additionally failed to record the backup status:', e);
    });
  }
}

/** Start listening and kick off the backup schedule. Shared by both the dev entry
 *  point (index.ts) and the production entry point (start.ts) so the two never drift
 *  in how they bind, log, or back up. */
export function startServer() {
  const port = resolvePort();
  const host = resolveHost();
  const app = createApp();
  return app.listen(port, host, async () => {
    console.log(`FeedLedger running at http://${host}:${port}`);
    await backupIfConfigured();
    setInterval(backupIfConfigured, DAY_MS);
  });
}

import { createApp } from './app.js';
import { prisma } from './lib/prisma.js';
import { runBackup } from './services/backup.js';
import { DB_PATH, vacuumSnapshot } from './routes/backup.js';

const PORT = Number(process.env.PORT ?? 4600);
const DAY_MS = 24 * 60 * 60 * 1000;

/** Snapshot on every start, then once a day while the shop PC stays on. */
async function backupIfConfigured() {
  try {
    const row = await prisma.setting.findUnique({ where: { key: 'backupDir' } });
    if (!row?.value) return;
    const file = await runBackup({ dbPath: DB_PATH, backupDir: row.value, snapshot: vacuumSnapshot });
    console.log(`Backed up to ${file}`);
  } catch (err) {
    console.error('Backup failed:', err);
  }
}

createApp().listen(PORT, async () => {
  console.log(`FeedLedger running at http://localhost:${PORT}`);
  await backupIfConfigured();
  setInterval(backupIfConfigured, DAY_MS);
});

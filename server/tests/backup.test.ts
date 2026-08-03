import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { runBackup, listBackups } from '../src/services/backup.js';
import { DB_PATH, vacuumSnapshot } from '../src/routes/backup.js';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { resetDb } from './helpers/db.js';

let dir: string;
let dbPath: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'feedledger-'));
  dbPath = join(dir, 'feedledger.db');
  writeFileSync(dbPath, 'PRETEND SQLITE');
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('runBackup', () => {
  it('copies the database into the backup folder with a timestamped name', async () => {
    const backupDir = join(dir, 'backups');
    const file = await runBackup({ dbPath, backupDir });
    expect(file).toMatch(/feedledger-\d{4}-\d{2}-\d{2}T\d{6}\.db$/);
    expect(readFileSync(file, 'utf8')).toBe('PRETEND SQLITE');
  });

  it('keeps only the newest N snapshots', async () => {
    const backupDir = join(dir, 'backups');
    for (let i = 0; i < 5; i++) {
      await runBackup({ dbPath, backupDir, keep: 3, now: new Date(2026, 7, 1 + i) });
    }
    expect(readdirSync(backupDir)).toHaveLength(3);
    expect(listBackups(backupDir)[0]).toContain('2026-08-05');
  });

  // Power cuts are routine in rural Andhra Pradesh, and a snapshot is taken on every
  // start. Pruning by raw COUNT alone would let fourteen restarts in one day evict
  // every older day's snapshot. Retention now prunes by AGE (calendar days from `now`)
  // instead: a day is only pruned once it falls off the back of the `keep`-day window,
  // regardless of how many snapshots landed on any single day inside it.
  it('does not let a restart storm on one day evict an older day still inside the retention window', async () => {
    const backupDir = join(dir, 'backups');
    // Day 1: a single, ordinary start.
    await runBackup({ dbPath, backupDir, keep: 5, now: new Date(2026, 7, 1, 9, 0, 0) });
    // Day 2: fourteen restarts through a bad power day.
    for (let i = 0; i < 14; i++) {
      await runBackup({ dbPath, backupDir, keep: 5, now: new Date(2026, 7, 2, 8, i, 0) });
    }

    const files = readdirSync(backupDir);
    // Day 1's snapshot survives a restart storm on day 2 -- both days are well within
    // the 5-day window, no matter how many snapshots day 2 produced.
    expect(files.filter((f) => f.includes('2026-08-01'))).toHaveLength(1);
    expect(files.filter((f) => f.includes('2026-08-02'))).toHaveLength(14);
  });

  it('prunes a whole day once it ages out of the window, even one that held several snapshots', async () => {
    const backupDir = join(dir, 'backups');
    // Day 1: three restarts, all destined to age out together.
    for (let i = 0; i < 3; i++) {
      await runBackup({ dbPath, backupDir, keep: 3, now: new Date(2026, 7, 1, 8 + i, 0, 0) });
    }
    for (let day = 2; day <= 5; day++) {
      await runBackup({ dbPath, backupDir, keep: 3, now: new Date(2026, 7, day, 9, 0, 0) });
    }

    const files = readdirSync(backupDir);
    // keep:3 as of the final (day 5) call retains days 3-5; days 1 and 2 have aged out
    // of the window entirely -- including all three of day 1's restart snapshots.
    expect(files.some((f) => f.includes('2026-08-01'))).toBe(false);
    expect(files.some((f) => f.includes('2026-08-02'))).toBe(false);
    for (const day of ['2026-08-03', '2026-08-04', '2026-08-05']) {
      expect(files.filter((f) => f.includes(day))).toHaveLength(1);
    }
  });

  it('throws a readable error when no backup folder is configured', async () => {
    await expect(runBackup({ dbPath, backupDir: '' })).rejects.toThrow(/backup folder/i);
  });

  // Not from the brief: verifies the "two snapshots in the same second" edge case
  // called out in the task -- a naive stamp()-only filename would let the second
  // copyFileSync silently clobber the first snapshot.
  it('does not overwrite an earlier snapshot taken in the same second', async () => {
    const backupDir = join(dir, 'backups');
    const now = new Date(2026, 7, 1, 12, 0, 0);
    const first = await runBackup({ dbPath, backupDir, now });
    writeFileSync(dbPath, 'SECOND SNAPSHOT CONTENT');
    const second = await runBackup({ dbPath, backupDir, now });

    expect(second).not.toBe(first);
    expect(readdirSync(backupDir)).toHaveLength(2);
    expect(readFileSync(first, 'utf8')).toBe('PRETEND SQLITE');
    expect(readFileSync(second, 'utf8')).toBe('SECOND SNAPSHOT CONTENT');
    // The later-created snapshot (second) must still be treated as the newest.
    const secondName = second.split(/[\\/]/).pop();
    expect(listBackups(backupDir)[0]).toBe(secondName);
  });

  // Not from the brief: the task calls out that overlapping runBackup calls -- the
  // daily/startup hook firing while the owner clicks "Backup Now" -- can both reserve
  // the same filename, since reserveTarget() picks a name synchronously but the write
  // is awaited. Two genuinely concurrent calls (started together, not sequentially
  // awaited like the test above) must still land on two distinct files.
  it('serializes overlapping concurrent calls so they never reserve the same filename', async () => {
    const backupDir = join(dir, 'backups');
    const now = new Date(2026, 7, 1, 12, 0, 0);
    let started = 0;
    const strategy = async (_src: string, target: string) => {
      started += 1;
      const label = `CALL ${started}`;
      // Simulate a real, slow write (like VACUUM INTO hitting disk) so there is an
      // actual window during which a second call could interleave if runBackup were
      // not serialized.
      await new Promise((resolve) => setTimeout(resolve, 20));
      writeFileSync(target, label);
    };

    const call1 = runBackup({ dbPath, backupDir, now, snapshot: strategy });
    const call2 = runBackup({ dbPath, backupDir, now, snapshot: strategy });
    const [first, second] = await Promise.all([call1, call2]);

    expect(first).not.toBe(second);
    const files = readdirSync(backupDir);
    expect(files).toHaveLength(2);

    const firstContent = readFileSync(first, 'utf8');
    const secondContent = readFileSync(second, 'utf8');
    expect(new Set([firstContent, secondContent]).size).toBe(2);
    expect([firstContent, secondContent].sort()).toEqual(['CALL 1', 'CALL 2']);
  });

  it('delegates the actual snapshot to the injected strategy', async () => {
    const backupDir = join(dir, 'backups');
    const calls: Array<{ dbPath: string; target: string }> = [];
    const strategy = (src: string, target: string) => {
      calls.push({ dbPath: src, target });
      writeFileSync(target, 'WRITTEN BY STRATEGY');
    };

    const file = await runBackup({ dbPath, backupDir, snapshot: strategy });

    expect(calls).toHaveLength(1);
    expect(calls[0].dbPath).toBe(dbPath);
    expect(calls[0].target).toBe(file);
    expect(readFileSync(file, 'utf8')).toBe('WRITTEN BY STRATEGY');
  });

  it('still prunes to `keep` when a strategy is injected', async () => {
    const backupDir = join(dir, 'backups');
    const strategy = (_src: string, target: string) => writeFileSync(target, 'X');
    for (let i = 0; i < 5; i++) {
      await runBackup({ dbPath, backupDir, keep: 3, now: new Date(2026, 7, 1 + i), snapshot: strategy });
    }
    expect(readdirSync(backupDir)).toHaveLength(3);
    expect(listBackups(backupDir)[0]).toContain('2026-08-05');
  });

  it('surfaces a failing strategy as a readable error and leaves no partial snapshot behind', async () => {
    const backupDir = join(dir, 'backups');
    // Simulate a strategy that starts writing and then blows up mid-way --
    // the worst case, since a naive implementation could leave a half-written
    // file sitting under the reserved name looking like a real backup.
    const strategy = (_src: string, target: string) => {
      writeFileSync(target, 'PARTIAL');
      throw new Error('disk full');
    };

    await expect(runBackup({ dbPath, backupDir, snapshot: strategy })).rejects.toThrow(/disk full/i);
    expect(existsSync(backupDir) ? readdirSync(backupDir) : []).toHaveLength(0);
  });

  it('surfaces a strategy that throws before writing anything, with no folder debris', async () => {
    const backupDir = join(dir, 'backups');
    const strategy = () => {
      throw new Error('permission denied');
    };

    await expect(runBackup({ dbPath, backupDir, snapshot: strategy })).rejects.toThrow(/permission denied/i);
    expect(existsSync(backupDir) ? readdirSync(backupDir) : []).toHaveLength(0);
  });
});

describe('runBackup with the real Prisma-backed VACUUM INTO strategy', () => {
  beforeEach(resetDb);

  it('produces a snapshot that contains data written moments before the backup', async () => {
    const snapshotDir = mkdtempSync(join(tmpdir(), 'feedledger-vacuum-'));
    let snapshotClient: PrismaClient | undefined;
    try {
      const customer = await prisma.customer.create({
        data: {
          nameTe: 'వాక్యూమ్ టెస్ట్',
          nameEn: 'Vacuum Test Customer',
          pageNumber: 1,
          sectionTe: 'వ',
          sectionEn: 'V',
          openingBalance: 123400,
          openingBalanceDate: '2026-08-02',
          currentBalance: 123400,
        },
      });

      const file = await runBackup({ dbPath: DB_PATH, backupDir: snapshotDir, snapshot: vacuumSnapshot });

      expect(existsSync(file)).toBe(true);

      // Open the snapshot with its own Prisma client to prove the copy is a
      // real, independent, queryable SQLite database -- not just bytes that
      // happen to look right.
      const snapshotUrl = `file:${file.replace(/\\/g, '/')}`;
      snapshotClient = new PrismaClient({ datasources: { db: { url: snapshotUrl } } });
      const found = await snapshotClient.customer.findUnique({ where: { id: customer.id } });

      expect(found).not.toBeNull();
      expect(found?.nameEn).toBe('Vacuum Test Customer');
      expect(found?.openingBalance).toBe(123400);
    } finally {
      await snapshotClient?.$disconnect();
      rmSync(snapshotDir, { recursive: true, force: true });
    }
  });

  // Not from the brief: vacuumSnapshot escapes the target path for a SQLite string
  // literal by doubling single quotes. That logic was previously unverified by any
  // test, and an apostrophe in a Windows path is realistic (e.g. "Shop's PC"). This
  // pins it down with a real directory name containing one, using the real
  // Prisma-backed VACUUM INTO strategy end to end.
  it('backs up successfully into a directory whose name contains an apostrophe', async () => {
    const snapshotDir = mkdtempSync(join(tmpdir(), "feedledger-shop's-pc-"));
    let snapshotClient: PrismaClient | undefined;
    try {
      const customer = await prisma.customer.create({
        data: {
          nameTe: 'అపాస్ట్రఫీ టెస్ట్',
          nameEn: 'Apostrophe Test Customer',
          pageNumber: 2,
          sectionTe: 'అ',
          sectionEn: 'A',
          openingBalance: 55500,
          openingBalanceDate: '2026-08-02',
          currentBalance: 55500,
        },
      });

      const file = await runBackup({ dbPath: DB_PATH, backupDir: snapshotDir, snapshot: vacuumSnapshot });

      expect(existsSync(file)).toBe(true);

      const snapshotUrl = `file:${file.replace(/\\/g, '/')}`;
      snapshotClient = new PrismaClient({ datasources: { db: { url: snapshotUrl } } });
      const found = await snapshotClient.customer.findUnique({ where: { id: customer.id } });

      expect(found).not.toBeNull();
      expect(found?.nameEn).toBe('Apostrophe Test Customer');
      expect(found?.openingBalance).toBe(55500);
    } finally {
      await snapshotClient?.$disconnect();
      rmSync(snapshotDir, { recursive: true, force: true });
    }
  });
});

describe('GET/POST /api/backup expose the last backup attempt', () => {
  const app = createApp();
  let backupsDir: string;

  beforeEach(async () => {
    await resetDb();
    backupsDir = mkdtempSync(join(tmpdir(), 'feedledger-route-'));
    await prisma.setting.upsert({
      where: { key: 'backupDir' },
      update: { value: backupsDir },
      create: { key: 'backupDir', value: backupsDir },
    });
  });

  afterEach(() => rmSync(backupsDir, { recursive: true, force: true }));

  it('reports no last-backup status before anything has ever run', async () => {
    const res = await request(app).get('/api/backup');
    expect(res.body).toMatchObject({ lastBackupAt: null, lastBackupStatus: null, lastBackupError: null });
  });

  it('records a successful run and surfaces it on GET /api/backup', async () => {
    const run = await request(app).post('/api/backup/run');
    expect(run.status).toBe(200);

    const res = await request(app).get('/api/backup');
    expect(res.body.lastBackupStatus).toBe('ok');
    expect(res.body.lastBackupError).toBeNull();
    expect(typeof res.body.lastBackupAt).toBe('string');
    expect(new Date(res.body.lastBackupAt).toString()).not.toBe('Invalid Date');
  });

  it('records a failed run (e.g. the backup destination cannot be created) and surfaces it on GET /api/backup', async () => {
    // Simulate a USB stick that vanished mid-session, or a disk that refuses the
    // write: point backupDir at a path that can never be created because a *file*
    // (not a directory) already sits where a path component needs to be.
    const blockerFile = join(tmpdir(), `feedledger-blocker-${Date.now()}`);
    writeFileSync(blockerFile, 'not a directory');
    const impossibleDir = join(blockerFile, 'sub');
    await prisma.setting.update({ where: { key: 'backupDir' }, data: { value: impossibleDir } });

    try {
      const run = await request(app).post('/api/backup/run');
      expect(run.status).toBe(500);

      const res = await request(app).get('/api/backup');
      expect(res.body.lastBackupStatus).toBe('failed');
      expect(res.body.lastBackupError).toBeTruthy();
    } finally {
      rmSync(blockerFile, { force: true });
    }
  });

  it('does not record any status when no backup folder is configured at all', async () => {
    await prisma.setting.update({ where: { key: 'backupDir' }, data: { value: '' } });
    const run = await request(app).post('/api/backup/run');
    expect(run.status).toBe(400);
    expect(run.body.code).toBe('NO_BACKUP_DIR');

    // "Not configured yet" is already its own clearly-flagged state (hasBackupDir in
    // Settings.tsx) -- it must not also masquerade as a failed backup attempt.
    const res = await request(app).get('/api/backup');
    expect(res.body.lastBackupStatus).toBeNull();
  });
});

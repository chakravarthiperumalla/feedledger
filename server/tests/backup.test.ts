import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { PrismaClient } from '@prisma/client';
import { runBackup, listBackups } from '../src/services/backup.js';
import { DB_PATH, vacuumSnapshot } from '../src/routes/backup.js';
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

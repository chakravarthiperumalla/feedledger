import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runBackup, listBackups } from '../src/services/backup.js';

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
});

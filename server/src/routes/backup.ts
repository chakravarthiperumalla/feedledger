import { Router } from 'express';
import { resolve } from 'node:path';
import { prisma } from '../lib/prisma.js';
import { listBackups, runBackup } from '../services/backup.js';

export const backupRouter = Router();

export const DB_PATH = resolve(process.cwd(), 'prisma/feedledger.db');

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
    const file = await runBackup({ dbPath: DB_PATH, backupDir: await backupDir() });
    res.json({ file });
  } catch (e) {
    next(e);
  }
});

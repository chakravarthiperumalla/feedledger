import { Router } from 'express';
import { prisma } from '../lib/prisma.js';

export const settingsRouter = Router();

const DEFAULTS: Record<string, string> = {
  shopName: 'Feed Ledger',
  language: 'te',
  theme: 'light',
  fontScale: '1',
  backupDir: '',
};

settingsRouter.get('/settings', async (_req, res, next) => {
  try {
    const rows = await prisma.setting.findMany();
    const stored = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    res.json({ ...DEFAULTS, ...stored });
  } catch (e) {
    next(e);
  }
});

settingsRouter.put('/settings', async (req, res, next) => {
  try {
    const body = req.body as Record<string, unknown>;
    for (const [key, value] of Object.entries(body)) {
      await prisma.setting.upsert({
        where: { key },
        update: { value: String(value) },
        create: { key, value: String(value) },
      });
    }
    const rows = await prisma.setting.findMany();
    res.json({ ...DEFAULTS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) });
  } catch (e) {
    next(e);
  }
});

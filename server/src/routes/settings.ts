import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { parseBody } from '../lib/validate.js';

export const settingsRouter = Router();

const DEFAULTS: Record<string, string> = {
  shopName: 'Feed Ledger',
  language: 'te',
  theme: 'light',
  fontScale: '1',
  backupDir: '',
};

// Mirrors MIN_FONT_SCALE/MAX_FONT_SCALE in client/src/lib/fontScale.ts -- the range the
// Settings screen's own <input type="number" min max> already advertises. Duplicated
// (not imported) because server/** must not depend on client/**; keep the two in sync
// by hand if that range ever changes.
const MIN_FONT_SCALE = 0.8;
const MAX_FONT_SCALE = 1.6;

/**
 * Every write route but this one validates its body with a zod schema (parseBody).
 * settings.ts used to iterate `Object.entries(req.body)` and upsert whatever keys and
 * values showed up -- a JSON body of `null` threw a raw TypeError (a 500 with a stack
 * trace reaching the client), and any string could be written under any key.
 *
 * The client (Settings.tsx) always sends the whole settings object it got from GET,
 * with at most one field edited -- so every key below must stay accepted, but nothing
 * else should be. Values are still stored as strings (matching the Setting table's
 * schema and every existing row), just constrained to what each key can sensibly hold.
 */
const settingsInput = z
  .object({
    shopName: z.string().trim().max(200),
    language: z.enum(['te', 'en']),
    theme: z.enum(['light', 'dark']),
    fontScale: z
      .string()
      .refine((v) => {
        const n = Number(v);
        return Number.isFinite(n) && n >= MIN_FONT_SCALE && n <= MAX_FONT_SCALE;
      }, `fontScale must be a number between ${MIN_FONT_SCALE} and ${MAX_FONT_SCALE}`),
    backupDir: z.string().max(500),
  })
  .partial()
  .strict();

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
    const input = parseBody(settingsInput, req.body);
    for (const [key, value] of Object.entries(input)) {
      await prisma.setting.upsert({
        where: { key },
        update: { value },
        create: { key, value },
      });
    }
    const rows = await prisma.setting.findMany();
    res.json({ ...DEFAULTS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) });
  } catch (e) {
    next(e);
  }
});

import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { parseBody } from '../lib/validate.js';
import { entryInput, saveEntry, toLedgerRow, voidEntry } from '../services/entries.js';
import { sortEntries } from '../services/ledger.js';

export const entriesRouter = Router();

/** Parse a route :id param, rejecting anything that isn't a whole number before it reaches Prisma. */
function parseId(raw: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id)) throw new AppError(400, 'Entry id must be a number', 'VALIDATION');
  return id;
}

entriesRouter.post('/entries', async (req, res, next) => {
  try {
    const input = parseBody(entryInput, req.body);
    res.status(201).json(await saveEntry(input));
  } catch (e) {
    next(e);
  }
});

entriesRouter.get('/entries', async (req, res, next) => {
  try {
    const date = String(req.query.date ?? new Date().toISOString().slice(0, 10));
    const entries = await prisma.ledgerEntry.findMany({
      where: { date },
      include: { customer: true, product: true },
    });
    // sortEntries wants the pure LedgerRow shape; map to it just to compute the
    // page order, then re-apply that order to the full rows (with their includes).
    const orderedIds = sortEntries(entries.map(toLedgerRow)).map((r) => r.id);
    const byId = new Map(entries.map((e) => [e.id, e]));
    const ordered = orderedIds.map((id) => {
      const e = byId.get(id);
      if (!e) throw new AppError(500, 'Lost an entry while ordering the sheet', 'INTERNAL');
      return e;
    });
    res.json({
      date,
      entries: ordered,
      totals: {
        sales: ordered.reduce((s, e) => s + e.debit, 0),
        collections: ordered.reduce((s, e) => s + e.credit, 0),
      },
    });
  } catch (e) {
    next(e);
  }
});

entriesRouter.post('/entries/:id/void', async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    res.json(await voidEntry(id));
  } catch (e) {
    next(e);
  }
});

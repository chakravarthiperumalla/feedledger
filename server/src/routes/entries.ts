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

/** The server's local calendar date (this shop runs on IST, not UTC), as YYYY-MM-DD. */
function todayLocal(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * ?date defaults to today (local, not UTC). A repeated ?date=&date= query param makes
 * req.query.date an array, and anything else non-string would silently coerce into a
 * nonsense filter -- reject both instead of guessing.
 */
function parseDateQuery(raw: unknown): string {
  if (raw === undefined) return todayLocal();
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    throw new AppError(400, 'date must be a single YYYY-MM-DD value', 'VALIDATION');
  }
  return raw;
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
    const date = parseDateQuery(req.query.date);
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
    // The book still shows every row, struck through where voided. But the day's totals
    // should reflect real trade: a voided row and its reversal cancel out, so neither counts.
    const counted = ordered.filter((e) => !e.voidedAt && !e.reversalOfId);
    res.json({
      date,
      entries: ordered,
      totals: {
        sales: counted.reduce((s, e) => s + e.debit, 0),
        collections: counted.reduce((s, e) => s + e.credit, 0),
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

import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { parseBody, parseId } from '../lib/validate.js';
import { purchaseInput, savePurchase, voidPurchase } from '../services/purchases.js';
import { toPurchaseRow } from '../services/suppliers.js';
import { isCountedRow, sortEntries } from '../services/ledger.js';
import { todayLocal } from './entries.js';

export const purchasesRouter = Router();

function parseDateQuery(raw: unknown): string {
  if (raw === undefined) return todayLocal();
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    throw new AppError(400, 'date must be a single YYYY-MM-DD value', 'VALIDATION');
  }
  return raw;
}

purchasesRouter.post('/purchases', async (req, res, next) => {
  try {
    res.status(201).json(await savePurchase(parseBody(purchaseInput, req.body)));
  } catch (e) {
    next(e);
  }
});

purchasesRouter.get('/purchases', async (req, res, next) => {
  try {
    const date = parseDateQuery(req.query.date);
    const entries = await prisma.purchaseEntry.findMany({
      where: { date },
      include: { supplier: true, product: true },
    });
    const orderedIds = sortEntries(entries.map(toPurchaseRow)).map((r) => r.id);
    const byId = new Map(entries.map((e) => [e.id, e]));
    const ordered = orderedIds.map((id) => {
      const e = byId.get(id);
      if (!e) throw new AppError(500, 'Lost an entry while ordering the purchase sheet', 'INTERNAL');
      return e;
    });
    // A voided row and its reversal cancel out, so neither counts toward the day's totals
    // -- but both stay visible in the list, struck through, exactly as on the sales sheet.
    const counted = ordered.filter(isCountedRow);
    res.json({
      date,
      entries: ordered,
      totals: {
        purchases: counted.reduce((s, e) => s + e.credit, 0),
        payments: counted.reduce((s, e) => s + e.debit, 0),
      },
    });
  } catch (e) {
    next(e);
  }
});

purchasesRouter.post('/purchases/:id/void', async (req, res, next) => {
  try {
    res.json(await voidPurchase(parseId(req.params.id, 'Purchase')));
  } catch (e) {
    next(e);
  }
});

/**
 * Purchase report over a date range, grouped by feed. `from`/`to` are inclusive and
 * default to the current calendar month. Voided rows and their reversals are excluded
 * -- a report is a statement of real trade, not of keystrokes.
 */
purchasesRouter.get('/reports/purchases', async (req, res, next) => {
  try {
    const today = todayLocal();
    const from = req.query.from === undefined ? `${today.slice(0, 7)}-01` : parseDateQuery(req.query.from);
    const to = req.query.to === undefined ? today : parseDateQuery(req.query.to);

    const entries = await prisma.purchaseEntry.findMany({
      where: { date: { gte: from, lte: to }, type: 'PURCHASE' },
      include: { supplier: true, product: true },
    });
    const counted = entries.filter(isCountedRow);

    const byProduct = new Map<string, {
      productId: number | null; label: string; bags: number; weightKg: number; amount: number;
    }>();
    for (const e of counted) {
      const label = e.product
        ? `${e.product.company} ${e.product.name} ${e.product.size}`
        : '—';
      const key = String(e.productId ?? 'none');
      const row = byProduct.get(key) ?? { productId: e.productId, label, bags: 0, weightKg: 0, amount: 0 };
      row.bags += e.bags ?? 0;
      row.weightKg += e.weightKg ?? 0;
      row.amount += e.amount;
      byProduct.set(key, row);
    }

    res.json({
      from,
      to,
      rows: [...byProduct.values()].sort((a, b) => b.amount - a.amount),
      totals: {
        bags: counted.reduce((s, e) => s + (e.bags ?? 0), 0),
        weightKg: counted.reduce((s, e) => s + (e.weightKg ?? 0), 0),
        amount: counted.reduce((s, e) => s + e.amount, 0),
      },
    });
  } catch (e) {
    next(e);
  }
});

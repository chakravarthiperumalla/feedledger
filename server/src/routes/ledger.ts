import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { AppError, notFound } from '../lib/errors.js';
import { computeBalance, withRunningBalance } from '../services/ledger.js';
import { toLedgerRow } from '../services/entries.js';

export const ledgerRouter = Router();

/** Parse a route :id param, rejecting anything that isn't a whole number before it reaches Prisma. */
function parseId(raw: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id)) throw new AppError(400, 'Customer id must be a number', 'VALIDATION');
  return id;
}

ledgerRouter.get('/customers/:id/ledger', async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    const customer = await prisma.customer.findUnique({ where: { id } });
    if (!customer) throw notFound('Customer');

    const entries = await prisma.ledgerEntry.findMany({
      where: { customerId: id },
      include: { product: true },
    });

    // withRunningBalance/computeBalance want the pure LedgerRow shape; map to it for the
    // arithmetic and page order, then re-attach the running balance to the full rows (with
    // their includes) the client needs -- same pattern GET /api/entries already uses.
    const pureRows = entries.map(toLedgerRow);
    const withBalance = withRunningBalance(customer.openingBalance, pureRows);
    const byId = new Map(entries.map((e) => [e.id, e]));
    const rows = withBalance.map((r) => {
      const full = byId.get(r.id);
      if (!full) throw new AppError(500, 'Lost an entry while building the ledger page', 'INTERNAL');
      return { ...full, runningBalance: r.runningBalance };
    });

    res.json({
      customer,
      openingBalance: customer.openingBalance,
      rows,
      closingBalance: computeBalance(customer.openingBalance, pureRows),
    });
  } catch (e) {
    next(e);
  }
});

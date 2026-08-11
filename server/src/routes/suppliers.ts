import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { AppError, notFound } from '../lib/errors.js';
import { parseBody, parseId } from '../lib/validate.js';
import { toPaise } from '../../../shared/money.js';
import {
  createSupplier,
  refreshSupplierBalance,
  supplierInput,
  toPurchaseRow,
} from '../services/suppliers.js';
import { computeSupplierBalance, withSupplierRunningBalance } from '../services/ledger.js';

export const suppliersRouter = Router();

suppliersRouter.get('/suppliers', async (req, res, next) => {
  try {
    const query = String(req.query.query ?? '').trim();
    res.json(
      await prisma.supplier.findMany({
        where: query
          ? { OR: [{ name: { contains: query } }, { mobile: { contains: query } }] }
          : {},
        orderBy: { name: 'asc' },
      }),
    );
  } catch (e) {
    next(e);
  }
});

suppliersRouter.post('/suppliers', async (req, res, next) => {
  try {
    const input = parseBody(supplierInput, req.body);
    res.status(201).json(await prisma.$transaction((tx) => createSupplier(tx, input)));
  } catch (e) {
    next(e);
  }
});

suppliersRouter.get('/suppliers/:id', async (req, res, next) => {
  try {
    const id = parseId(req.params.id, 'Supplier');
    const supplier = await prisma.supplier.findUnique({ where: { id } });
    if (!supplier) throw notFound('Supplier');
    res.json(supplier);
  } catch (e) {
    next(e);
  }
});

const patchInput = z.object({
  name: z.string().trim().min(1).optional(),
  mobile: z.string().trim().optional(),
  address: z.string().trim().optional(),
  gstin: z.string().trim().optional(),
  notes: z.string().trim().optional(),
  openingBalance: z.number().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});

suppliersRouter.patch('/suppliers/:id', async (req, res, next) => {
  try {
    const id = parseId(req.params.id, 'Supplier');
    const input = parseBody(patchInput, req.body);
    if (!(await prisma.supplier.findUnique({ where: { id } }))) throw notFound('Supplier');

    // currentBalance is a cache of openingBalance + entries, and openingBalance can change
    // here -- update and recompute must commit together, and the recompute always runs so
    // the cache can never drift. Same rule as PATCH /api/customers/:id.
    const updated = await prisma.$transaction(async (tx) => {
      await tx.supplier.update({
        where: { id },
        data: {
          ...input,
          ...(input.openingBalance !== undefined
            ? { openingBalance: toPaise(input.openingBalance) }
            : {}),
        },
      });
      return refreshSupplierBalance(tx, id);
    });
    res.json(updated);
  } catch (e) {
    next(e);
  }
});

/** The supplier statement: every purchase row with the balance as it stood after it. */
suppliersRouter.get('/suppliers/:id/ledger', async (req, res, next) => {
  try {
    const id = parseId(req.params.id, 'Supplier');
    const supplier = await prisma.supplier.findUnique({ where: { id } });
    if (!supplier) throw notFound('Supplier');

    const entries = await prisma.purchaseEntry.findMany({
      where: { supplierId: id },
      include: { product: true },
    });

    const pureRows = entries.map(toPurchaseRow);
    const withBalance = withSupplierRunningBalance(supplier.openingBalance, pureRows);
    const byId = new Map(entries.map((e) => [e.id, e]));
    const rows = withBalance.map((r) => {
      const full = byId.get(r.id);
      if (!full) throw new AppError(500, 'Lost an entry while building the supplier page', 'INTERNAL');
      return { ...full, runningBalance: r.runningBalance };
    });

    res.json({
      supplier,
      openingBalance: supplier.openingBalance,
      rows,
      closingBalance: computeSupplierBalance(supplier.openingBalance, pureRows),
    });
  } catch (e) {
    next(e);
  }
});

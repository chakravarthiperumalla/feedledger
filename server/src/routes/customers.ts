import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { AppError, notFound } from '../lib/errors.js';
import { parseBody } from '../lib/validate.js';
import { compareNames, englishSection, teluguSection } from '../services/indexing.js';
import { completeNames, customerInput, createCustomer, hasUsableName, NAMELESS_MESSAGE } from '../services/customers.js';
import { refreshBalance } from '../services/entries.js';
import { toPaise } from '../../../shared/money.js';

export const customersRouter = Router();

/** Parse a route :id param, rejecting anything that isn't a whole number before it reaches Prisma. */
function parseId(raw: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id)) throw new AppError(400, 'Customer id must be a number', 'VALIDATION');
  return id;
}

customersRouter.get('/customers', async (req, res, next) => {
  try {
    const query = String(req.query.query ?? '').trim();
    const sectionTe = req.query.sectionTe as string | undefined;
    const sectionEn = req.query.sectionEn as string | undefined;
    const script = sectionEn ? 'en' : 'te';

    const customers = await prisma.customer.findMany({
      where: {
        ...(sectionTe ? { sectionTe } : {}),
        ...(sectionEn ? { sectionEn } : {}),
        ...(query
          ? {
              OR: [
                { nameTe: { contains: query } },
                { nameEn: { contains: query } },
                { mobile: { contains: query } },
                { village: { contains: query } },
              ],
            }
          : {}),
      },
    });

    customers.sort((a, b) =>
      script === 'en'
        ? compareNames(a.nameEn, b.nameEn, 'en')
        : compareNames(a.nameTe, b.nameTe, 'te'),
    );
    res.json(customers);
  } catch (e) {
    next(e);
  }
});

customersRouter.post('/customers', async (req, res, next) => {
  try {
    const input = parseBody(customerInput, req.body);
    res.status(201).json(await createCustomer(prisma, input));
  } catch (e) {
    next(e);
  }
});

customersRouter.get('/customers/:id', async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    const customer = await prisma.customer.findUnique({ where: { id } });
    if (!customer) throw notFound('Customer');
    res.json(customer);
  } catch (e) {
    next(e);
  }
});

const patchInput = z.object({
  nameTe: z.string().trim().optional(),
  nameEn: z.string().trim().optional(),
  mobile: z.string().trim().optional(),
  village: z.string().trim().optional(),
  mandal: z.string().trim().optional(),
  district: z.string().trim().optional(),
  gstin: z.string().trim().optional(),
  notes: z.string().trim().optional(),
  openingBalance: z.number().optional(),
  openingBalanceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});

customersRouter.patch('/customers/:id', async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    const input = parseBody(patchInput, req.body);
    const existing = await prisma.customer.findUnique({ where: { id } });
    if (!existing) throw notFound('Customer');

    const mergedNameTe = input.nameTe ?? existing.nameTe;
    const mergedNameEn = input.nameEn ?? existing.nameEn;
    if (!hasUsableName(mergedNameTe, mergedNameEn)) {
      throw new AppError(400, NAMELESS_MESSAGE, 'VALIDATION');
    }
    const { nameTe, nameEn } = completeNames(mergedNameTe, mergedNameEn);

    // currentBalance is a cache of openingBalance + entries. openingBalance can change
    // here, so the update and the recompute must commit together -- run both in one
    // transaction, and always recompute (not just when openingBalance is present in the
    // patch) so the cache can never drift from the ledger, no matter what changes.
    const updated = await prisma.$transaction(async (tx) => {
      await tx.customer.update({
        where: { id },
        data: {
          ...input,
          ...(input.openingBalance !== undefined
            ? { openingBalance: toPaise(input.openingBalance) }
            : {}),
          nameTe,
          nameEn,
          sectionTe: teluguSection(nameTe),
          sectionEn: englishSection(nameEn),
        },
      });
      return refreshBalance(tx, id);
    });
    res.json(updated);
  } catch (e) {
    next(e);
  }
});

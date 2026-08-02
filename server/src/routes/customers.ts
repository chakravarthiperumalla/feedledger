import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { notFound } from '../lib/errors.js';
import { parseBody } from '../lib/validate.js';
import { compareNames, englishSection, teluguSection } from '../services/indexing.js';
import { customerInput, createCustomer } from '../services/customers.js';
import { toPaise } from '../../../shared/money.js';

export const customersRouter = Router();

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
    const customer = await prisma.customer.findUnique({ where: { id: Number(req.params.id) } });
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
    const id = Number(req.params.id);
    const input = parseBody(patchInput, req.body);
    const existing = await prisma.customer.findUnique({ where: { id } });
    if (!existing) throw notFound('Customer');

    const nameTe = input.nameTe ?? existing.nameTe;
    const nameEn = input.nameEn ?? existing.nameEn;

    const updated = await prisma.customer.update({
      where: { id },
      data: {
        ...input,
        ...(input.openingBalance !== undefined
          ? { openingBalance: toPaise(input.openingBalance) }
          : {}),
        sectionTe: teluguSection(nameTe),
        sectionEn: englishSection(nameEn),
      },
    });
    res.json(updated);
  } catch (e) {
    next(e);
  }
});

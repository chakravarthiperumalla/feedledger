import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { AppError, notFound } from '../lib/errors.js';
import { parseBody } from '../lib/validate.js';
import { toPaise } from '../../../shared/money.js';

export const productsRouter = Router();

/** Parse a route :id param, rejecting anything that isn't a whole number before it reaches Prisma. */
function parseId(raw: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id)) throw new AppError(400, 'Product id must be a number', 'VALIDATION');
  return id;
}

const productInput = z.object({
  company: z.string().trim().min(1),
  name: z.string().trim().min(1),
  size: z.string().trim().min(1),
  bagWeightKg: z.number().int().positive(),
  lastRate: z.number().nonnegative().default(0),
  rateBasis: z.enum(['PER_BAG', 'PER_TON']).default('PER_BAG'),
});

productsRouter.get('/products', async (req, res, next) => {
  try {
    const all = req.query.all === 'true';
    res.json(
      await prisma.feedProduct.findMany({
        where: all ? {} : { active: true },
        orderBy: [{ company: 'asc' }, { name: 'asc' }, { size: 'asc' }],
      }),
    );
  } catch (e) {
    next(e);
  }
});

productsRouter.post('/products', async (req, res, next) => {
  try {
    const input = parseBody(productInput, req.body);
    const exists = await prisma.feedProduct.findUnique({
      where: {
        company_name_size: { company: input.company, name: input.name, size: input.size },
      },
    });
    if (exists) throw new AppError(409, 'That feed already exists', 'DUPLICATE');
    res.status(201).json(
      await prisma.feedProduct.create({
        data: { ...input, lastRate: toPaise(input.lastRate) },
      }),
    );
  } catch (e) {
    next(e);
  }
});

productsRouter.patch('/products/:id', async (req, res, next) => {
  try {
    const input = parseBody(productInput.partial().extend({ active: z.boolean().optional() }), req.body);
    const id = parseId(req.params.id);
    if (!(await prisma.feedProduct.findUnique({ where: { id } }))) throw notFound('Feed');
    res.json(
      await prisma.feedProduct.update({
        where: { id },
        data: {
          ...input,
          ...(input.lastRate !== undefined ? { lastRate: toPaise(input.lastRate) } : {}),
        },
      }),
    );
  } catch (e) {
    next(e);
  }
});

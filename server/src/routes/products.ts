import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { AppError, notFound } from '../lib/errors.js';
import { parseBody, parseId } from '../lib/validate.js';
import { toPaise } from '../../../shared/money.js';

export const productsRouter = Router();

/**
 * `rateBasis` is NOT accepted here on purpose. The schema stores it (default "PER_BAG")
 * and used to let a client set it to "PER_TON" too, but `resolveAmount` in
 * services/entries.ts always prices a sale as `rate x bags` -- it never reads
 * `rateBasis` at all. A product saved with "PER_TON" would therefore have every sale
 * against it priced as if the rate were per-bag: roughly 25-40x wrong (a bag is
 * ~25-50kg, so "per ton" and "per bag" rates differ by that same factor), and nothing
 * in the app would ever notice or warn about it.
 *
 * The client has no field for this either, so today it is unreachable -- but an
 * unreachable-until-someone-wires-it-up mispricing bug is worse than no field at all.
 * Rather than guess at per-ton pricing semantics no workflow has actually exercised yet
 * (does "amount" override still apply? does weightKg or bags drive the multiply?),
 * this closes the hole at the API surface: every product is created and stays PER_BAG
 * until amount calculation is actually taught to honour the basis, with its own tests,
 * the day a real per-ton product shows up.
 */
const productInput = z.object({
  company: z.string().trim().min(1),
  name: z.string().trim().min(1),
  size: z.string().trim().min(1),
  bagWeightKg: z.number().int().positive(),
  lastRate: z.number().nonnegative().default(0),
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
    const id = parseId(req.params.id, 'Product');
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

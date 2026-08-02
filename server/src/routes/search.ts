import { Router } from 'express';
import { prisma } from '../lib/prisma.js';

export const searchRouter = Router();

searchRouter.get('/search', async (req, res, next) => {
  try {
    const q = String(req.query.q ?? '').trim();
    if (!q) {
      res.json({ query: q, customers: [], entries: [] });
      return;
    }

    const [customers, entries] = await Promise.all([
      prisma.customer.findMany({
        where: {
          OR: [
            { nameTe: { contains: q } },
            { nameEn: { contains: q } },
            { mobile: { contains: q } },
            { village: { contains: q } },
            { mandal: { contains: q } },
            { district: { contains: q } },
          ],
        },
        take: 20,
      }),
      prisma.ledgerEntry.findMany({
        where: {
          OR: [
            { invoiceNo: { contains: q } },
            { remarks: { contains: q } },
            { date: { contains: q } },
            { product: { name: { contains: q } } },
            { product: { company: { contains: q } } },
          ],
        },
        include: { customer: true, product: true },
        orderBy: { id: 'desc' },
        take: 20,
      }),
    ]);

    res.json({ query: q, customers, entries });
  } catch (e) {
    next(e);
  }
});

import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { isCountedRow } from '../services/ledger.js';
import { todayLocal } from './entries.js';

export const dashboardRouter = Router();

/** The last 12 months as YYYY-MM, oldest first. */
function lastTwelveMonths(today: Date): string[] {
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(today.getFullYear(), today.getMonth() - (11 - i), 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
}

dashboardRouter.get('/dashboard', async (_req, res, next) => {
  try {
    // Local calendar date -- this shop runs on IST, not UTC.
    const today = todayLocal();

    const [todayEntries, customers, recent, allEntries] = await Promise.all([
      prisma.ledgerEntry.findMany({ where: { date: today } }),
      prisma.customer.findMany({ orderBy: { currentBalance: 'desc' } }),
      prisma.ledgerEntry.findMany({
        include: { customer: true, product: true },
        orderBy: { id: 'desc' },
        take: 10,
      }),
      prisma.ledgerEntry.findMany({
        select: {
          date: true, debit: true, credit: true, voidedAt: true, reversalOfId: true,
        },
      }),
    ]);

    // Money totals exclude cancelled trade: a voided row and its reversal cancel out and
    // must not inflate today's totals or the monthly series -- same rule GET /api/entries
    // applies to its day totals.
    const countedToday = todayEntries.filter(isCountedRow);
    const countedAll = allEntries.filter(isCountedRow);

    const monthly = lastTwelveMonths(new Date()).map((month) => {
      const rows = countedAll.filter((e) => e.date.startsWith(month));
      return {
        month,
        sales: rows.reduce((s, e) => s + e.debit, 0),
        collections: rows.reduce((s, e) => s + e.credit, 0),
      };
    });

    res.json({
      today: {
        sales: countedToday.reduce((s, e) => s + e.debit, 0),
        collections: countedToday.reduce((s, e) => s + e.credit, 0),
      },
      // Only positive balances (what customers owe) count toward outstanding -- a customer
      // in credit must not reduce it.
      outstanding: customers.reduce((s, c) => s + Math.max(c.currentBalance, 0), 0),
      customerCount: customers.length,
      topCustomers: customers.slice(0, 5),
      recent,
      monthly,
    });
  } catch (e) {
    next(e);
  }
});

import { describe, it, expect, beforeEach } from 'vitest';
import { prisma } from '../src/lib/prisma.js';
import { resetDb } from './helpers/db.js';

describe('schema', () => {
  beforeEach(resetDb);

  it('stores a customer with both name scripts and a unique page number', async () => {
    const c = await prisma.customer.create({
      data: {
        nameTe: 'కృష్ణ మోహన్',
        nameEn: 'Krishna Mohan',
        pageNumber: 12,
        sectionTe: 'క',
        sectionEn: 'K',
        openingBalanceDate: '2026-08-01',
        openingBalance: 4260000,
      },
    });
    expect(c.id).toBeGreaterThan(0);
    expect(c.status).toBe('ACTIVE');
    expect(c.currentBalance).toBe(0);

    await expect(
      prisma.customer.create({
        data: {
          nameTe: 'కిరణ్', nameEn: 'Kiran', pageNumber: 12,
          sectionTe: 'క', sectionEn: 'K', openingBalanceDate: '2026-08-01',
        },
      }),
    ).rejects.toThrow();
  });
});

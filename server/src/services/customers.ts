import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { toPaise } from '../../../shared/money.js';
import { englishSection, suggestTeluguName, teluguSection } from './indexing.js';

/** Prisma client or an open transaction — both satisfy the calls below. */
export type Db = PrismaClient | Prisma.TransactionClient;

export const customerInput = z
  .object({
    nameTe: z.string().trim().default(''),
    nameEn: z.string().trim().default(''),
    mobile: z.string().trim().optional(),
    village: z.string().trim().optional(),
    mandal: z.string().trim().optional(),
    district: z.string().trim().optional(),
    gstin: z.string().trim().optional(),
    notes: z.string().trim().optional(),
    openingBalance: z.number().default(0),
    openingBalanceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
  })
  .refine((v) => v.nameTe.length > 0 || v.nameEn.length > 0, {
    message: 'A customer needs a name in Telugu or English',
    path: ['nameTe'],
  });

export type CustomerInput = z.infer<typeof customerInput>;

/** Page numbers run in creation order, like pages filling up in the book. */
export async function nextPageNumber(db: Db): Promise<number> {
  const last = await db.customer.findFirst({
    orderBy: { pageNumber: 'desc' },
    select: { pageNumber: true },
  });
  return (last?.pageNumber ?? 0) + 1;
}

/** Fill whichever name script is missing, so both ladders always have an entry. */
export function completeNames(nameTe: string, nameEn: string) {
  const te = nameTe.trim();
  const en = nameEn.trim();
  return {
    nameTe: te || suggestTeluguName(en),
    nameEn: en || te, // no Telugu -> Latin transliteration; the Telugu name stands in
  };
}

export async function createCustomer(db: Db, input: CustomerInput) {
  const { nameTe, nameEn } = completeNames(input.nameTe, input.nameEn);
  const openingBalance = toPaise(input.openingBalance);
  return db.customer.create({
    data: {
      ...input,
      nameTe,
      nameEn,
      openingBalance,
      currentBalance: openingBalance,
      sectionTe: teluguSection(nameTe),
      sectionEn: englishSection(nameEn),
      pageNumber: await nextPageNumber(db),
    },
  });
}

import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { notFound } from '../lib/errors.js';
import { toPaise } from '../../../shared/money.js';
import { computeSupplierBalance, type LedgerRow } from './ledger.js';
import type { PurchaseEntry as PrismaPurchaseEntry } from '@prisma/client';

/**
 * Suppliers carry a single name, not the Telugu/English pair customers do: the shop
 * buys from feed mills and dealers, whose names are printed on the invoice in whichever
 * script the mill uses, and there is no alphabetical supplier book to file them into.
 */
export const supplierInput = z.object({
  name: z.string().trim().min(1, 'A supplier needs a name'),
  mobile: z.string().trim().optional(),
  address: z.string().trim().optional(),
  gstin: z.string().trim().optional(),
  notes: z.string().trim().optional(),
  openingBalance: z.number().default(0),
  status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
});

export type SupplierInput = z.infer<typeof supplierInput>;

export async function createSupplier(db: Prisma.TransactionClient, input: SupplierInput) {
  const openingBalance = toPaise(input.openingBalance);
  return db.supplier.create({
    data: { ...input, openingBalance, currentBalance: openingBalance },
  });
}

/** A PurchaseEntry row reduced to the shape the balance helpers work on. */
export function toPurchaseRow(row: PrismaPurchaseEntry): LedgerRow {
  return {
    id: row.id,
    date: row.date,
    type: row.type as LedgerRow['type'],
    debit: row.debit,
    credit: row.credit,
    voidedAt: row.voidedAt,
  };
}

/**
 * Recompute a supplier's cached balance from every purchase row they have.
 * The only function allowed to write Supplier.currentBalance -- the mirror of
 * refreshBalance() on the customer side, and for the same reason: one recompute,
 * so the cache can never drift from the entries it summarises.
 */
export async function refreshSupplierBalance(tx: Prisma.TransactionClient, supplierId: number) {
  const supplier = await tx.supplier.findUnique({ where: { id: supplierId } });
  if (!supplier) throw notFound('Supplier');
  const rows = await tx.purchaseEntry.findMany({ where: { supplierId } });
  const currentBalance = computeSupplierBalance(supplier.openingBalance, rows.map(toPurchaseRow));
  return tx.supplier.update({ where: { id: supplierId }, data: { currentBalance } });
}

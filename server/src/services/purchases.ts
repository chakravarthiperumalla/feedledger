import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError, notFound } from '../lib/errors.js';
import { multiplyPaise, toPaise } from '../../../shared/money.js';
import { splitPurchaseAmount, type PurchaseType } from './ledger.js';
import { createSupplier, refreshSupplierBalance, supplierInput } from './suppliers.js';
import { parseBody } from '../lib/validate.js';

/** Every field the supplier form accepts, all optional -- a purchase supplies its own
 *  fallbacks below, exactly as newCustomerInput does on the sales side. */
const newSupplierInput = z.object({
  name: z.string().trim().optional(),
  mobile: z.string().trim().optional(),
  address: z.string().trim().optional(),
  gstin: z.string().trim().optional(),
  notes: z.string().trim().optional(),
  openingBalance: z.number().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});

export const purchaseInput = z
  .object({
    supplierId: z.number().int().positive().optional(),
    newSupplier: newSupplierInput.optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a YYYY-MM-DD date'),
    type: z.enum(['PURCHASE', 'PAYMENT', 'OPENING', 'ADJUSTMENT']),
    invoiceNo: z.string().trim().optional(),
    productId: z.number().int().positive().optional(),
    bags: z.number().int().nonnegative().optional(),
    weightKg: z.number().int().nonnegative().optional(),
    /** The purchase rate for THIS delivery. Never read from or written to the feed master. */
    rate: z.number().nonnegative().optional(),
    amount: z.number().optional(),
    paymentMode: z.enum(['CASH', 'UPI', 'BANK', 'CHEQUE']).optional(),
    remarks: z.string().trim().optional(),
    confirmDuplicate: z.boolean().default(false),
  })
  .refine((v) => v.supplierId !== undefined || v.newSupplier !== undefined, {
    message: 'A purchase needs a supplier',
    path: ['supplierId'],
  })
  .refine((v) => v.amount !== undefined || (v.bags !== undefined && v.rate !== undefined), {
    message: 'Give an amount, or bags and a rate',
    path: ['amount'],
  });

export type PurchaseInput = z.infer<typeof purchaseInput>;

function deriveWeightKg(input: PurchaseInput, bagWeightKg: number | null): number | null {
  if (input.weightKg !== undefined) return input.weightKg;
  if (bagWeightKg === null || input.bags === undefined) return null;
  return input.bags * bagWeightKg;
}

/** Amount in paise: given directly, or bags x rate — the same rule the sales side uses. */
function resolveAmount(input: PurchaseInput, bagWeightKg: number | null): {
  amount: number;
  rate: number | null;
  weightKg: number | null;
} {
  const rate = input.rate === undefined ? null : toPaise(input.rate);
  const weightKg = deriveWeightKg(input, bagWeightKg);
  if (input.amount !== undefined) {
    return { amount: toPaise(input.amount), rate, weightKg };
  }
  const bags = input.bags ?? 0;
  return { amount: multiplyPaise(rate ?? 0, bags), rate, weightKg };
}

/**
 * Save a purchase: create the supplier if needed, write the entry, move stock and
 * refresh the supplier balance -- all in one transaction, so a failure leaves nothing
 * behind. The purchase rate stays on this row; the feed master holds no price.
 */
export async function savePurchase(input: PurchaseInput) {
  return prisma.$transaction(async (tx) => {
    let supplierId = input.supplierId;
    if (!supplierId) {
      const supplied = input.newSupplier ?? {};
      const parsed = parseBody(supplierInput, {
        name: supplied.name ?? '',
        mobile: supplied.mobile,
        address: supplied.address,
        gstin: supplied.gstin,
        notes: supplied.notes,
        openingBalance: supplied.openingBalance ?? 0,
        status: supplied.status ?? 'ACTIVE',
      });
      supplierId = (await createSupplier(tx, parsed)).id;
    } else if (!(await tx.supplier.findUnique({ where: { id: supplierId } }))) {
      throw notFound('Supplier');
    }

    const product = input.productId
      ? await tx.feedProduct.findUnique({ where: { id: input.productId } })
      : null;
    if (input.productId && !product) throw notFound('Product');
    const { amount, rate, weightKg } = resolveAmount(input, product?.bagWeightKg ?? null);

    if (!input.confirmDuplicate) {
      const duplicate = await tx.purchaseEntry.findFirst({
        where: {
          supplierId, date: input.date, amount, type: input.type,
          voidedAt: null, reversalOfId: null,
        },
      });
      if (duplicate) {
        throw new AppError(
          409,
          'The same amount was already entered for this supplier today',
          'DUPLICATE',
        );
      }
    }

    const { debit, credit } = splitPurchaseAmount(input.type as PurchaseType, amount);
    // Unlike a sale, a purchase invoice number is NOT generated. The number that matters
    // is the mill's, printed on the delivery note the shopkeeper is copying from -- issuing
    // our own here would put a FeedLedger number on a document the supplier has never seen
    // and make the two impossible to reconcile.
    const invoiceNo = input.invoiceNo && input.invoiceNo.length > 0 ? input.invoiceNo : null;

    const entry = await tx.purchaseEntry.create({
      data: {
        supplierId,
        date: input.date,
        type: input.type,
        invoiceNo,
        productId: input.productId ?? null,
        bags: input.bags ?? null,
        weightKg,
        rate,
        amount,
        debit,
        credit,
        paymentMode: input.paymentMode ?? null,
        remarks: input.remarks ?? null,
      },
    });

    // Stock rises only on an actual delivery. A PAYMENT to the supplier settles money
    // already owed and moves no feed, so it must not touch the shed count.
    if (product && input.bags && input.type === 'PURCHASE') {
      await tx.feedProduct.update({
        where: { id: product.id },
        data: { currentStock: { increment: input.bags } },
      });
    }

    const supplier = await refreshSupplierBalance(tx, supplierId);
    return { entry, supplier };
  });
}

/** Strike a purchase through: mark it voided and append the entry that cancels it. */
export async function voidPurchase(id: number) {
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const original = await tx.purchaseEntry.findUnique({ where: { id } });
    if (!original) throw notFound('Purchase');
    if (original.voidedAt) throw new AppError(400, 'This entry is already voided', 'ALREADY_VOID');
    if (original.reversalOfId) {
      throw new AppError(400, 'A reversal entry cannot itself be voided', 'CANNOT_VOID_REVERSAL');
    }

    const marked = await tx.purchaseEntry.update({ where: { id }, data: { voidedAt: new Date() } });

    // Swap the columns to cancel the original exactly, storing the signed amount that
    // reproduces those swapped columns through splitPurchaseAmount itself -- so every
    // row still satisfies splitPurchaseAmount(row.type, row.amount) === {debit, credit}.
    const reversalAmount = original.debit - original.credit;
    const { debit, credit } = splitPurchaseAmount('ADJUSTMENT', reversalAmount);
    const reversal = await tx.purchaseEntry.create({
      data: {
        supplierId: original.supplierId,
        date: original.date,
        type: 'ADJUSTMENT',
        amount: reversalAmount,
        debit,
        credit,
        reversalOfId: original.id,
        remarks: `Reversal of ${original.invoiceNo ?? `entry ${original.id}`}`,
      },
    });

    // Take the delivered bags back out of stock, mirroring the increment on save. Only
    // a PURCHASE ever added any, so only a PURCHASE removes any here.
    if (original.productId && original.bags && original.type === 'PURCHASE') {
      await tx.feedProduct.update({
        where: { id: original.productId },
        data: { currentStock: { decrement: original.bags } },
      });
    }

    await refreshSupplierBalance(tx, original.supplierId);
    return { original: marked, reversal };
  });
}

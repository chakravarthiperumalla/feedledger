import { z } from 'zod';
import type { Prisma, LedgerEntry as PrismaLedgerEntry } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError, notFound } from '../lib/errors.js';
import { multiplyPaise, toPaise } from '../../../shared/money.js';
import { computeBalance, splitAmount, type EntryType, type LedgerRow } from './ledger.js';
import { createCustomer, customerInput } from './customers.js';
import { parseBody } from '../lib/validate.js';

/**
 * customerInput carries a .refine() (it's a ZodEffects, not a ZodObject), so it has no
 * .partial(). Describe the "new customer" shape independently instead: every field the
 * customer form accepts, all optional here because an entry supplies its own date/name
 * fallbacks below. The object gets re-validated through customerInput itself (via
 * parseBody) before it reaches createCustomer, so it is held to the same rules as a
 * customer created through POST /api/customers.
 */
const newCustomerInput = z.object({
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

export const entryInput = z
  .object({
    customerId: z.number().int().positive().optional(),
    newCustomer: newCustomerInput.optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a YYYY-MM-DD date'),
    type: z.enum(['SALE', 'PAYMENT', 'OPENING', 'ADJUSTMENT']),
    invoiceNo: z.string().trim().optional(),
    productId: z.number().int().positive().optional(),
    bags: z.number().int().nonnegative().optional(),
    weightKg: z.number().int().nonnegative().optional(),
    rate: z.number().nonnegative().optional(),
    amount: z.number().optional(),
    paymentMode: z.enum(['CASH', 'UPI', 'BANK', 'CHEQUE']).optional(),
    remarks: z.string().trim().optional(),
    confirmDuplicate: z.boolean().default(false),
  })
  .refine((v) => v.customerId !== undefined || v.newCustomer !== undefined, {
    message: 'An entry needs a customer',
    path: ['customerId'],
  })
  .refine((v) => v.amount !== undefined || (v.bags !== undefined && v.rate !== undefined), {
    message: 'Give an amount, or bags and a rate',
    path: ['amount'],
  });

export type EntryInput = z.infer<typeof entryInput>;

/** Invoice series restarts each calendar year: FL-2026-0001. */
export async function nextInvoiceNo(tx: Prisma.TransactionClient, date: string): Promise<string> {
  const year = date.slice(0, 4);
  const counter = await tx.counter.upsert({
    where: { key: `invoice-${year}` },
    update: { value: { increment: 1 } },
    create: { key: `invoice-${year}`, value: 1 },
  });
  return `FL-${year}-${String(counter.value).padStart(4, '0')}`;
}

/** weightKg: given directly, or bags x product.bagWeightKg when both are known. */
function deriveWeightKg(input: EntryInput, bagWeightKg: number | null): number | null {
  if (input.weightKg !== undefined) return input.weightKg;
  if (bagWeightKg === null || input.bags === undefined) return null;
  return input.bags * bagWeightKg;
}

/** Amount in paise: given directly, or bags x rate. Weight is derived the same way on both paths. */
function resolveAmount(input: EntryInput, bagWeightKg: number | null): {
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
  const amount = multiplyPaise(rate ?? 0, bags);
  return { amount, rate, weightKg };
}

/** Turn a Prisma LedgerEntry row into the pure LedgerRow shape computeBalance/sortEntries expect. */
export function toLedgerRow(row: PrismaLedgerEntry): LedgerRow {
  return {
    id: row.id,
    date: row.date,
    type: row.type as EntryType,
    debit: row.debit,
    credit: row.credit,
    voidedAt: row.voidedAt,
  };
}

/**
 * Recompute the cached balance from every entry the customer has.
 *
 * The only function in the codebase allowed to write Customer.currentBalance --
 * exported so routes/customers.ts can reuse it too (PATCH changes openingBalance,
 * which the cache is derived from, so it must go through the same recompute rather
 * than a second, possibly-diverging implementation).
 */
export async function refreshBalance(tx: Prisma.TransactionClient, customerId: number) {
  const customer = await tx.customer.findUnique({ where: { id: customerId } });
  if (!customer) throw notFound('Customer');
  const rows = await tx.ledgerEntry.findMany({ where: { customerId } });
  const currentBalance = computeBalance(customer.openingBalance, rows.map(toLedgerRow));
  return tx.customer.update({ where: { id: customerId }, data: { currentBalance } });
}

/**
 * The critical path. Creates the customer if needed, writes the entry, refreshes
 * the balance, bumps the invoice counter and moves stock -- all in one transaction,
 * so a failure leaves nothing behind.
 */
export async function saveEntry(input: EntryInput) {
  return prisma.$transaction(async (tx) => {
    let customerId = input.customerId;
    if (!customerId) {
      const newCustomer = input.newCustomer ?? {};
      const parsedCustomer = parseBody(customerInput, {
        nameTe: newCustomer.nameTe ?? '',
        nameEn: newCustomer.nameEn ?? '',
        mobile: newCustomer.mobile,
        village: newCustomer.village,
        mandal: newCustomer.mandal,
        district: newCustomer.district,
        gstin: newCustomer.gstin,
        notes: newCustomer.notes,
        openingBalance: newCustomer.openingBalance ?? 0,
        openingBalanceDate: newCustomer.openingBalanceDate ?? input.date,
        status: newCustomer.status ?? 'ACTIVE',
      });
      const created = await createCustomer(tx, parsedCustomer);
      customerId = created.id;
    } else {
      const exists = await tx.customer.findUnique({ where: { id: customerId } });
      if (!exists) throw notFound('Customer');
    }

    const product = input.productId
      ? await tx.feedProduct.findUnique({ where: { id: input.productId } })
      : null;
    if (input.productId && !product) throw notFound('Product');
    const { amount, rate, weightKg } = resolveAmount(input, product?.bagWeightKg ?? null);

    if (!input.confirmDuplicate) {
      // A voided row (and the reversal that cancels it) is not a live entry any more --
      // matching against one would trip a spurious 409 exactly when the shopkeeper is
      // already fixing a mistake by retyping the same corrected amount the same day.
      const duplicate = await tx.ledgerEntry.findFirst({
        where: {
          customerId, date: input.date, amount, type: input.type,
          voidedAt: null, reversalOfId: null,
        },
      });
      if (duplicate) {
        throw new AppError(
          409,
          'The same amount was already entered for this customer today',
          'DUPLICATE',
        );
      }
    }

    const { debit, credit } = splitAmount(input.type, amount);
    // Blank/whitespace-only invoiceNo (zod already trimmed it to '') means "not supplied" --
    // a web form that leaves the field untouched submits '', not undefined.
    const suppliedInvoiceNo = input.invoiceNo && input.invoiceNo.length > 0 ? input.invoiceNo : undefined;
    const invoiceNo =
      suppliedInvoiceNo ?? (input.type === 'SALE' ? await nextInvoiceNo(tx, input.date) : null);

    const entry = await tx.ledgerEntry.create({
      data: {
        customerId,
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

    // The rate is NOT written back to the feed master. It was agreed with this customer
    // for this sale and it lives on this row alone -- the same customer buying the same
    // feed tomorrow at a different rate must leave today's figure untouched, and the
    // statement must always show the rate that was actually charged. (This is why
    // FeedProduct no longer has a `lastRate` column at all.)
    //
    // Stock, by contrast, is physical: bags sold have left the shed, so the feed master's
    // count comes down. Allowed to go negative on purpose -- a shopkeeper who records a
    // sale before the purchase that supplied it should see a negative figure to correct,
    // not have the sale rejected mid-entry.
    if (product && input.bags) {
      await tx.feedProduct.update({
        where: { id: product.id },
        data: { currentStock: { decrement: input.bags } },
      });
    }

    const customer = await refreshBalance(tx, customerId);
    return { entry, customer };
  });
}

/** Strike a row through: mark it voided and append the entry that cancels it. */
export async function voidEntry(id: number) {
  return prisma.$transaction(async (tx) => {
    const original = await tx.ledgerEntry.findUnique({ where: { id } });
    if (!original) throw notFound('Entry');
    if (original.voidedAt) throw new AppError(400, 'This entry is already voided', 'ALREADY_VOID');
    if (original.reversalOfId) {
      throw new AppError(400, 'A reversal entry cannot itself be voided', 'CANNOT_VOID_REVERSAL');
    }

    const marked = await tx.ledgerEntry.update({
      where: { id },
      data: { voidedAt: new Date() },
    });

    // The reversal swaps the original's columns (debit<->credit) to cancel it exactly. Store
    // the signed amount that reproduces those swapped columns through splitAmount itself, so
    // every row -- reversals included -- satisfies splitAmount(row.type, row.amount) === {debit, credit}.
    const reversalAmount = original.credit - original.debit;
    const { debit, credit } = splitAmount('ADJUSTMENT', reversalAmount);
    const reversal = await tx.ledgerEntry.create({
      data: {
        customerId: original.customerId,
        date: original.date,
        type: 'ADJUSTMENT',
        amount: reversalAmount,
        debit,
        credit,
        reversalOfId: original.id,
        remarks: `Reversal of ${original.invoiceNo ?? `entry ${original.id}`}`,
      },
    });

    // Put the bags back. Voiding is how a mis-keyed sale is undone, so the stock the
    // sale took out has to come back with it -- otherwise every correction quietly
    // shrinks the shed by the mistake's quantity.
    if (original.productId && original.bags) {
      await tx.feedProduct.update({
        where: { id: original.productId },
        data: { currentStock: { increment: original.bags } },
      });
    }

    await refreshBalance(tx, original.customerId);
    return { original: marked, reversal };
  });
}

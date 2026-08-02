import { prisma } from '../../src/lib/prisma.js';

/** Wipes every table. Call in beforeEach of any DB-touching test. */
export async function resetDb() {
  await prisma.ledgerEntry.deleteMany();
  await prisma.customer.deleteMany();
  await prisma.feedProduct.deleteMany();
  await prisma.counter.deleteMany();
  await prisma.setting.deleteMany();
}

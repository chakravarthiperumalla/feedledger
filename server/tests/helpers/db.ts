import { prisma } from '../../src/lib/prisma.js';
import { TEST_DATABASE_URL } from './testDbUrl.js';

/**
 * Refuses to run unless DATABASE_URL is unmistakably the test database. This is the
 * last line of defense against this destructive helper ever touching the shop's real
 * feedledger.db -- fail loudly here rather than silently wiping production data.
 */
function assertTestDatabase() {
  const url = process.env.DATABASE_URL;
  if (url !== TEST_DATABASE_URL) {
    throw new Error(
      'resetDb() refused to run: DATABASE_URL is ' +
        `${JSON.stringify(url ?? null)}, not the test database (${JSON.stringify(TEST_DATABASE_URL)}). ` +
        'This almost certainly means vitest.config.ts is not overriding DATABASE_URL before ' +
        'tests run -- fix that before letting this helper delete anything.',
    );
  }
}

/** Wipes every table. Call in beforeEach of any DB-touching test. */
export async function resetDb() {
  assertTestDatabase();
  await prisma.ledgerEntry.deleteMany();
  await prisma.customer.deleteMany();
  // Purchases reference both Supplier and FeedProduct, so they go first -- otherwise the
  // supplier delete below trips the foreign key and every test after it inherits the mess.
  await prisma.purchaseEntry.deleteMany();
  await prisma.supplier.deleteMany();
  await prisma.feedProduct.deleteMany();
  await prisma.counter.deleteMany();
  await prisma.setting.deleteMany();
}

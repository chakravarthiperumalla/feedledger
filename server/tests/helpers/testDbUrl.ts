/**
 * The one definition of "which database the test suite is allowed to touch."
 *
 * vitest.config.ts sets DATABASE_URL to this before any test file (and therefore
 * before src/lib/prisma.ts) is loaded; the global setup pushes the schema to this
 * same file; and resetDb() in helpers/db.ts refuses to run unless DATABASE_URL
 * still equals this. Three places, one constant, so nothing can drift out of sync
 * and point a destructive helper at the shop's real feedledger.db.
 */
export const TEST_DATABASE_URL = 'file:./test.db';

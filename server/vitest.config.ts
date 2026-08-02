import { defineConfig } from 'vitest/config';
import { TEST_DATABASE_URL } from './tests/helpers/testDbUrl.js';

// Point every test run at its own SQLite file -- never the shop's real feedledger.db.
// This assignment runs as soon as Vitest evaluates this config module, which happens
// in the main process before any test file (and therefore before src/lib/prisma.ts,
// which reads DATABASE_URL when it constructs its PrismaClient) is loaded. Setting it
// here, rather than only in `test.env` below, is what guarantees the ordering: config
// evaluation always precedes worker/test execution, so this can't lose a race.
process.env.DATABASE_URL = TEST_DATABASE_URL;

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    fileParallelism: false, // one shared SQLite test file
    // Belt-and-suspenders: also inject it into whatever environment Vitest hands to
    // test workers, in case they don't simply inherit this process's env.
    env: {
      DATABASE_URL: TEST_DATABASE_URL,
    },
    globalSetup: ['./tests/helpers/globalSetup.ts'],
  },
});

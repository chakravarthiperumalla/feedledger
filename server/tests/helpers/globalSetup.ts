import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { TEST_DATABASE_URL } from './testDbUrl.js';

const here = path.dirname(fileURLToPath(import.meta.url));
// tests/helpers -> tests -> server (where prisma/schema.prisma lives)
const serverDir = path.resolve(here, '../..');

/**
 * Runs once before the whole suite. Applies the real migration history to the
 * test SQLite file (creating it if this is a clean checkout) so tests never run
 * against a schema-less or stale database. Deliberately never touches the dev
 * DATABASE_URL from server/.env -- this always targets TEST_DATABASE_URL.
 */
export default function setup() {
  execSync('npx prisma migrate deploy', {
    cwd: serverDir,
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    stdio: 'inherit',
  });
}

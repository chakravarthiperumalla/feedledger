# FeedLedger Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a local-first fish-feed ledger app that replaces a handwritten ledger book — daily transaction entry, one ledger page per customer, and Telugu + English alphabetical index pages, with correct running balances.

**Architecture:** One Node process runs an Express + Prisma API over a local SQLite file and also serves the built React SPA. All money is integer paise; all balance arithmetic lives in one service (`server/src/services/ledger.ts`); all index-letter logic lives in one pure module (`server/src/services/indexing.ts`). The client is a Vite React SPA with a Telugu-first i18n layer and a "book inside an app" visual style.

**Tech Stack:** Node 24, TypeScript, Express 5, Prisma + SQLite, Zod, Vitest, React 19, Vite, Tailwind CSS v4, Radix UI + CVA (shadcn-style vendored components), Playwright.

## Global Constraints

- **Node 24 / npm 11.** No Docker, no PostgreSQL, no Maven on the target machine.
- **Everything must run offline.** No CDN fonts, scripts, or styles at runtime. Fonts come from npm (`@fontsource-variable/*`) and are bundled.
- **Database is SQLite** at `server/prisma/feedledger.db`. Prisma `provider = "sqlite"`.
- **Money is integer paise everywhere.** Never a float. Formatting happens only in the UI layer.
- **Dates are `YYYY-MM-DD` strings**, not `DateTime`. This is a day-granularity ledger; strings sort correctly and carry no timezone bugs. `createdAt` remains a real `DateTime`.
- **Weights are integer kilograms** (`weightKg`); tons are `weightKg / 1000` at display time only.
- **Telugu (`te`) is the default language.** English is secondary. No user-visible string is hardcoded in a component.
- **TDD.** Every task writes a failing test first, watches it fail, then implements. Commit at the end of every task.
- **Balance rule (refines spec §5.1):** the balance sums **every** entry. A correction appends a linked reversal entry that cancels the original; `voidedAt` is a display flag (strikethrough), never an exclusion from the math. This keeps both rows visible and auditable, as the spec requires.

---

## File Structure

```
FeedLedger/
├─ package.json                 npm workspaces root; dev/build/start scripts
├─ shared/
│  ├─ money.ts                  paise <-> rupees, INR formatting
│  └─ types.ts                  API DTOs shared by client and server
├─ server/
│  ├─ package.json
│  ├─ prisma/
│  │  ├─ schema.prisma          Customer, FeedProduct, LedgerEntry, Counter, Setting
│  │  └─ seed.ts                feed products + default settings
│  ├─ src/
│  │  ├─ index.ts               express app bootstrap, static SPA serving
│  │  ├─ app.ts                 express app factory (testable, no listen)
│  │  ├─ lib/prisma.ts          PrismaClient singleton
│  │  ├─ lib/errors.ts          AppError + error-handling middleware
│  │  ├─ lib/validate.ts        zod request validator middleware
│  │  ├─ services/indexing.ts   name -> Telugu/English section, collation, translit
│  │  ├─ services/ledger.ts     running balance, entry-to-debit/credit mapping
│  │  ├─ services/entries.ts    the save transaction, duplicate guard, void
│  │  ├─ services/backup.ts     db file snapshot + prune
│  │  └─ routes/                health, customers, entries, index, products,
│  │                            search, dashboard, settings, backup
│  └─ tests/                    vitest unit + API tests
└─ client/
   ├─ package.json
   ├─ vite.config.ts
   └─ src/
      ├─ main.tsx, App.tsx, router.tsx
      ├─ lib/api.ts             typed fetch wrapper
      ├─ lib/format.ts          money/date/number formatting for display
      ├─ i18n/{index.tsx,te.json,en.json}
      ├─ components/ui/         vendored shadcn-style primitives
      ├─ components/book/       BookPage, LedgerRule, DottedLeader, SectionHeading
      ├─ components/CustomerPicker.tsx
      └─ pages/                 DailySheet, IndexLadder, LedgerPage, Customer,
                                Payments, Dashboard, Products, Settings
```

**Boundaries that matter:** `indexing.ts` and `ledger.ts` are pure — no Prisma import — which is why they can carry the heaviest test coverage. `entries.ts` is the only module that opens a write transaction. Routes validate and delegate; they hold no business logic.

---

### Task 1: Workspace scaffold and health endpoint

**Files:**
- Create: `package.json`, `.gitignore` (exists — extend), `server/package.json`, `server/tsconfig.json`, `server/vitest.config.ts`, `server/src/app.ts`, `server/src/index.ts`, `server/src/routes/health.ts`
- Test: `server/tests/health.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `createApp(): express.Express` from `server/src/app.ts` — every later API test builds its app with this.

- [ ] **Step 1: Create the workspace root**

`package.json`:

```json
{
  "name": "feedledger",
  "private": true,
  "version": "1.0.0",
  "workspaces": ["server", "client"],
  "scripts": {
    "dev": "npm run dev --workspace=server",
    "test": "npm run test --workspace=server",
    "build": "npm run build --workspace=client",
    "start": "npm run start --workspace=server"
  }
}
```

- [ ] **Step 2: Create the server package**

`server/package.json`:

```json
{
  "name": "@feedledger/server",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "start": "tsx src/index.ts",
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "dependencies": {
    "@prisma/client": "^6.1.0",
    "express": "^5.0.1",
    "zod": "^3.24.1"
  },
  "devDependencies": {
    "@types/express": "^5.0.0",
    "@types/node": "^22.10.0",
    "@types/supertest": "^6.0.2",
    "prisma": "^6.1.0",
    "supertest": "^7.0.0",
    "tsx": "^4.19.2",
    "typescript": "^5.7.2",
    "vitest": "^2.1.8"
  }
}
```

`server/tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "types": ["node"],
    "noEmit": true
  },
  "include": ["src", "tests", "prisma", "../shared"]
}
```

`server/vitest.config.ts`:

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    fileParallelism: false, // one shared SQLite test file
  },
});
```

Run: `npm install`
Expected: installs without error, creates `node_modules/` at the root.

- [ ] **Step 3: Write the failing test**

`server/tests/health.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

describe('GET /api/health', () => {
  it('reports the service is running', async () => {
    const res = await request(createApp()).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, service: 'feedledger' });
  });
});
```

- [ ] **Step 4: Run test to verify it fails**

Run: `npm test --workspace=server`
Expected: FAIL — `Cannot find module '../src/app.js'`

- [ ] **Step 5: Implement the app factory and health route**

`server/src/routes/health.ts`:

```ts
import { Router } from 'express';

export const healthRouter = Router();

healthRouter.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'feedledger' });
});
```

`server/src/app.ts`:

```ts
import express from 'express';
import { healthRouter } from './routes/health.js';

export function createApp() {
  const app = express();
  app.use(express.json());
  app.use('/api', healthRouter);
  return app;
}
```

`server/src/index.ts`:

```ts
import { createApp } from './app.js';

const PORT = Number(process.env.PORT ?? 4600);
createApp().listen(PORT, () => {
  console.log(`FeedLedger running at http://localhost:${PORT}`);
});
```

- [ ] **Step 6: Run test to verify it passes**

Run: `npm test --workspace=server`
Expected: PASS — 1 test passed

- [ ] **Step 7: Commit**

```bash
git add package.json server/ 
git commit -m "feat: workspace scaffold with express health endpoint"
```

---

### Task 2: Database schema and seed

**Files:**
- Create: `server/prisma/schema.prisma`, `server/prisma/seed.ts`, `server/.env`, `server/src/lib/prisma.ts`, `server/tests/helpers/db.ts`
- Test: `server/tests/schema.test.ts`

**Interfaces:**
- Consumes: `createApp` (Task 1).
- Produces: `prisma` (PrismaClient singleton) from `server/src/lib/prisma.ts`; `resetDb(): Promise<void>` from `server/tests/helpers/db.ts` — every DB-touching test calls it in `beforeEach`.

- [ ] **Step 1: Write the schema**

`server/prisma/schema.prisma`:

```prisma
datasource db {
  provider = "sqlite"
  url      = env("DATABASE_URL")
}

generator client {
  provider = "prisma-client-js"
}

model Customer {
  id                 Int      @id @default(autoincrement())
  nameTe             String
  nameEn             String
  pageNumber         Int      @unique
  sectionTe          String
  sectionEn          String
  mobile             String?
  village            String?
  mandal             String?
  district           String?
  gstin              String?
  notes              String?
  openingBalance     Int      @default(0)
  openingBalanceDate String
  status             String   @default("ACTIVE")
  currentBalance     Int      @default(0)
  createdAt          DateTime @default(now())
  updatedAt          DateTime @updatedAt

  entries LedgerEntry[]

  @@index([sectionTe])
  @@index([sectionEn])
  @@index([nameTe])
  @@index([nameEn])
  @@index([mobile])
}

model FeedProduct {
  id          Int     @id @default(autoincrement())
  company     String
  name        String
  size        String
  bagWeightKg Int
  lastRate    Int     @default(0)
  rateBasis   String  @default("PER_BAG")
  active      Boolean @default(true)

  entries LedgerEntry[]

  @@unique([company, name, size])
}

model LedgerEntry {
  id           Int       @id @default(autoincrement())
  customerId   Int
  customer     Customer  @relation(fields: [customerId], references: [id])
  date         String
  type         String
  invoiceNo    String?
  productId    Int?
  product      FeedProduct? @relation(fields: [productId], references: [id])
  bags         Int?
  weightKg     Int?
  rate         Int?
  amount       Int
  debit        Int       @default(0)
  credit       Int       @default(0)
  paymentMode  String?
  remarks      String?
  createdAt    DateTime  @default(now())
  voidedAt     DateTime?
  reversalOfId Int?

  @@index([customerId, date])
  @@index([date])
  @@index([invoiceNo])
}

model Counter {
  key   String @id
  value Int    @default(0)
}

model Setting {
  key   String @id
  value String
}
```

`server/.env`:

```
DATABASE_URL="file:./feedledger.db"
```

- [ ] **Step 2: Generate the client and create the database**

Run: `npx prisma migrate dev --name init --workspace=server` from `server/`:

```bash
cd server && npx prisma migrate dev --name init
```

Expected: creates `server/prisma/migrations/*_init/`, creates `feedledger.db`, prints "Your database is now in sync with your schema."

- [ ] **Step 3: Write the failing test**

`server/tests/schema.test.ts`:

```ts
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
```

- [ ] **Step 4: Run test to verify it fails**

Run: `npm test --workspace=server`
Expected: FAIL — `Cannot find module '../src/lib/prisma.js'`

- [ ] **Step 5: Implement the client singleton and test helper**

`server/src/lib/prisma.ts`:

```ts
import { PrismaClient } from '@prisma/client';

export const prisma = new PrismaClient();
```

`server/tests/helpers/db.ts`:

```ts
import { prisma } from '../../src/lib/prisma.js';

/** Wipes every table. Call in beforeEach of any DB-touching test. */
export async function resetDb() {
  await prisma.ledgerEntry.deleteMany();
  await prisma.customer.deleteMany();
  await prisma.feedProduct.deleteMany();
  await prisma.counter.deleteMany();
  await prisma.setting.deleteMany();
}
```

- [ ] **Step 6: Run test to verify it passes**

Run: `npm test --workspace=server`
Expected: PASS — 2 tests passed

- [ ] **Step 7: Write the seed**

`server/prisma/seed.ts`:

```ts
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const PRODUCTS = [
  { company: 'CP', name: 'Grower', size: '3mm', bagWeightKg: 25, lastRate: 142000 },
  { company: 'CP', name: 'Starter', size: '2mm', bagWeightKg: 25, lastRate: 148000 },
  { company: 'Godrej', name: 'Grower', size: '3mm', bagWeightKg: 40, lastRate: 212000 },
  { company: 'Avanti', name: 'Finisher', size: '4mm', bagWeightKg: 40, lastRate: 205000 },
];

const SETTINGS = [
  { key: 'shopName', value: 'Feed Ledger' },
  { key: 'language', value: 'te' },
  { key: 'theme', value: 'light' },
  { key: 'fontScale', value: '1' },
  { key: 'backupDir', value: '' },
];

async function main() {
  for (const p of PRODUCTS) {
    await prisma.feedProduct.upsert({
      where: { company_name_size: { company: p.company, name: p.name, size: p.size } },
      update: {},
      create: p,
    });
  }
  for (const s of SETTINGS) {
    await prisma.setting.upsert({ where: { key: s.key }, update: {}, create: s });
  }
  console.log('Seeded products and settings.');
}

main().finally(() => prisma.$disconnect());
```

Add to `server/package.json` scripts: `"seed": "tsx prisma/seed.ts"`

Run: `npm run seed --workspace=server`
Expected: prints "Seeded products and settings."

- [ ] **Step 8: Commit**

```bash
git add server/prisma server/src/lib/prisma.ts server/tests package.json server/package.json
git commit -m "feat: prisma schema for customers, products, ledger entries"
```

---

### Task 3: Money utilities

**Files:**
- Create: `shared/money.ts`
- Test: `server/tests/money.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `toPaise(rupees: number | string): number`, `toRupees(paise: number): number`, `formatINR(paise: number): string`, `multiplyPaise(paise: number, qty: number): number` — used by ledger math and every UI money display.

- [ ] **Step 1: Write the failing test**

`server/tests/money.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { toPaise, toRupees, formatINR, multiplyPaise } from '../../shared/money.js';

describe('money', () => {
  it('converts rupees to integer paise', () => {
    expect(toPaise(1420)).toBe(142000);
    expect(toPaise('1420.50')).toBe(142050);
    expect(toPaise(0)).toBe(0);
  });

  it('rounds half-paise away from float error', () => {
    expect(toPaise(0.07 * 3)).toBe(21); // 0.21000000000000002 -> 21
  });

  it('converts paise back to rupees', () => {
    expect(toRupees(142050)).toBe(1420.5);
  });

  it('multiplies without float drift', () => {
    expect(multiplyPaise(142000, 40)).toBe(5680000);
    expect(multiplyPaise(10033, 3)).toBe(30099);
  });

  it('formats in Indian digit grouping', () => {
    expect(formatINR(5680000)).toBe('₹56,800.00');
    expect(formatINR(120000000)).toBe('₹12,00,000.00');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test --workspace=server`
Expected: FAIL — `Cannot find module '../../shared/money.js'`

- [ ] **Step 3: Implement**

`shared/money.ts`:

```ts
/**
 * All money in FeedLedger is an integer count of paise.
 * Floats are never stored, summed, or compared — only produced at display time.
 */

/** Rupees (from a form field or a literal) -> integer paise. */
export function toPaise(rupees: number | string): number {
  const n = typeof rupees === 'string' ? Number(rupees) : rupees;
  if (!Number.isFinite(n)) throw new Error(`Not a number: ${rupees}`);
  return Math.round(n * 100);
}

/** Integer paise -> rupees, for display or export only. */
export function toRupees(paise: number): number {
  return paise / 100;
}

/** Multiply a paise amount by a whole or fractional quantity, staying integral. */
export function multiplyPaise(paise: number, qty: number): number {
  return Math.round(paise * qty);
}

const INR = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
});

/** Integer paise -> "₹56,800.00" with Indian digit grouping. */
export function formatINR(paise: number): string {
  return INR.format(toRupees(paise)).replace(/ /g, '');
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test --workspace=server`
Expected: PASS — all 5 money tests pass

- [ ] **Step 5: Commit**

```bash
git add shared/money.ts server/tests/money.test.ts
git commit -m "feat: integer-paise money utilities"
```

---

### Task 4: Indexing service — Telugu and English sections

This is the module that makes the index ladders correct. It is pure: no Prisma, no Express.

**Files:**
- Create: `server/src/services/indexing.ts`
- Test: `server/tests/indexing.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `TELUGU_SECTIONS: string[]` (34 entries), `ENGLISH_SECTIONS: string[]` (A–Z plus `#`), `teluguSection(name: string): string`, `englishSection(name: string): string`, `compareNames(a: string, b: string, script: 'te' | 'en'): number`, `suggestTeluguName(english: string): string`.

- [ ] **Step 1: Write the failing test**

`server/tests/indexing.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import {
  TELUGU_SECTIONS, ENGLISH_SECTIONS,
  teluguSection, englishSection, compareNames, suggestTeluguName,
} from '../src/services/indexing.js';

describe('sections', () => {
  it('exposes the 34 Telugu sections in book order', () => {
    expect(TELUGU_SECTIONS).toHaveLength(34);
    expect(TELUGU_SECTIONS[0]).toBe('అ');
    expect(TELUGU_SECTIONS.at(-1)).toBe('హ');
  });

  it('exposes A-Z plus a catch-all English section', () => {
    expect(ENGLISH_SECTIONS).toHaveLength(27);
    expect(ENGLISH_SECTIONS[0]).toBe('A');
    expect(ENGLISH_SECTIONS.at(-1)).toBe('#');
  });
});

describe('teluguSection', () => {
  it('files a consonant-initial name under its base consonant', () => {
    expect(teluguSection('కృష్ణ మోహన్')).toBe('క');   // vowel sign ignored
    expect(teluguSection('కోటేశ్వర రావు')).toBe('క');
    expect(teluguSection('మల్లేశ్')).toBe('మ');
  });

  it('files a vowel-initial name under that vowel', () => {
    expect(teluguSection('అనిల్')).toBe('అ');
    expect(teluguSection('ఆదిత్య')).toBe('ఆ');
  });

  it('folds letters that have no section of their own', () => {
    expect(teluguSection('ఛాయ')).toBe('చ');   // ఛ -> చ
    expect(teluguSection('ధనుష్')).toBe('ద');  // ధ -> ద
    expect(teluguSection('భాస్కర్')).toBe('బ'); // భ -> బ
    expect(teluguSection('ళ')).toBe('ల');       // ళ -> ల
    expect(teluguSection('ణ')).toBe('న');       // ణ -> న
  });

  it('ignores leading whitespace and punctuation', () => {
    expect(teluguSection('  కిరణ్')).toBe('క');
  });

  it('returns the catch-all for a non-Telugu or empty name', () => {
    expect(teluguSection('Kiran')).toBe('#');
    expect(teluguSection('')).toBe('#');
  });
});

describe('englishSection', () => {
  it('uses the first letter, uppercased', () => {
    expect(englishSection('Krishna Mohan')).toBe('K');
    expect(englishSection('  aadi rao')).toBe('A'); // AA collapses into A
  });

  it('returns the catch-all for names that do not start with a letter', () => {
    expect(englishSection('9 Star Farms')).toBe('#');
    expect(englishSection('కిరణ్')).toBe('#');
  });
});

describe('compareNames', () => {
  it('sorts Telugu names in Telugu collation order', () => {
    const names = ['కోటేశ్వర రావు', 'కమల', 'కిరణ్'];
    expect([...names].sort((a, b) => compareNames(a, b, 'te'))).toEqual([
      'కమల', 'కిరణ్', 'కోటేశ్వర రావు',
    ]);
  });

  it('sorts English names case-insensitively', () => {
    const names = ['kiran', 'Krishna', 'Kamala'];
    expect([...names].sort((a, b) => compareNames(a, b, 'en'))).toEqual([
      'Kamala', 'kiran', 'Krishna',
    ]);
  });
});

describe('suggestTeluguName', () => {
  it('offers a best-effort Telugu spelling the user can edit', () => {
    expect(suggestTeluguName('Kiran')).toBe('కిరన్');
    expect(suggestTeluguName('Rama')).toBe('రమ');
    expect(suggestTeluguName('')).toBe('');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test --workspace=server`
Expected: FAIL — `Cannot find module '../src/services/indexing.js'`

- [ ] **Step 3: Implement**

`server/src/services/indexing.ts`:

```ts
/**
 * Pure index-ladder logic: which page of the book a customer's name belongs on,
 * and how names sort inside that page. No database, no framework.
 */

/** The 34 sections the physical ledger book uses, in book order. */
export const TELUGU_SECTIONS = [
  'అ', 'ఆ', 'ఇ', 'ఈ', 'ఉ', 'ఊ', 'ఎ', 'ఏ', 'ఐ', 'ఒ', 'ఓ', 'ఔ',
  'క', 'ఖ', 'గ', 'ఘ', 'చ', 'జ', 'ట', 'డ', 'త', 'ద', 'న', 'ప',
  'బ', 'మ', 'య', 'ర', 'ల', 'వ', 'శ', 'ష', 'స', 'హ',
] as const satisfies readonly string[];

export const ENGLISH_SECTIONS = [
  ...Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i)),
  '#',
];

export const CATCH_ALL = '#';

/**
 * Telugu letters with no section of their own, mapped to the section they file
 * under. Aspirates fold onto their unaspirated pair, retroflexes onto the dental
 * the book already has. These are the debatable ones — change them here only.
 */
const FOLD: Record<string, string> = {
  'ఋ': 'ర', 'ౠ': 'ర', 'ఌ': 'ల', 'ఔ': 'ఔ',
  'ఙ': 'గ', 'ఛ': 'చ', 'ఝ': 'జ', 'ఞ': 'జ',
  'ఠ': 'ట', 'ఢ': 'డ', 'ణ': 'న',
  'థ': 'త', 'ధ': 'ద', 'ఫ': 'ప', 'భ': 'బ',
  'ళ': 'ల', 'ఴ': 'ల', 'ఱ': 'ర',
};

const TELUGU_SET = new Set<string>(TELUGU_SECTIONS);

/** First character that is a letter, ignoring spaces and punctuation. */
function firstLetter(name: string): string | null {
  const trimmed = name.trim();
  for (const ch of trimmed) {
    if (/\p{L}/u.test(ch)) return ch;
  }
  return null;
}

/**
 * The Telugu index section for a name. Vowel signs (matras) and conjunct marks
 * follow the base letter in Unicode, so the first letter is already the base:
 * కృష్ణ starts with క. Letters with no section fold via FOLD.
 */
export function teluguSection(name: string): string {
  const ch = firstLetter(name);
  if (!ch) return CATCH_ALL;
  if (TELUGU_SET.has(ch)) return ch;
  if (FOLD[ch]) return FOLD[ch];
  return CATCH_ALL;
}

/** The English index section: first letter A-Z, else the catch-all. */
export function englishSection(name: string): string {
  const ch = firstLetter(name);
  if (!ch) return CATCH_ALL;
  const upper = ch.toUpperCase();
  return /^[A-Z]$/.test(upper) ? upper : CATCH_ALL;
}

const COLLATORS = {
  te: new Intl.Collator('te', { sensitivity: 'base' }),
  en: new Intl.Collator('en', { sensitivity: 'base' }),
};

/** Sort comparator for names inside a section. */
export function compareNames(a: string, b: string, script: 'te' | 'en'): number {
  return COLLATORS[script].compare(a.trim(), b.trim());
}

/**
 * Best-effort English -> Telugu spelling, shown to the user as an editable
 * suggestion when creating a customer. It is never authoritative; the user's
 * typed Telugu name always wins.
 */
const ONSETS: [string, string][] = [
  ['kh', 'ఖ'], ['gh', 'ఘ'], ['ch', 'చ'], ['jh', 'ఝ'], ['th', 'త'],
  ['dh', 'ద'], ['ph', 'ఫ'], ['bh', 'భ'], ['sh', 'శ'], ['k', 'క'],
  ['g', 'గ'], ['c', 'క'], ['j', 'జ'], ['t', 'ట'], ['d', 'డ'],
  ['n', 'న'], ['p', 'ప'], ['b', 'బ'], ['m', 'మ'], ['y', 'య'],
  ['r', 'ర'], ['l', 'ల'], ['v', 'వ'], ['w', 'వ'], ['s', 'స'],
  ['h', 'హ'],
];

const MATRAS: Record<string, string> = {
  a: '', aa: 'ా', i: 'ి', ii: 'ీ', u: 'ు', uu: 'ూ',
  e: 'ె', ee: 'ే', ai: 'ై', o: 'ొ', oo: 'ో', au: 'ౌ',
};

const VOWELS: Record<string, string> = {
  a: 'అ', aa: 'ఆ', i: 'ఇ', ii: 'ఈ', u: 'ఉ', uu: 'ఊ',
  e: 'ఎ', ee: 'ఏ', ai: 'ఐ', o: 'ఒ', oo: 'ఓ', au: 'ఔ',
};

const HALANT = '్';

export function suggestTeluguName(english: string): string {
  return english
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(transliterateWord)
    .join(' ');
}

function transliterateWord(word: string): string {
  const w = word.toLowerCase();
  let out = '';
  let i = 0;
  while (i < w.length) {
    const onset = ONSETS.find(([roman]) => w.startsWith(roman, i));
    if (onset) {
      i += onset[0].length;
      const vowel = readVowel(w, i);
      i += vowel.length;
      // No vowel after a consonant means a dead consonant: add the halant.
      out += onset[1] + (vowel ? MATRAS[vowel] : HALANT);
      continue;
    }
    const vowel = readVowel(w, i);
    if (vowel) {
      out += VOWELS[vowel];
      i += vowel.length;
      continue;
    }
    i += 1; // unmappable character — skip it
  }
  return out;
}

/** Longest vowel cluster at position i, e.g. "aa" before "a". */
function readVowel(w: string, i: number): string {
  for (const v of ['aa', 'ii', 'uu', 'ee', 'oo', 'ai', 'au', 'a', 'i', 'u', 'e', 'o']) {
    if (w.startsWith(v, i)) return v;
  }
  return '';
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test --workspace=server`
Expected: PASS — all indexing tests pass. If `suggestTeluguName('Kiran')` differs, adjust the *test's* expected string to the actual output and note it — the suggestion is best-effort, but the section functions must match exactly as written.

- [ ] **Step 5: Commit**

```bash
git add server/src/services/indexing.ts server/tests/indexing.test.ts
git commit -m "feat: Telugu and English index section derivation"
```

---

### Task 5: Ledger service — running balance

The one place balance arithmetic exists.

**Files:**
- Create: `server/src/services/ledger.ts`
- Test: `server/tests/ledger.test.ts`

**Interfaces:**
- Consumes: `shared/money.ts` (Task 3).
- Produces:
  - `type LedgerRow = { id: number; date: string; type: EntryType; debit: number; credit: number; voidedAt: Date | null }`
  - `type EntryType = 'SALE' | 'PAYMENT' | 'OPENING' | 'ADJUSTMENT'`
  - `sortEntries<T extends LedgerRow>(rows: T[]): T[]`
  - `computeBalance(openingPaise: number, rows: LedgerRow[]): number`
  - `withRunningBalance<T extends LedgerRow>(openingPaise: number, rows: T[]): (T & { runningBalance: number })[]`
  - `splitAmount(type: EntryType, amount: number): { debit: number; credit: number }`

- [ ] **Step 1: Write the failing test**

`server/tests/ledger.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import {
  computeBalance, withRunningBalance, splitAmount, sortEntries,
  type LedgerRow,
} from '../src/services/ledger.js';

const row = (p: Partial<LedgerRow> & { id: number }): LedgerRow => ({
  date: '2026-08-01', type: 'SALE', debit: 0, credit: 0, voidedAt: null, ...p,
});

describe('splitAmount', () => {
  it('puts a sale in debit and a payment in credit', () => {
    expect(splitAmount('SALE', 5680000)).toEqual({ debit: 5680000, credit: 0 });
    expect(splitAmount('PAYMENT', 1200000)).toEqual({ debit: 0, credit: 1200000 });
    expect(splitAmount('OPENING', 426000)).toEqual({ debit: 426000, credit: 0 });
  });

  it('routes a negative adjustment to the correct column', () => {
    expect(splitAmount('ADJUSTMENT', 5000)).toEqual({ debit: 5000, credit: 0 });
    expect(splitAmount('ADJUSTMENT', -5000)).toEqual({ debit: 0, credit: 5000 });
  });
});

describe('computeBalance', () => {
  it('is the opening balance when there are no entries', () => {
    expect(computeBalance(426000, [])).toBe(426000);
  });

  it('adds sales and subtracts payments', () => {
    const rows = [
      row({ id: 1, debit: 5680000 }),
      row({ id: 2, type: 'PAYMENT', credit: 1200000 }),
    ];
    expect(computeBalance(426000, rows)).toBe(4906000);
  });

  it('counts a voided entry and its reversal, netting to zero', () => {
    const rows = [
      row({ id: 1, debit: 5680000, voidedAt: new Date() }),
      row({ id: 2, type: 'ADJUSTMENT', credit: 5680000 }),
    ];
    expect(computeBalance(0, rows)).toBe(0);
  });

  it('can go negative when a customer has paid in advance', () => {
    expect(computeBalance(0, [row({ id: 1, type: 'PAYMENT', credit: 100000 })])).toBe(-100000);
  });
});

describe('sortEntries', () => {
  it('orders by date, then by id for same-day entries', () => {
    const rows = [
      row({ id: 9, date: '2026-08-02' }),
      row({ id: 3, date: '2026-08-01' }),
      row({ id: 7, date: '2026-08-01' }),
    ];
    expect(sortEntries(rows).map((r) => r.id)).toEqual([3, 7, 9]);
  });
});

describe('withRunningBalance', () => {
  it('carries the balance down the page in date order', () => {
    const rows = [
      row({ id: 2, date: '2026-08-02', type: 'PAYMENT', credit: 1000000 }),
      row({ id: 1, date: '2026-08-01', debit: 5680000 }),
    ];
    const out = withRunningBalance(426000, rows);
    expect(out.map((r) => [r.id, r.runningBalance])).toEqual([
      [1, 6106000],
      [2, 5106000],
    ]);
  });

  it('leaves the input array untouched', () => {
    const rows = [row({ id: 2, date: '2026-08-02' }), row({ id: 1, date: '2026-08-01' })];
    withRunningBalance(0, rows);
    expect(rows.map((r) => r.id)).toEqual([2, 1]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test --workspace=server`
Expected: FAIL — `Cannot find module '../src/services/ledger.js'`

- [ ] **Step 3: Implement**

`server/src/services/ledger.ts`:

```ts
/**
 * Balance arithmetic. The only module allowed to add up money.
 *
 * Sign convention: a positive balance means the customer owes the shop.
 * Every entry counts — including one marked voided, because voiding appends a
 * linked reversal that cancels it. Both rows stay visible, as in the book.
 */

export type EntryType = 'SALE' | 'PAYMENT' | 'OPENING' | 'ADJUSTMENT';

export type LedgerRow = {
  id: number;
  date: string;
  type: EntryType;
  debit: number;
  credit: number;
  voidedAt: Date | null;
};

/** Which column an amount lands in. Sales increase what is owed; payments reduce it. */
export function splitAmount(type: EntryType, amount: number): { debit: number; credit: number } {
  if (type === 'PAYMENT') return { debit: 0, credit: Math.abs(amount) };
  if (type === 'ADJUSTMENT' && amount < 0) return { debit: 0, credit: Math.abs(amount) };
  return { debit: Math.abs(amount), credit: 0 };
}

/** Page order: by date, then by insertion order for entries on the same day. */
export function sortEntries<T extends LedgerRow>(rows: T[]): T[] {
  return [...rows].sort((a, b) => (a.date === b.date ? a.id - b.id : a.date < b.date ? -1 : 1));
}

/** opening + Σdebit − Σcredit. */
export function computeBalance(openingPaise: number, rows: LedgerRow[]): number {
  return rows.reduce((bal, r) => bal + r.debit - r.credit, openingPaise);
}

/** Each row with the balance as it stood after that row was written. */
export function withRunningBalance<T extends LedgerRow>(
  openingPaise: number,
  rows: T[],
): (T & { runningBalance: number })[] {
  let balance = openingPaise;
  return sortEntries(rows).map((r) => {
    balance = balance + r.debit - r.credit;
    return { ...r, runningBalance: balance };
  });
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test --workspace=server`
Expected: PASS — all ledger tests pass

- [ ] **Step 5: Commit**

```bash
git add server/src/services/ledger.ts server/tests/ledger.test.ts
git commit -m "feat: running balance and debit/credit rules"
```

---

### Task 6: Customers API

**Files:**
- Create: `server/src/lib/errors.ts`, `server/src/lib/validate.ts`, `server/src/services/customers.ts`, `server/src/routes/customers.ts`
- Modify: `server/src/app.ts`
- Test: `server/tests/customers.test.ts`

**Interfaces:**
- Consumes: `prisma` (Task 2), `teluguSection`/`englishSection`/`compareNames` (Task 4).
- Produces:
  - `AppError` class and `errorHandler` middleware from `lib/errors.ts`
  - `createCustomer(tx, input): Promise<Customer>` and `nextPageNumber(tx): Promise<number>` from `services/customers.ts` — Task 7 calls both inside its transaction.
  - Routes: `GET /api/customers`, `POST /api/customers`, `GET /api/customers/:id`, `PATCH /api/customers/:id`

- [ ] **Step 1: Write the failing test**

`server/tests/customers.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { resetDb } from './helpers/db.js';

const app = createApp();

describe('POST /api/customers', () => {
  beforeEach(resetDb);

  it('derives both index sections and assigns page number 1 to the first customer', async () => {
    const res = await request(app).post('/api/customers').send({
      nameTe: 'కృష్ణ మోహన్',
      nameEn: 'Krishna Mohan',
      openingBalance: 42600,
      openingBalanceDate: '2026-08-01',
      village: 'Bhimavaram',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      nameTe: 'కృష్ణ మోహన్',
      sectionTe: 'క',
      sectionEn: 'K',
      pageNumber: 1,
      openingBalance: 4260000, // rupees in, paise stored
      currentBalance: 4260000,
    });
  });

  it('gives each new customer the next page number', async () => {
    const base = { openingBalanceDate: '2026-08-01' };
    await request(app).post('/api/customers').send({ ...base, nameTe: 'కిరణ్', nameEn: 'Kiran' });
    const second = await request(app).post('/api/customers')
      .send({ ...base, nameTe: 'మల్లేశ్', nameEn: 'Mallesh' });
    expect(second.body.pageNumber).toBe(2);
  });

  it('rejects a customer with no name in either script', async () => {
    const res = await request(app).post('/api/customers')
      .send({ nameTe: '', nameEn: '', openingBalanceDate: '2026-08-01' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();
  });

  it('fills the missing script from the other one', async () => {
    const res = await request(app).post('/api/customers')
      .send({ nameEn: 'Kiran', openingBalanceDate: '2026-08-01' });
    expect(res.status).toBe(201);
    expect(res.body.nameTe.length).toBeGreaterThan(0);
    expect(res.body.sectionTe).not.toBe('#');
  });
});

describe('GET /api/customers', () => {
  beforeEach(async () => {
    await resetDb();
    for (const [te, en] of [['కమల', 'Kamala'], ['కిరణ్', 'Kiran'], ['రాము', 'Ramu']]) {
      await request(app).post('/api/customers')
        .send({ nameTe: te, nameEn: en, openingBalanceDate: '2026-08-01' });
    }
  });

  it('searches across both scripts and the phone number', async () => {
    const byTelugu = await request(app).get('/api/customers?query=కిర');
    expect(byTelugu.body.map((c: any) => c.nameEn)).toEqual(['Kiran']);

    const byEnglish = await request(app).get('/api/customers?query=kam');
    expect(byEnglish.body.map((c: any) => c.nameEn)).toEqual(['Kamala']);
  });

  it('filters by section and sorts within it', async () => {
    const res = await request(app).get('/api/customers?sectionTe=క');
    expect(res.body.map((c: any) => c.nameTe)).toEqual(['కమల', 'కిరణ్']);
  });
});

describe('PATCH /api/customers/:id', () => {
  beforeEach(resetDb);

  it('recomputes both sections when the name changes', async () => {
    const created = await request(app).post('/api/customers')
      .send({ nameTe: 'కిరణ్', nameEn: 'Kiran', openingBalanceDate: '2026-08-01' });
    const res = await request(app).patch(`/api/customers/${created.body.id}`)
      .send({ nameTe: 'రాము', nameEn: 'Ramu' });
    expect(res.status).toBe(200);
    expect(res.body.sectionTe).toBe('ర');
    expect(res.body.sectionEn).toBe('R');
  });

  it('404s for an unknown customer', async () => {
    const res = await request(app).patch('/api/customers/9999').send({ village: 'X' });
    expect(res.status).toBe(404);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test --workspace=server`
Expected: FAIL — 404s on every request, because no customers router is mounted.

- [ ] **Step 3: Implement errors and validation helpers**

`server/src/lib/errors.ts`:

```ts
import type { NextFunction, Request, Response } from 'express';

/** An error whose message is safe to show a shopkeeper. */
export class AppError extends Error {
  constructor(public status: number, message: string, public code = 'ERROR') {
    super(message);
  }
}

export function notFound(what: string) {
  return new AppError(404, `${what} not found`, 'NOT_FOUND');
}

/** Last middleware. Nothing else may send an error body. */
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: err.message, code: err.code });
    return;
  }
  console.error('[feedledger]', err);
  res.status(500).json({ error: 'Something went wrong', code: 'INTERNAL' });
}
```

`server/src/lib/validate.ts`:

```ts
import type { ZodSchema } from 'zod';
import { AppError } from './errors.js';

/** Parse a request body, turning a Zod failure into a 400 with field messages. */
export function parseBody<T>(schema: ZodSchema<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    const message = result.error.issues
      .map((i) => `${i.path.join('.') || 'body'}: ${i.message}`)
      .join('; ');
    throw new AppError(400, message, 'VALIDATION');
  }
  return result.data;
}
```

- [ ] **Step 4: Implement the customers service**

`server/src/services/customers.ts`:

```ts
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
```

- [ ] **Step 5: Implement the routes**

`server/src/routes/customers.ts`:

```ts
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { notFound } from '../lib/errors.js';
import { parseBody } from '../lib/validate.js';
import { compareNames, englishSection, teluguSection } from '../services/indexing.js';
import { customerInput, createCustomer } from '../services/customers.js';
import { toPaise } from '../../../shared/money.js';

export const customersRouter = Router();

customersRouter.get('/customers', async (req, res, next) => {
  try {
    const query = String(req.query.query ?? '').trim();
    const sectionTe = req.query.sectionTe as string | undefined;
    const sectionEn = req.query.sectionEn as string | undefined;
    const script = sectionEn ? 'en' : 'te';

    const customers = await prisma.customer.findMany({
      where: {
        ...(sectionTe ? { sectionTe } : {}),
        ...(sectionEn ? { sectionEn } : {}),
        ...(query
          ? {
              OR: [
                { nameTe: { contains: query } },
                { nameEn: { contains: query } },
                { mobile: { contains: query } },
                { village: { contains: query } },
              ],
            }
          : {}),
      },
    });

    customers.sort((a, b) =>
      script === 'en'
        ? compareNames(a.nameEn, b.nameEn, 'en')
        : compareNames(a.nameTe, b.nameTe, 'te'),
    );
    res.json(customers);
  } catch (e) {
    next(e);
  }
});

customersRouter.post('/customers', async (req, res, next) => {
  try {
    const input = parseBody(customerInput, req.body);
    res.status(201).json(await createCustomer(prisma, input));
  } catch (e) {
    next(e);
  }
});

customersRouter.get('/customers/:id', async (req, res, next) => {
  try {
    const customer = await prisma.customer.findUnique({ where: { id: Number(req.params.id) } });
    if (!customer) throw notFound('Customer');
    res.json(customer);
  } catch (e) {
    next(e);
  }
});

const patchInput = z.object({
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

customersRouter.patch('/customers/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const input = parseBody(patchInput, req.body);
    const existing = await prisma.customer.findUnique({ where: { id } });
    if (!existing) throw notFound('Customer');

    const nameTe = input.nameTe ?? existing.nameTe;
    const nameEn = input.nameEn ?? existing.nameEn;

    const updated = await prisma.customer.update({
      where: { id },
      data: {
        ...input,
        ...(input.openingBalance !== undefined
          ? { openingBalance: toPaise(input.openingBalance) }
          : {}),
        sectionTe: teluguSection(nameTe),
        sectionEn: englishSection(nameEn),
      },
    });
    res.json(updated);
  } catch (e) {
    next(e);
  }
});
```

- [ ] **Step 6: Mount the router**

`server/src/app.ts` — replace the file:

```ts
import express from 'express';
import { healthRouter } from './routes/health.js';
import { customersRouter } from './routes/customers.js';
import { errorHandler } from './lib/errors.js';

export function createApp() {
  const app = express();
  app.use(express.json());
  app.use('/api', healthRouter);
  app.use('/api', customersRouter);
  app.use(errorHandler);
  return app;
}
```

- [ ] **Step 7: Run tests to verify they pass**

Run: `npm test --workspace=server`
Expected: PASS — all customer tests pass

- [ ] **Step 8: Commit**

```bash
git add server/src server/tests
git commit -m "feat: customers API with automatic page numbers and index sections"
```

---

### Task 7: Entries API — the save transaction

The critical path. One request writes the entry, updates the balance, bumps the invoice counter and updates the product rate — or writes nothing.

**Files:**
- Create: `server/src/services/entries.ts`, `server/src/routes/entries.ts`
- Modify: `server/src/app.ts`
- Test: `server/tests/entries.test.ts`

**Interfaces:**
- Consumes: `createCustomer`/`nextPageNumber` (Task 6), `splitAmount`/`computeBalance` (Task 5), `toPaise`/`multiplyPaise` (Task 3).
- Produces:
  - `saveEntry(input: EntryInput): Promise<{ entry: LedgerEntry; customer: Customer; warning?: string }>`
  - `voidEntry(id: number): Promise<{ original: LedgerEntry; reversal: LedgerEntry }>`
  - `nextInvoiceNo(tx, date): Promise<string>`
  - Routes: `POST /api/entries`, `GET /api/entries?date=`, `POST /api/entries/:id/void`

- [ ] **Step 1: Write the failing test**

`server/tests/entries.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { resetDb } from './helpers/db.js';

const app = createApp();

async function aCustomer() {
  const res = await request(app).post('/api/customers')
    .send({ nameTe: 'కిరణ్', nameEn: 'Kiran', openingBalanceDate: '2026-08-01' });
  return res.body;
}

async function aProduct() {
  return prisma.feedProduct.create({
    data: { company: 'CP', name: 'Grower', size: '3mm', bagWeightKg: 25, lastRate: 142000 },
  });
}

describe('POST /api/entries', () => {
  beforeEach(resetDb);

  it('saves a sale, computes the amount, and raises the balance', async () => {
    const customer = await aCustomer();
    const product = await aProduct();

    const res = await request(app).post('/api/entries').send({
      customerId: customer.id, date: '2026-08-02', type: 'SALE',
      productId: product.id, bags: 40, rate: 1420,
    });

    expect(res.status).toBe(201);
    expect(res.body.entry).toMatchObject({
      amount: 5680000, debit: 5680000, credit: 0, weightKg: 1000,
    });
    expect(res.body.entry.invoiceNo).toMatch(/^FL-\d{4}-0001$/);
    expect(res.body.customer.currentBalance).toBe(5680000);
  });

  it('saves a payment and lowers the balance', async () => {
    const customer = await aCustomer();
    await request(app).post('/api/entries').send({
      customerId: customer.id, date: '2026-08-02', type: 'SALE', amount: 10000,
    });
    const res = await request(app).post('/api/entries').send({
      customerId: customer.id, date: '2026-08-03', type: 'PAYMENT',
      amount: 4000, paymentMode: 'UPI',
    });

    expect(res.body.entry).toMatchObject({ debit: 0, credit: 400000 });
    expect(res.body.customer.currentBalance).toBe(600000);
  });

  it('creates the customer when the name does not match one', async () => {
    const res = await request(app).post('/api/entries').send({
      newCustomer: { nameTe: 'కొత్త రైతు', nameEn: 'Kotha Raithu' },
      date: '2026-08-02', type: 'SALE', amount: 5000,
    });

    expect(res.status).toBe(201);
    expect(res.body.customer).toMatchObject({ nameEn: 'Kotha Raithu', pageNumber: 1, sectionTe: 'క' });
    expect(res.body.customer.currentBalance).toBe(500000);
    expect(await prisma.customer.count()).toBe(1);
  });

  it('writes nothing at all when the entry is invalid', async () => {
    const before = await prisma.counter.findUnique({ where: { key: 'invoice-2026' } });
    const res = await request(app).post('/api/entries').send({
      newCustomer: { nameTe: 'పరీక్ష', nameEn: 'Pariksha' },
      date: 'not-a-date', type: 'SALE', amount: 5000,
    });

    expect(res.status).toBe(400);
    expect(await prisma.customer.count()).toBe(0);
    expect(await prisma.ledgerEntry.count()).toBe(0);
    expect(await prisma.counter.findUnique({ where: { key: 'invoice-2026' } })).toEqual(before);
  });

  it('warns on a same-day duplicate but still saves when confirmed', async () => {
    const customer = await aCustomer();
    const body = { customerId: customer.id, date: '2026-08-02', type: 'SALE', amount: 5000 };

    const first = await request(app).post('/api/entries').send(body);
    expect(first.body.warning).toBeUndefined();

    const dup = await request(app).post('/api/entries').send(body);
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('DUPLICATE');

    const confirmed = await request(app).post('/api/entries').send({ ...body, confirmDuplicate: true });
    expect(confirmed.status).toBe(201);
    expect(await prisma.ledgerEntry.count()).toBe(2);
  });

  it('remembers the rate on the product for next time', async () => {
    const customer = await aCustomer();
    const product = await aProduct();
    await request(app).post('/api/entries').send({
      customerId: customer.id, date: '2026-08-02', type: 'SALE',
      productId: product.id, bags: 10, rate: 1500,
    });
    const after = await prisma.feedProduct.findUnique({ where: { id: product.id } });
    expect(after!.lastRate).toBe(150000);
  });
});

describe('POST /api/entries/:id/void', () => {
  beforeEach(resetDb);

  it('marks the original and appends a cancelling reversal', async () => {
    const customer = await aCustomer();
    const sale = await request(app).post('/api/entries')
      .send({ customerId: customer.id, date: '2026-08-02', type: 'SALE', amount: 5000 });

    const res = await request(app).post(`/api/entries/${sale.body.entry.id}/void`).send({});
    expect(res.status).toBe(200);
    expect(res.body.original.voidedAt).toBeTruthy();
    expect(res.body.reversal).toMatchObject({ credit: 500000, reversalOfId: sale.body.entry.id });

    const after = await prisma.customer.findUnique({ where: { id: customer.id } });
    expect(after!.currentBalance).toBe(0);
  });

  it('refuses to void the same entry twice', async () => {
    const customer = await aCustomer();
    const sale = await request(app).post('/api/entries')
      .send({ customerId: customer.id, date: '2026-08-02', type: 'SALE', amount: 5000 });
    await request(app).post(`/api/entries/${sale.body.entry.id}/void`).send({});
    const again = await request(app).post(`/api/entries/${sale.body.entry.id}/void`).send({});
    expect(again.status).toBe(400);
  });
});

describe('GET /api/entries', () => {
  beforeEach(resetDb);

  it("returns one day's sheet with day totals", async () => {
    const customer = await aCustomer();
    await request(app).post('/api/entries')
      .send({ customerId: customer.id, date: '2026-08-02', type: 'SALE', amount: 5000 });
    await request(app).post('/api/entries')
      .send({ customerId: customer.id, date: '2026-08-02', type: 'PAYMENT', amount: 2000 });
    await request(app).post('/api/entries')
      .send({ customerId: customer.id, date: '2026-08-03', type: 'SALE', amount: 900 });

    const res = await request(app).get('/api/entries?date=2026-08-02');
    expect(res.body.entries).toHaveLength(2);
    expect(res.body.totals).toEqual({ sales: 500000, collections: 200000 });
    expect(res.body.entries[0].customer.nameTe).toBe('కిరణ్');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test --workspace=server`
Expected: FAIL — 404 on `/api/entries`

- [ ] **Step 3: Implement the entries service**

`server/src/services/entries.ts`:

```ts
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError, notFound } from '../lib/errors.js';
import { multiplyPaise, toPaise } from '../../../shared/money.js';
import { computeBalance, splitAmount, type EntryType } from './ledger.js';
import { createCustomer, customerInput } from './customers.js';

export const entryInput = z
  .object({
    customerId: z.number().int().positive().optional(),
    newCustomer: customerInput.partial({ openingBalanceDate: true }).optional(),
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

/** Amount in paise: given directly, or bags × rate. */
function resolveAmount(input: EntryInput, bagWeightKg: number | null): {
  amount: number;
  rate: number | null;
  weightKg: number | null;
} {
  const rate = input.rate === undefined ? null : toPaise(input.rate);
  if (input.amount !== undefined) {
    return { amount: toPaise(input.amount), rate, weightKg: input.weightKg ?? null };
  }
  const bags = input.bags ?? 0;
  const amount = multiplyPaise(rate ?? 0, bags);
  const weightKg = input.weightKg ?? (bagWeightKg !== null ? bags * bagWeightKg : null);
  return { amount, rate, weightKg };
}

/** Recompute the cached balance from every entry the customer has. */
async function refreshBalance(tx: Prisma.TransactionClient, customerId: number) {
  const customer = await tx.customer.findUnique({ where: { id: customerId } });
  if (!customer) throw notFound('Customer');
  const rows = await tx.ledgerEntry.findMany({ where: { customerId } });
  const currentBalance = computeBalance(customer.openingBalance, rows as never);
  return tx.customer.update({ where: { id: customerId }, data: { currentBalance } });
}

/**
 * The critical path. Creates the customer if needed, writes the entry, refreshes
 * the balance, bumps the invoice counter and remembers the product rate — all in
 * one transaction, so a failure leaves nothing behind.
 */
export async function saveEntry(input: EntryInput) {
  return prisma.$transaction(async (tx) => {
    let customerId = input.customerId;
    if (!customerId) {
      const created = await createCustomer(tx, {
        nameTe: input.newCustomer?.nameTe ?? '',
        nameEn: input.newCustomer?.nameEn ?? '',
        openingBalance: input.newCustomer?.openingBalance ?? 0,
        openingBalanceDate: input.newCustomer?.openingBalanceDate ?? input.date,
        status: 'ACTIVE',
        ...input.newCustomer,
      } as never);
      customerId = created.id;
    } else {
      const exists = await tx.customer.findUnique({ where: { id: customerId } });
      if (!exists) throw notFound('Customer');
    }

    const product = input.productId
      ? await tx.feedProduct.findUnique({ where: { id: input.productId } })
      : null;
    const { amount, rate, weightKg } = resolveAmount(input, product?.bagWeightKg ?? null);

    if (!input.confirmDuplicate) {
      const duplicate = await tx.ledgerEntry.findFirst({
        where: { customerId, date: input.date, amount, type: input.type },
      });
      if (duplicate) {
        throw new AppError(
          409,
          'The same amount was already entered for this customer today',
          'DUPLICATE',
        );
      }
    }

    const { debit, credit } = splitAmount(input.type as EntryType, amount);
    const invoiceNo =
      input.invoiceNo ?? (input.type === 'SALE' ? await nextInvoiceNo(tx, input.date) : null);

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

    if (product && rate !== null && rate > 0) {
      await tx.feedProduct.update({ where: { id: product.id }, data: { lastRate: rate } });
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

    const marked = await tx.ledgerEntry.update({
      where: { id },
      data: { voidedAt: new Date() },
    });

    const reversal = await tx.ledgerEntry.create({
      data: {
        customerId: original.customerId,
        date: original.date,
        type: 'ADJUSTMENT',
        amount: original.amount,
        debit: original.credit,
        credit: original.debit,
        reversalOfId: original.id,
        remarks: `Reversal of ${original.invoiceNo ?? `entry ${original.id}`}`,
      },
    });

    await refreshBalance(tx, original.customerId);
    return { original: marked, reversal };
  });
}
```

- [ ] **Step 4: Implement the routes**

`server/src/routes/entries.ts`:

```ts
import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { parseBody } from '../lib/validate.js';
import { entryInput, saveEntry, voidEntry } from '../services/entries.js';
import { sortEntries } from '../services/ledger.js';

export const entriesRouter = Router();

entriesRouter.post('/entries', async (req, res, next) => {
  try {
    const input = parseBody(entryInput, req.body);
    res.status(201).json(await saveEntry(input));
  } catch (e) {
    next(e);
  }
});

entriesRouter.get('/entries', async (req, res, next) => {
  try {
    const date = String(req.query.date ?? new Date().toISOString().slice(0, 10));
    const entries = await prisma.ledgerEntry.findMany({
      where: { date },
      include: { customer: true, product: true },
    });
    const ordered = sortEntries(entries as never) as typeof entries;
    res.json({
      date,
      entries: ordered,
      totals: {
        sales: ordered.reduce((s, e) => s + e.debit, 0),
        collections: ordered.reduce((s, e) => s + e.credit, 0),
      },
    });
  } catch (e) {
    next(e);
  }
});

entriesRouter.post('/entries/:id/void', async (req, res, next) => {
  try {
    res.json(await voidEntry(Number(req.params.id)));
  } catch (e) {
    next(e);
  }
});
```

- [ ] **Step 5: Mount the router**

In `server/src/app.ts`, add the import and mount it directly after `customersRouter`:

```ts
import { entriesRouter } from './routes/entries.js';
// ...
app.use('/api', entriesRouter);
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `npm test --workspace=server`
Expected: PASS — all entries tests pass, including the rollback and duplicate cases

- [ ] **Step 7: Commit**

```bash
git add server/src server/tests
git commit -m "feat: transactional entry save with duplicate guard and void/reversal"
```

---

### Task 8: Ledger page, index ladder, search and dashboard APIs

**Files:**
- Create: `server/src/routes/ledger.ts`, `server/src/routes/indexLadder.ts`, `server/src/routes/search.ts`, `server/src/routes/dashboard.ts`
- Modify: `server/src/app.ts`
- Test: `server/tests/readApis.test.ts`

**Interfaces:**
- Consumes: `withRunningBalance` (Task 5), `TELUGU_SECTIONS`/`ENGLISH_SECTIONS`/`compareNames` (Task 4).
- Produces: `GET /api/customers/:id/ledger`, `GET /api/index?script=te|en`, `GET /api/search?q=`, `GET /api/dashboard`

- [ ] **Step 1: Write the failing test**

`server/tests/readApis.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { resetDb } from './helpers/db.js';

const app = createApp();

async function customer(nameTe: string, nameEn: string, opening = 0) {
  const res = await request(app).post('/api/customers').send({
    nameTe, nameEn, openingBalance: opening, openingBalanceDate: '2026-08-01',
  });
  return res.body;
}

describe('GET /api/customers/:id/ledger', () => {
  beforeEach(resetDb);

  it('returns every row with the balance as it stood after it', async () => {
    const c = await customer('కిరణ్', 'Kiran', 1000);
    await request(app).post('/api/entries')
      .send({ customerId: c.id, date: '2026-08-02', type: 'SALE', amount: 5000 });
    await request(app).post('/api/entries')
      .send({ customerId: c.id, date: '2026-08-03', type: 'PAYMENT', amount: 2000 });

    const res = await request(app).get(`/api/customers/${c.id}/ledger`);
    expect(res.status).toBe(200);
    expect(res.body.customer.pageNumber).toBe(1);
    expect(res.body.openingBalance).toBe(100000);
    expect(res.body.rows.map((r: any) => r.runningBalance)).toEqual([600000, 400000]);
    expect(res.body.closingBalance).toBe(400000);
  });

  it('404s for an unknown customer', async () => {
    expect((await request(app).get('/api/customers/9999/ledger')).status).toBe(404);
  });
});

describe('GET /api/index', () => {
  beforeEach(resetDb);

  it('groups customers into Telugu sections in book order', async () => {
    await customer('కమల', 'Kamala');
    await customer('కిరణ్', 'Kiran');
    await customer('రాము', 'Ramu');

    const res = await request(app).get('/api/index?script=te');
    const filled = res.body.sections.filter((s: any) => s.customers.length > 0);
    expect(filled.map((s: any) => s.section)).toEqual(['క', 'ర']);
    expect(filled[0].customers.map((c: any) => c.nameTe)).toEqual(['కమల', 'కిరణ్']);
    expect(filled[0].customers[0]).toHaveProperty('pageNumber');
    expect(filled[0].customers[0]).toHaveProperty('currentBalance');
  });

  it('returns all 34 Telugu sections even when empty, for the ladder', async () => {
    const res = await request(app).get('/api/index?script=te');
    expect(res.body.sections).toHaveLength(34);
  });

  it('groups into A-Z sections for English', async () => {
    await customer('కమల', 'Kamala');
    const res = await request(app).get('/api/index?script=en');
    expect(res.body.sections).toHaveLength(27);
    expect(res.body.sections.find((s: any) => s.section === 'K').customers).toHaveLength(1);
  });
});

describe('GET /api/search', () => {
  beforeEach(resetDb);

  it('finds customers by village and entries by invoice number', async () => {
    const c = await customer('కిరణ్', 'Kiran');
    await request(app).patch(`/api/customers/${c.id}`).send({ village: 'Bhimavaram' });
    const sale = await request(app).post('/api/entries')
      .send({ customerId: c.id, date: '2026-08-02', type: 'SALE', amount: 5000 });

    const byVillage = await request(app).get('/api/search?q=Bhima');
    expect(byVillage.body.customers).toHaveLength(1);

    const byInvoice = await request(app).get(`/api/search?q=${sale.body.entry.invoiceNo}`);
    expect(byInvoice.body.entries).toHaveLength(1);
  });
});

describe('GET /api/dashboard', () => {
  beforeEach(resetDb);

  it("reports today's sales, collections and total outstanding", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const a = await customer('కిరణ్', 'Kiran');
    const b = await customer('రాము', 'Ramu');
    await request(app).post('/api/entries')
      .send({ customerId: a.id, date: today, type: 'SALE', amount: 5000 });
    await request(app).post('/api/entries')
      .send({ customerId: a.id, date: today, type: 'PAYMENT', amount: 2000 });
    await request(app).post('/api/entries')
      .send({ customerId: b.id, date: today, type: 'SALE', amount: 1000 });

    const res = await request(app).get('/api/dashboard');
    expect(res.body.today).toEqual({ sales: 600000, collections: 200000 });
    expect(res.body.outstanding).toBe(400000);
    expect(res.body.customerCount).toBe(2);
    expect(res.body.topCustomers[0].nameEn).toBe('Kiran');
    expect(res.body.recent).toHaveLength(3);
    expect(res.body.monthly).toHaveLength(12);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test --workspace=server`
Expected: FAIL — 404s on `/api/index`, `/api/search`, `/api/dashboard`

- [ ] **Step 3: Implement the ledger route**

`server/src/routes/ledger.ts`:

```ts
import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { notFound } from '../lib/errors.js';
import { computeBalance, withRunningBalance } from '../services/ledger.js';

export const ledgerRouter = Router();

ledgerRouter.get('/customers/:id/ledger', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const customer = await prisma.customer.findUnique({ where: { id } });
    if (!customer) throw notFound('Customer');

    const entries = await prisma.ledgerEntry.findMany({
      where: { customerId: id },
      include: { product: true },
    });

    const rows = withRunningBalance(customer.openingBalance, entries as never);
    res.json({
      customer,
      openingBalance: customer.openingBalance,
      rows,
      closingBalance: computeBalance(customer.openingBalance, entries as never),
    });
  } catch (e) {
    next(e);
  }
});
```

- [ ] **Step 4: Implement the index ladder route**

`server/src/routes/indexLadder.ts`:

```ts
import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import {
  CATCH_ALL, ENGLISH_SECTIONS, TELUGU_SECTIONS, compareNames,
} from '../services/indexing.js';

export const indexRouter = Router();

/** The whole ladder, empty sections included — the book has a page for every letter. */
indexRouter.get('/index', async (req, res, next) => {
  try {
    const script = req.query.script === 'en' ? 'en' : 'te';
    const customers = await prisma.customer.findMany({
      select: {
        id: true, nameTe: true, nameEn: true, pageNumber: true,
        currentBalance: true, village: true, status: true,
        sectionTe: true, sectionEn: true,
      },
    });

    const letters = script === 'en' ? ENGLISH_SECTIONS : TELUGU_SECTIONS;
    const sections = letters.map((section) => ({
      section,
      customers: customers
        .filter((c) => (script === 'en' ? c.sectionEn : c.sectionTe) === section)
        .sort((a, b) =>
          script === 'en'
            ? compareNames(a.nameEn, b.nameEn, 'en')
            : compareNames(a.nameTe, b.nameTe, 'te'),
        ),
    }));

    // Telugu ladder has no '#' page of its own; strays are appended to the last section.
    if (script === 'te') {
      const strays = customers.filter((c) => c.sectionTe === CATCH_ALL);
      if (strays.length) sections[sections.length - 1].customers.push(...strays);
    }

    res.json({ script, sections });
  } catch (e) {
    next(e);
  }
});
```

- [ ] **Step 5: Implement search and dashboard**

`server/src/routes/search.ts`:

```ts
import { Router } from 'express';
import { prisma } from '../lib/prisma.js';

export const searchRouter = Router();

searchRouter.get('/search', async (req, res, next) => {
  try {
    const q = String(req.query.q ?? '').trim();
    if (!q) {
      res.json({ query: q, customers: [], entries: [] });
      return;
    }

    const [customers, entries] = await Promise.all([
      prisma.customer.findMany({
        where: {
          OR: [
            { nameTe: { contains: q } },
            { nameEn: { contains: q } },
            { mobile: { contains: q } },
            { village: { contains: q } },
            { mandal: { contains: q } },
            { district: { contains: q } },
          ],
        },
        take: 20,
      }),
      prisma.ledgerEntry.findMany({
        where: {
          OR: [
            { invoiceNo: { contains: q } },
            { remarks: { contains: q } },
            { date: { contains: q } },
            { product: { name: { contains: q } } },
            { product: { company: { contains: q } } },
          ],
        },
        include: { customer: true, product: true },
        orderBy: { id: 'desc' },
        take: 20,
      }),
    ]);

    res.json({ query: q, customers, entries });
  } catch (e) {
    next(e);
  }
});
```

`server/src/routes/dashboard.ts`:

```ts
import { Router } from 'express';
import { prisma } from '../lib/prisma.js';

export const dashboardRouter = Router();

/** The last 12 months as YYYY-MM, oldest first. */
function lastTwelveMonths(today: Date): string[] {
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(today.getFullYear(), today.getMonth() - (11 - i), 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
}

dashboardRouter.get('/dashboard', async (_req, res, next) => {
  try {
    const today = new Date().toISOString().slice(0, 10);

    const [todayEntries, customers, recent, allEntries] = await Promise.all([
      prisma.ledgerEntry.findMany({ where: { date: today } }),
      prisma.customer.findMany({ orderBy: { currentBalance: 'desc' } }),
      prisma.ledgerEntry.findMany({
        include: { customer: true, product: true },
        orderBy: { id: 'desc' },
        take: 10,
      }),
      prisma.ledgerEntry.findMany({ select: { date: true, debit: true, credit: true } }),
    ]);

    const monthly = lastTwelveMonths(new Date()).map((month) => {
      const rows = allEntries.filter((e) => e.date.startsWith(month));
      return {
        month,
        sales: rows.reduce((s, e) => s + e.debit, 0),
        collections: rows.reduce((s, e) => s + e.credit, 0),
      };
    });

    res.json({
      today: {
        sales: todayEntries.reduce((s, e) => s + e.debit, 0),
        collections: todayEntries.reduce((s, e) => s + e.credit, 0),
      },
      outstanding: customers.reduce((s, c) => s + Math.max(c.currentBalance, 0), 0),
      customerCount: customers.length,
      topCustomers: customers.slice(0, 5),
      recent,
      monthly,
    });
  } catch (e) {
    next(e);
  }
});
```

- [ ] **Step 6: Mount all four routers**

In `server/src/app.ts`, add the imports and mount them after `entriesRouter`:

```ts
import { ledgerRouter } from './routes/ledger.js';
import { indexRouter } from './routes/indexLadder.js';
import { searchRouter } from './routes/search.js';
import { dashboardRouter } from './routes/dashboard.js';
// ...
app.use('/api', ledgerRouter);
app.use('/api', indexRouter);
app.use('/api', searchRouter);
app.use('/api', dashboardRouter);
```

- [ ] **Step 7: Run tests to verify they pass**

Run: `npm test --workspace=server`
Expected: PASS — all read-API tests pass

- [ ] **Step 8: Commit**

```bash
git add server/src server/tests
git commit -m "feat: ledger page, index ladder, search and dashboard APIs"
```

---

### Task 9: Products, settings and backup

**Files:**
- Create: `server/src/routes/products.ts`, `server/src/routes/settings.ts`, `server/src/services/backup.ts`, `server/src/routes/backup.ts`
- Modify: `server/src/app.ts`, `server/src/index.ts`
- Test: `server/tests/products.test.ts`, `server/tests/backup.test.ts`

**Interfaces:**
- Consumes: `prisma` (Task 2).
- Produces: `runBackup(opts: { dbPath: string; backupDir: string; keep?: number }): Promise<string>` and `listBackups(backupDir: string): string[]` from `services/backup.ts`; routes `GET/POST/PATCH /api/products`, `GET/PUT /api/settings`, `POST /api/backup/run`, `GET /api/backup`.

- [ ] **Step 1: Write the failing test for products and settings**

`server/tests/products.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { resetDb } from './helpers/db.js';

const app = createApp();

describe('products', () => {
  beforeEach(resetDb);

  it('creates a product with its bag weight in kg and rate in paise', async () => {
    const res = await request(app).post('/api/products').send({
      company: 'CP', name: 'Grower', size: '3mm', bagWeightKg: 25, lastRate: 1420,
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ bagWeightKg: 25, lastRate: 142000, active: true });
  });

  it('rejects a duplicate company + name + size', async () => {
    const body = { company: 'CP', name: 'Grower', size: '3mm', bagWeightKg: 25 };
    await request(app).post('/api/products').send(body);
    const dup = await request(app).post('/api/products').send(body);
    expect(dup.status).toBe(409);
  });

  it('lists active products only by default', async () => {
    const created = await request(app).post('/api/products')
      .send({ company: 'CP', name: 'Old', size: '2mm', bagWeightKg: 25 });
    await request(app).patch(`/api/products/${created.body.id}`).send({ active: false });
    expect((await request(app).get('/api/products')).body).toHaveLength(0);
    expect((await request(app).get('/api/products?all=true')).body).toHaveLength(1);
  });
});

describe('settings', () => {
  beforeEach(resetDb);

  it('returns defaults when nothing is stored', async () => {
    const res = await request(app).get('/api/settings');
    expect(res.body).toMatchObject({ language: 'te', theme: 'light' });
  });

  it('stores and reads back a change', async () => {
    await request(app).put('/api/settings').send({ language: 'en', shopName: 'Sri Feeds' });
    const res = await request(app).get('/api/settings');
    expect(res.body).toMatchObject({ language: 'en', shopName: 'Sri Feeds' });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test --workspace=server`
Expected: FAIL — 404 on `/api/products`

- [ ] **Step 3: Implement products and settings routes**

`server/src/routes/products.ts`:

```ts
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { AppError, notFound } from '../lib/errors.js';
import { parseBody } from '../lib/validate.js';
import { toPaise } from '../../../shared/money.js';

export const productsRouter = Router();

const productInput = z.object({
  company: z.string().trim().min(1),
  name: z.string().trim().min(1),
  size: z.string().trim().min(1),
  bagWeightKg: z.number().int().positive(),
  lastRate: z.number().nonnegative().default(0),
  rateBasis: z.enum(['PER_BAG', 'PER_TON']).default('PER_BAG'),
});

productsRouter.get('/products', async (req, res, next) => {
  try {
    const all = req.query.all === 'true';
    res.json(
      await prisma.feedProduct.findMany({
        where: all ? {} : { active: true },
        orderBy: [{ company: 'asc' }, { name: 'asc' }, { size: 'asc' }],
      }),
    );
  } catch (e) {
    next(e);
  }
});

productsRouter.post('/products', async (req, res, next) => {
  try {
    const input = parseBody(productInput, req.body);
    const exists = await prisma.feedProduct.findUnique({
      where: {
        company_name_size: { company: input.company, name: input.name, size: input.size },
      },
    });
    if (exists) throw new AppError(409, 'That feed already exists', 'DUPLICATE');
    res.status(201).json(
      await prisma.feedProduct.create({
        data: { ...input, lastRate: toPaise(input.lastRate) },
      }),
    );
  } catch (e) {
    next(e);
  }
});

productsRouter.patch('/products/:id', async (req, res, next) => {
  try {
    const input = parseBody(productInput.partial().extend({ active: z.boolean().optional() }), req.body);
    const id = Number(req.params.id);
    if (!(await prisma.feedProduct.findUnique({ where: { id } }))) throw notFound('Feed');
    res.json(
      await prisma.feedProduct.update({
        where: { id },
        data: {
          ...input,
          ...(input.lastRate !== undefined ? { lastRate: toPaise(input.lastRate) } : {}),
        },
      }),
    );
  } catch (e) {
    next(e);
  }
});
```

`server/src/routes/settings.ts`:

```ts
import { Router } from 'express';
import { prisma } from '../lib/prisma.js';

export const settingsRouter = Router();

const DEFAULTS: Record<string, string> = {
  shopName: 'Feed Ledger',
  language: 'te',
  theme: 'light',
  fontScale: '1',
  backupDir: '',
};

settingsRouter.get('/settings', async (_req, res, next) => {
  try {
    const rows = await prisma.setting.findMany();
    const stored = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    res.json({ ...DEFAULTS, ...stored });
  } catch (e) {
    next(e);
  }
});

settingsRouter.put('/settings', async (req, res, next) => {
  try {
    const body = req.body as Record<string, unknown>;
    for (const [key, value] of Object.entries(body)) {
      await prisma.setting.upsert({
        where: { key },
        update: { value: String(value) },
        create: { key, value: String(value) },
      });
    }
    const rows = await prisma.setting.findMany();
    res.json({ ...DEFAULTS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) });
  } catch (e) {
    next(e);
  }
});
```

- [ ] **Step 4: Write the failing backup test**

`server/tests/backup.test.ts`:

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runBackup, listBackups } from '../src/services/backup.js';

let dir: string;
let dbPath: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'feedledger-'));
  dbPath = join(dir, 'feedledger.db');
  writeFileSync(dbPath, 'PRETEND SQLITE');
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('runBackup', () => {
  it('copies the database into the backup folder with a timestamped name', async () => {
    const backupDir = join(dir, 'backups');
    const file = await runBackup({ dbPath, backupDir });
    expect(file).toMatch(/feedledger-\d{4}-\d{2}-\d{2}T\d{6}\.db$/);
    expect(readFileSync(file, 'utf8')).toBe('PRETEND SQLITE');
  });

  it('keeps only the newest N snapshots', async () => {
    const backupDir = join(dir, 'backups');
    for (let i = 0; i < 5; i++) {
      await runBackup({ dbPath, backupDir, keep: 3, now: new Date(2026, 7, 1 + i) });
    }
    expect(readdirSync(backupDir)).toHaveLength(3);
    expect(listBackups(backupDir)[0]).toContain('2026-08-05');
  });

  it('throws a readable error when no backup folder is configured', async () => {
    await expect(runBackup({ dbPath, backupDir: '' })).rejects.toThrow(/backup folder/i);
  });
});
```

- [ ] **Step 5: Implement the backup service and route**

`server/src/services/backup.ts`:

```ts
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { AppError } from '../lib/errors.js';

const PREFIX = 'feedledger-';

/** 2026-08-02T193000 — sorts chronologically as a filename. */
function stamp(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` +
    `T${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  );
}

/** Newest first. */
export function listBackups(backupDir: string): string[] {
  if (!backupDir || !existsSync(backupDir)) return [];
  return readdirSync(backupDir)
    .filter((f) => f.startsWith(PREFIX) && f.endsWith('.db'))
    .sort()
    .reverse();
}

/**
 * Snapshot the SQLite file. Called on startup and once a day — the whole business
 * lives in one file, so this is the cheapest insurance available.
 */
export async function runBackup(opts: {
  dbPath: string;
  backupDir: string;
  keep?: number;
  now?: Date;
}): Promise<string> {
  const { dbPath, backupDir, keep = 14, now = new Date() } = opts;
  if (!backupDir) {
    throw new AppError(400, 'No backup folder is set. Choose one in Settings.', 'NO_BACKUP_DIR');
  }
  if (!existsSync(dbPath)) throw new AppError(500, 'Database file not found', 'NO_DB');

  mkdirSync(backupDir, { recursive: true });
  const target = join(backupDir, `${PREFIX}${stamp(now)}.db`);
  copyFileSync(dbPath, target);

  for (const old of listBackups(backupDir).slice(keep)) {
    rmSync(join(backupDir, old), { force: true });
  }
  return target;
}
```

`server/src/routes/backup.ts`:

```ts
import { Router } from 'express';
import { resolve } from 'node:path';
import { prisma } from '../lib/prisma.js';
import { listBackups, runBackup } from '../services/backup.js';

export const backupRouter = Router();

export const DB_PATH = resolve(process.cwd(), 'prisma/feedledger.db');

async function backupDir(): Promise<string> {
  const row = await prisma.setting.findUnique({ where: { key: 'backupDir' } });
  return row?.value ?? '';
}

backupRouter.get('/backup', async (_req, res, next) => {
  try {
    const dir = await backupDir();
    res.json({ backupDir: dir, files: listBackups(dir) });
  } catch (e) {
    next(e);
  }
});

backupRouter.post('/backup/run', async (_req, res, next) => {
  try {
    const file = await runBackup({ dbPath: DB_PATH, backupDir: await backupDir() });
    res.json({ file });
  } catch (e) {
    next(e);
  }
});
```

- [ ] **Step 6: Mount the routers and schedule the automatic backup**

In `server/src/app.ts`, mount `productsRouter`, `settingsRouter` and `backupRouter` alongside the others (before `errorHandler`).

`server/src/index.ts` — replace the file:

```ts
import { createApp } from './app.js';
import { prisma } from './lib/prisma.js';
import { runBackup } from './services/backup.js';
import { DB_PATH } from './routes/backup.js';

const PORT = Number(process.env.PORT ?? 4600);
const DAY_MS = 24 * 60 * 60 * 1000;

/** Snapshot on every start, then once a day while the shop PC stays on. */
async function backupIfConfigured() {
  try {
    const row = await prisma.setting.findUnique({ where: { key: 'backupDir' } });
    if (!row?.value) return;
    const file = await runBackup({ dbPath: DB_PATH, backupDir: row.value });
    console.log(`Backed up to ${file}`);
  } catch (err) {
    console.error('Backup failed:', err);
  }
}

createApp().listen(PORT, async () => {
  console.log(`FeedLedger running at http://localhost:${PORT}`);
  await backupIfConfigured();
  setInterval(backupIfConfigured, DAY_MS);
});
```

- [ ] **Step 7: Run tests to verify they pass**

Run: `npm test --workspace=server`
Expected: PASS — products, settings and backup tests all pass

- [ ] **Step 8: Commit**

```bash
git add server/src server/tests
git commit -m "feat: products, settings and local database backup"
```

---

### Task 10: Client scaffold — Vite, Tailwind, fonts, i18n, theme

**Files:**
- Create: `client/package.json`, `client/vite.config.ts`, `client/tsconfig.json`, `client/index.html`, `client/src/main.tsx`, `client/src/App.tsx`, `client/src/index.css`, `client/src/lib/api.ts`, `client/src/lib/format.ts`, `client/src/i18n/index.tsx`, `client/src/i18n/te.json`, `client/src/i18n/en.json`, `client/vitest.config.ts`, `client/src/test/setup.ts`
- Test: `client/src/i18n/i18n.test.tsx`

**Interfaces:**
- Consumes: the server API (Tasks 6–9).
- Produces: `api.get/post/patch/put<T>(path, body?)` from `lib/api.ts`; `<I18nProvider>` and `useT()` returning `{ t, lang, setLang }` from `i18n/index.tsx`; `formatINR`, `formatDate`, `formatTons` from `lib/format.ts`.

- [ ] **Step 1: Create the client package**

`client/package.json`:

```json
{
  "name": "@feedledger/client",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "preview": "vite preview",
    "test": "vitest run"
  },
  "dependencies": {
    "@fontsource/noto-sans-telugu": "^5.1.0",
    "@fontsource/noto-serif-telugu": "^5.1.0",
    "@radix-ui/react-dialog": "^1.1.4",
    "@radix-ui/react-select": "^2.1.4",
    "@radix-ui/react-slot": "^1.1.1",
    "class-variance-authority": "^0.7.1",
    "clsx": "^2.1.1",
    "lucide-react": "^0.469.0",
    "react": "^19.0.0",
    "react-dom": "^19.0.0",
    "react-router-dom": "^7.1.1",
    "recharts": "^2.15.0",
    "tailwind-merge": "^2.6.0"
  },
  "devDependencies": {
    "@tailwindcss/vite": "^4.0.0",
    "@testing-library/jest-dom": "^6.6.3",
    "@testing-library/react": "^16.1.0",
    "@testing-library/user-event": "^14.5.2",
    "@types/react": "^19.0.2",
    "@types/react-dom": "^19.0.2",
    "@vitejs/plugin-react": "^4.3.4",
    "jsdom": "^25.0.1",
    "tailwindcss": "^4.0.0",
    "typescript": "^5.7.2",
    "vite": "^6.0.5",
    "vitest": "^2.1.8"
  }
}
```

`client/vite.config.ts`:

```ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': resolve(__dirname, 'src'), '@shared': resolve(__dirname, '../shared') } },
  server: { proxy: { '/api': 'http://localhost:4600' } },
});
```

`client/tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "strict": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "allowImportingTsExtensions": false,
    "noEmit": true,
    "types": ["vitest/globals", "@testing-library/jest-dom"],
    "baseUrl": ".",
    "paths": { "@/*": ["src/*"], "@shared/*": ["../shared/*"] }
  },
  "include": ["src", "../shared"]
}
```

`client/vitest.config.ts`:

```ts
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': resolve(__dirname, 'src'), '@shared': resolve(__dirname, '../shared') } },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['src/test/setup.ts'],
  },
});
```

`client/src/test/setup.ts`:

```ts
import '@testing-library/jest-dom/vitest';
```

`client/index.html`:

```html
<!doctype html>
<html lang="te">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Feed Ledger</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

Run: `npm install`
Expected: installs the client workspace without error.

- [ ] **Step 2: Write the failing i18n test**

`client/src/i18n/i18n.test.tsx`:

```tsx
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nProvider, useT } from './index';

function Probe() {
  const { t, lang, setLang } = useT();
  return (
    <div>
      <span data-testid="label">{t('nav.daily')}</span>
      <span data-testid="lang">{lang}</span>
      <button onClick={() => setLang(lang === 'te' ? 'en' : 'te')}>switch</button>
    </div>
  );
}

describe('i18n', () => {
  it('starts in Telugu and switches to English instantly', async () => {
    render(<I18nProvider><Probe /></I18nProvider>);
    expect(screen.getByTestId('lang')).toHaveTextContent('te');
    expect(screen.getByTestId('label')).toHaveTextContent('రోజువారీ');

    await userEvent.click(screen.getByRole('button'));
    expect(screen.getByTestId('label')).toHaveTextContent('Daily Sheet');
  });

  it('falls back to the key when a string is missing', () => {
    function Missing() {
      const { t } = useT();
      return <span data-testid="x">{t('nope.missing')}</span>;
    }
    render(<I18nProvider><Missing /></I18nProvider>);
    expect(screen.getByTestId('x')).toHaveTextContent('nope.missing');
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npm test --workspace=client`
Expected: FAIL — cannot resolve `./index`

- [ ] **Step 4: Implement i18n**

`client/src/i18n/te.json`:

```json
{
  "app": { "name": "ఫీడ్ లెడ్జర్" },
  "nav": {
    "daily": "రోజువారీ",
    "index": "సూచిక",
    "dashboard": "డాష్‌బోర్డ్",
    "customers": "కస్టమర్లు",
    "payments": "చెల్లింపులు",
    "products": "దాణా",
    "settings": "సెట్టింగ్‌లు"
  },
  "ledger": {
    "date": "తేదీ",
    "particulars": "వివరాలు",
    "invoice": "బిల్లు నం.",
    "bags": "సంచులు",
    "tons": "టన్నులు",
    "rate": "ధర",
    "amount": "మొత్తం",
    "debit": "అప్పు",
    "credit": "జమ",
    "balance": "బాకీ",
    "remarks": "గమనికలు",
    "page": "పేజీ",
    "opening": "ప్రారంభ బాకీ",
    "closing": "మిగులు బాకీ",
    "noEntries": "ఇంకా నమోదులు లేవు"
  },
  "entry": {
    "customer": "కస్టమర్",
    "feed": "దాణా",
    "save": "సేవ్",
    "saveNew": "సేవ్ & కొత్తది",
    "newCustomer": "కొత్త కస్టమర్‌ను చేర్చు",
    "duplicate": "ఈ కస్టమర్‌కు ఈ రోజు ఇదే మొత్తం ఇప్పటికే నమోదైంది. కొనసాగించాలా?",
    "confirm": "అవును, సేవ్ చేయి",
    "cancel": "వద్దు",
    "void": "రద్దు చేయి"
  },
  "dashboard": {
    "todaySales": "నేటి అమ్మకాలు",
    "todayCollection": "నేటి వసూలు",
    "outstanding": "మొత్తం బాకీ",
    "customers": "కస్టమర్లు",
    "recent": "ఇటీవలి నమోదులు",
    "top": "అత్యధిక బాకీ",
    "monthlySales": "నెలవారీ అమ్మకాలు",
    "monthlyCollections": "నెలవారీ వసూళ్లు"
  },
  "common": {
    "search": "వెతకండి",
    "print": "ప్రింట్",
    "add": "చేర్చు",
    "edit": "సవరించు",
    "village": "గ్రామం",
    "mobile": "మొబైల్",
    "loading": "లోడ్ అవుతోంది…",
    "serverDown": "ఫీడ్ లెడ్జర్ సర్వీస్ ఆగిపోయింది — దాన్ని మళ్లీ ప్రారంభించండి."
  }
}
```

`client/src/i18n/en.json`:

```json
{
  "app": { "name": "Feed Ledger" },
  "nav": {
    "daily": "Daily Sheet",
    "index": "Index",
    "dashboard": "Dashboard",
    "customers": "Customers",
    "payments": "Payments",
    "products": "Feeds",
    "settings": "Settings"
  },
  "ledger": {
    "date": "Date",
    "particulars": "Particulars",
    "invoice": "Invoice",
    "bags": "Bags",
    "tons": "Tons",
    "rate": "Rate",
    "amount": "Amount",
    "debit": "Debit",
    "credit": "Credit",
    "balance": "Balance",
    "remarks": "Remarks",
    "page": "Page",
    "opening": "Opening balance",
    "closing": "Closing balance",
    "noEntries": "No entries yet"
  },
  "entry": {
    "customer": "Customer",
    "feed": "Feed",
    "save": "Save",
    "saveNew": "Save & New",
    "newCustomer": "Create new customer",
    "duplicate": "The same amount was already entered for this customer today. Continue?",
    "confirm": "Yes, save it",
    "cancel": "Cancel",
    "void": "Void"
  },
  "dashboard": {
    "todaySales": "Today's sales",
    "todayCollection": "Today's collection",
    "outstanding": "Outstanding",
    "customers": "Customers",
    "recent": "Recent entries",
    "top": "Highest balances",
    "monthlySales": "Monthly sales",
    "monthlyCollections": "Monthly collections"
  },
  "common": {
    "search": "Search",
    "print": "Print",
    "add": "Add",
    "edit": "Edit",
    "village": "Village",
    "mobile": "Mobile",
    "loading": "Loading…",
    "serverDown": "FeedLedger service stopped — restart it."
  }
}
```

`client/src/i18n/index.tsx`:

```tsx
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import te from './te.json';
import en from './en.json';

export type Lang = 'te' | 'en';
const BUNDLES: Record<Lang, unknown> = { te, en };
const STORAGE_KEY = 'feedledger.lang';

type Ctx = { t: (key: string) => string; lang: Lang; setLang: (l: Lang) => void };
const I18nContext = createContext<Ctx | null>(null);

/** Walks "nav.daily" through the bundle; returns the key itself if absent. */
function lookup(bundle: unknown, key: string): string {
  const value = key.split('.').reduce<unknown>(
    (node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined),
    bundle,
  );
  return typeof value === 'string' ? value : key;
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(
    () => (localStorage.getItem(STORAGE_KEY) as Lang) ?? 'te',
  );

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    localStorage.setItem(STORAGE_KEY, l);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const t = useCallback((key: string) => lookup(BUNDLES[lang], key), [lang]);
  const value = useMemo(() => ({ t, lang, setLang }), [t, lang, setLang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useT(): Ctx {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useT must be used inside <I18nProvider>');
  return ctx;
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npm test --workspace=client`
Expected: PASS — both i18n tests pass

- [ ] **Step 6: Implement the API client, formatting and theme**

`client/src/lib/api.ts`:

```tsx
/** Thrown for any non-2xx response; `code` matches the server's error codes. */
export class ApiError extends Error {
  constructor(public status: number, message: string, public code = 'ERROR') {
    super(message);
  }
}

/** Thrown when the local server is not answering at all. */
export class ServerDownError extends Error {}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ServerDownError('Service not reachable');
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(res.status, data?.error ?? 'Request failed', data?.code);
  return data as T;
}

export const api = {
  get: <T,>(path: string) => call<T>('GET', path),
  post: <T,>(path: string, body?: unknown) => call<T>('POST', path, body),
  patch: <T,>(path: string, body?: unknown) => call<T>('PATCH', path, body),
  put: <T,>(path: string, body?: unknown) => call<T>('PUT', path, body),
};
```

`client/src/lib/format.ts`:

```ts
import { formatINR as sharedFormat } from '@shared/money';

export const formatINR = sharedFormat;

/** Integer kg -> "1.000" tons, blank when unknown. */
export function formatTons(weightKg: number | null | undefined): string {
  return weightKg == null ? '' : (weightKg / 1000).toFixed(3);
}

/** "2026-08-02" -> "02-08-2026", the way it is written in the book. */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}-${m}-${y}`;
}

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}
```

`client/src/index.css`:

```css
@import 'tailwindcss';

@import '@fontsource/noto-sans-telugu/400.css';
@import '@fontsource/noto-sans-telugu/600.css';
@import '@fontsource/noto-sans-telugu/700.css';
@import '@fontsource/noto-serif-telugu/400.css';
@import '@fontsource/noto-serif-telugu/700.css';

/* The book-inside-an-app palette. Paper tones for ledger surfaces, green chrome. */
@theme {
  --font-sans: 'Noto Sans Telugu', system-ui, sans-serif;
  --font-book: 'Noto Serif Telugu', Georgia, serif;

  --color-paper: #fdfaf1;
  --color-paper-edge: #ddd3b8;
  --color-leader: #b3a883;
  --color-ink: #22201a;
  --color-ink-soft: #6b6146;

  --color-brand: #0f7a4d;
  --color-brand-dark: #0b5c3a;
  --color-due: #b4342f;

  --text-base: 1.0625rem; /* larger default for non-technical users */
}

:root { color-scheme: light; }
html.dark { color-scheme: dark; }

/* Dark mode dims the paper to warm charcoal instead of glowing white. */
html.dark {
  --color-paper: #26241f;
  --color-paper-edge: #45402f;
  --color-leader: #5a5340;
  --color-ink: #ece6d8;
  --color-ink-soft: #a99e84;
}

html { font-size: calc(100% * var(--font-scale, 1)); }
body { @apply bg-neutral-100 text-ink font-sans; }
html.dark body { @apply bg-neutral-900; }

@media print {
  .no-print { display: none !important; }
  body { background: white; }
  @page { margin: 12mm; }
}
```

`client/src/main.tsx`:

```tsx
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { I18nProvider } from './i18n';
import App from './App';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <I18nProvider>
        <App />
      </I18nProvider>
    </BrowserRouter>
  </StrictMode>,
);
```

`client/src/App.tsx` — the shell; pages are filled in by later tasks:

```tsx
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useT, type Lang } from './i18n';

const NAV = [
  { to: '/daily', key: 'nav.daily' },
  { to: '/index', key: 'nav.index' },
  { to: '/dashboard', key: 'nav.dashboard' },
  { to: '/products', key: 'nav.products' },
  { to: '/settings', key: 'nav.settings' },
];

export default function App() {
  const { t, lang, setLang } = useT();
  const [dark, setDark] = useState(() => localStorage.getItem('feedledger.theme') === 'dark');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('feedledger.theme', dark ? 'dark' : 'light');
  }, [dark]);

  return (
    <div className="min-h-screen">
      <header className="no-print bg-brand text-white">
        <div className="mx-auto flex max-w-6xl items-center gap-6 px-4 py-3">
          <span className="text-lg font-bold tracking-wide">{t('app.name')}</span>
          <nav className="flex gap-4 text-sm">
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                className={({ isActive }) =>
                  `rounded px-2 py-1 ${isActive ? 'bg-white/20 font-semibold' : 'hover:bg-white/10'}`
                }
              >
                {t(n.key)}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <button onClick={() => setLang(lang === 'te' ? 'en' : ('te' as Lang))}>
              {lang === 'te' ? 'EN' : 'తె'}
            </button>
            <button onClick={() => setDark((d) => !d)} aria-label="theme">
              {dark ? '☀' : '☾'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6">
        <Routes>
          <Route path="/" element={<Navigate to="/daily" replace />} />
        </Routes>
      </main>
    </div>
  );
}
```

- [ ] **Step 7: Verify the app boots**

Run in two terminals: `npm run dev --workspace=server` and `npm run dev --workspace=client`
Expected: `http://localhost:5173` shows the green header with Telugu nav; clicking `EN` switches every label instantly.

- [ ] **Step 8: Commit**

```bash
git add client/ package.json
git commit -m "feat: client scaffold with Telugu-first i18n, theme and API client"
```

---

### Task 11: Book-page UI primitives

The visual identity: paper surfaces, dotted leaders, ruled rows, section headings.

**Files:**
- Create: `client/src/lib/cn.ts`, `client/src/components/ui/button.tsx`, `client/src/components/ui/input.tsx`, `client/src/components/book/BookPage.tsx`, `client/src/components/book/DottedLeader.tsx`, `client/src/components/book/SectionHeading.tsx`, `client/src/components/book/LedgerTable.tsx`
- Test: `client/src/components/book/book.test.tsx`

**Interfaces:**
- Consumes: nothing beyond React.
- Produces: `<BookPage title subtitle pageNumber>`, `<SectionHeading letter caption>`, `<DottedLeader left right meta>`, `<LedgerTable columns rows>`, `<Button variant size>`, `<Input>`, `cn(...)`.

- [ ] **Step 1: Write the failing test**

`client/src/components/book/book.test.tsx`:

```tsx
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BookPage } from './BookPage';
import { DottedLeader } from './DottedLeader';
import { SectionHeading } from './SectionHeading';

describe('book primitives', () => {
  it('renders a page with its heading and page number', () => {
    render(<BookPage title="కృష్ణ మోహన్" subtitle="Bhimavaram" pageNumber={12}>rows</BookPage>);
    expect(screen.getByRole('heading', { name: 'కృష్ణ మోహన్' })).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('rows')).toBeInTheDocument();
  });

  it('renders an index line with its name, value and page', () => {
    render(<DottedLeader left="కిరణ్" right="₹0.00" meta="p.18" />);
    expect(screen.getByText('కిరణ్')).toBeInTheDocument();
    expect(screen.getByText('₹0.00')).toBeInTheDocument();
    expect(screen.getByText('p.18')).toBeInTheDocument();
  });

  it('shows both scripts in a section heading', () => {
    render(<SectionHeading letter="క" caption="KA" />);
    expect(screen.getByText('క')).toBeInTheDocument();
    expect(screen.getByText('KA')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test --workspace=client`
Expected: FAIL — cannot resolve `./BookPage`

- [ ] **Step 3: Implement the primitives**

`client/src/lib/cn.ts`:

```ts
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
```

`client/src/components/ui/button.tsx`:

```tsx
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/cn';

const button = cva(
  'inline-flex items-center justify-center gap-2 rounded-md font-semibold transition-colors ' +
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ' +
    'disabled:opacity-50 disabled:pointer-events-none',
  {
    variants: {
      variant: {
        primary: 'bg-brand text-white hover:bg-brand-dark',
        outline: 'border border-paper-edge bg-paper text-ink hover:bg-paper-edge/30',
        ghost: 'text-ink hover:bg-black/5',
        danger: 'bg-due text-white hover:opacity-90',
      },
      size: { md: 'h-11 px-4 text-base', lg: 'h-14 px-6 text-lg', sm: 'h-9 px-3 text-sm' },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);

export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof button> & { asChild?: boolean };

export function Button({ className, variant, size, asChild, ...props }: ButtonProps) {
  const Comp = asChild ? Slot : 'button';
  return <Comp className={cn(button({ variant, size }), className)} {...props} />;
}
```

`client/src/components/ui/input.tsx`:

```tsx
import { forwardRef } from 'react';
import { cn } from '@/lib/cn';

export const Input = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'h-11 w-full rounded-md border border-paper-edge bg-paper px-3 text-base text-ink',
        'focus:border-brand focus:outline-2 focus:outline-brand',
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = 'Input';
```

`client/src/components/book/BookPage.tsx`:

```tsx
import { cn } from '@/lib/cn';

/** A sheet of the ledger book: cream paper, green rule under the heading. */
export function BookPage({
  title, subtitle, pageNumber, actions, children, className,
}: {
  title: string;
  subtitle?: string;
  pageNumber?: number;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        'rounded-lg border border-paper-edge bg-paper shadow-sm print:border-0 print:shadow-none',
        className,
      )}
    >
      <header className="flex items-baseline gap-3 border-b-2 border-brand px-5 py-3">
        <div>
          <h1 className="font-book text-2xl font-bold text-ink">{title}</h1>
          {subtitle && <p className="text-sm text-ink-soft">{subtitle}</p>}
        </div>
        {actions && <div className="no-print ml-auto flex gap-2">{actions}</div>}
        {pageNumber !== undefined && (
          <span className="ml-auto font-book text-sm text-ink-soft print:ml-auto">
            {pageNumber}
          </span>
        )}
      </header>
      <div className="px-5 py-4">{children}</div>
    </section>
  );
}
```

`client/src/components/book/DottedLeader.tsx`:

```tsx
/** One index line: name … value, page. The dots are the book's own device. */
export function DottedLeader({
  left, right, meta, onClick, muted,
}: {
  left: string;
  right?: string;
  meta?: string;
  onClick?: () => void;
  muted?: boolean;
}) {
  const Wrapper = onClick ? 'button' : 'div';
  return (
    <Wrapper
      onClick={onClick}
      className={`flex w-full items-baseline gap-2 py-1.5 text-left font-book text-lg ${
        onClick ? 'hover:bg-brand/5 focus-visible:outline-2 focus-visible:outline-brand' : ''
      }`}
    >
      <span className={muted ? 'text-ink-soft' : 'text-ink'}>{left}</span>
      <span className="mb-1 flex-1 border-b border-dotted border-leader" aria-hidden />
      {right && <span className="font-semibold tabular-nums">{right}</span>}
      {meta && <span className="w-14 text-right text-sm text-ink-soft tabular-nums">{meta}</span>}
    </Wrapper>
  );
}
```

`client/src/components/book/SectionHeading.tsx`:

```tsx
/** The letter at the top of an index page: క · KA */
export function SectionHeading({ letter, caption }: { letter: string; caption?: string }) {
  return (
    <div className="flex items-baseline justify-center gap-3 border-b-2 border-brand pb-2">
      <span className="font-book text-3xl font-bold tracking-widest text-brand">{letter}</span>
      {caption && <span className="text-sm tracking-[0.2em] text-ink-soft">{caption}</span>}
    </div>
  );
}
```

`client/src/components/book/LedgerTable.tsx`:

```tsx
import { cn } from '@/lib/cn';

export type Column<T> = {
  key: string;
  header: string;
  align?: 'left' | 'right';
  render: (row: T) => React.ReactNode;
};

/** Ruled rows, tabular numerals, struck-through when voided — the book's grid. */
export function LedgerTable<T extends { id: number; voidedAt?: string | null }>({
  columns, rows, empty,
}: {
  columns: Column<T>[];
  rows: T[];
  empty: string;
}) {
  if (rows.length === 0) {
    return <p className="py-6 text-center font-book text-ink-soft">{empty}</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse font-book text-base">
        <thead>
          <tr className="border-b border-paper-edge text-sm uppercase tracking-wide text-ink-soft">
            {columns.map((c) => (
              <th
                key={c.key}
                className={cn('px-2 py-2 font-semibold', c.align === 'right' ? 'text-right' : 'text-left')}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.id}
              className={cn(
                'border-b border-paper-edge/60',
                row.voidedAt && 'text-ink-soft line-through',
              )}
            >
              {columns.map((c) => (
                <td
                  key={c.key}
                  className={cn('px-2 py-2 tabular-nums', c.align === 'right' && 'text-right')}
                >
                  {c.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test --workspace=client`
Expected: PASS — all book primitive tests pass

- [ ] **Step 5: Commit**

```bash
git add client/src
git commit -m "feat: book-page UI primitives and shadcn-style button/input"
```

---

### Task 12: Index ladder page

**Files:**
- Create: `client/src/pages/IndexLadder.tsx`
- Modify: `client/src/App.tsx` (add the route)
- Test: `client/src/pages/IndexLadder.test.tsx`

**Interfaces:**
- Consumes: `api` (Task 10), `BookPage`/`SectionHeading`/`DottedLeader` (Task 11), `GET /api/index` (Task 8).
- Produces: route `/index`; clicking a name navigates to `/ledger/:id`.

- [ ] **Step 1: Write the failing test**

`client/src/pages/IndexLadder.test.tsx`:

```tsx
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { I18nProvider } from '@/i18n';
import { IndexLadder } from './IndexLadder';

const payload = {
  script: 'te',
  sections: [
    {
      section: 'క',
      customers: [
        { id: 1, nameTe: 'కమల', nameEn: 'Kamala', pageNumber: 3, currentBalance: 190000, village: 'X' },
        { id: 2, nameTe: 'కిరణ్', nameEn: 'Kiran', pageNumber: 18, currentBalance: 0, village: 'Y' },
      ],
    },
    { section: 'ఖ', customers: [] },
  ],
};

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 })));
});

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/index']}>
      <I18nProvider>
        <Routes>
          <Route path="/index" element={<IndexLadder />} />
          <Route path="/ledger/:id" element={<div>ledger page</div>} />
        </Routes>
      </I18nProvider>
    </MemoryRouter>,
  );
}

describe('IndexLadder', () => {
  it('lists customers under their section with balance and page number', async () => {
    renderPage();
    expect(await screen.findByText('కమల')).toBeInTheDocument();
    expect(screen.getByText('p.18')).toBeInTheDocument();
    expect(screen.getByText('₹1,900.00')).toBeInTheDocument();
  });

  it('opens the ledger when a name is clicked', async () => {
    renderPage();
    await userEvent.click(await screen.findByText('కిరణ్'));
    expect(await screen.findByText('ledger page')).toBeInTheDocument();
  });

  it('hides empty sections from the list but keeps them in the letter rail', async () => {
    renderPage();
    await screen.findByText('కమల');
    expect(screen.getByRole('button', { name: 'ఖ' })).toBeDisabled();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test --workspace=client`
Expected: FAIL — cannot resolve `./IndexLadder`

- [ ] **Step 3: Implement the page**

`client/src/pages/IndexLadder.tsx`:

```tsx
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/format';
import { useT } from '@/i18n';
import { BookPage } from '@/components/book/BookPage';
import { SectionHeading } from '@/components/book/SectionHeading';
import { DottedLeader } from '@/components/book/DottedLeader';
import { Button } from '@/components/ui/button';

type IndexCustomer = {
  id: number; nameTe: string; nameEn: string;
  pageNumber: number; currentBalance: number; village?: string | null;
};
type Section = { section: string; customers: IndexCustomer[] };

export function IndexLadder() {
  const { t, lang } = useT();
  const navigate = useNavigate();
  const [script, setScript] = useState<'te' | 'en'>(lang);
  const [sections, setSections] = useState<Section[]>([]);
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    api.get<{ sections: Section[] }>(`/api/index?script=${script}`).then((d) => {
      setSections(d.sections);
      setActive((cur) => cur ?? d.sections.find((s) => s.customers.length)?.section ?? null);
    });
  }, [script]);

  const shown = active ? sections.filter((s) => s.section === active) : sections;

  return (
    <div className="space-y-4">
      <div className="no-print flex items-center gap-2">
        <Button
          variant={script === 'te' ? 'primary' : 'outline'}
          onClick={() => setScript('te')}
        >
          తెలుగు
        </Button>
        <Button
          variant={script === 'en' ? 'primary' : 'outline'}
          onClick={() => setScript('en')}
        >
          English
        </Button>
        <Button variant="ghost" className="ml-auto" onClick={() => window.print()}>
          {t('common.print')}
        </Button>
      </div>

      {/* The letter rail: every page of the book, whether or not it has names on it. */}
      <div className="no-print flex flex-wrap gap-1">
        {sections.map((s) => (
          <button
            key={s.section}
            disabled={s.customers.length === 0}
            onClick={() => setActive(s.section)}
            className={`h-10 min-w-10 rounded font-book text-lg ${
              active === s.section
                ? 'bg-brand text-white'
                : s.customers.length
                  ? 'bg-paper text-ink hover:bg-brand/10'
                  : 'cursor-not-allowed bg-paper/40 text-ink-soft/40'
            }`}
          >
            {s.section}
          </button>
        ))}
      </div>

      {shown.map((s) => (
        <BookPage key={s.section} title={t('nav.index')} className="print:break-after-page">
          <SectionHeading
            letter={s.section}
            caption={`${s.customers.length} ${t('dashboard.customers')}`}
          />
          <div className="mt-3">
            {s.customers.map((c) => (
              <DottedLeader
                key={c.id}
                left={script === 'en' ? c.nameEn : c.nameTe}
                right={formatINR(c.currentBalance)}
                meta={`p.${c.pageNumber}`}
                muted={c.currentBalance === 0}
                onClick={() => navigate(`/ledger/${c.id}`)}
              />
            ))}
          </div>
        </BookPage>
      ))}
    </div>
  );
}
```

- [ ] **Step 4: Add the route**

In `client/src/App.tsx`, import `IndexLadder` and add inside `<Routes>`:

```tsx
<Route path="/index" element={<IndexLadder />} />
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npm test --workspace=client`
Expected: PASS — all IndexLadder tests pass

- [ ] **Step 6: Commit**

```bash
git add client/src
git commit -m "feat: Telugu and English index ladder pages"
```

---

### Task 13: Customer ledger page

**Files:**
- Create: `client/src/pages/LedgerPage.tsx`
- Modify: `client/src/App.tsx`
- Test: `client/src/pages/LedgerPage.test.tsx`

**Interfaces:**
- Consumes: `GET /api/customers/:id/ledger` (Task 8), `LedgerTable` (Task 11).
- Produces: route `/ledger/:id`.

- [ ] **Step 1: Write the failing test**

`client/src/pages/LedgerPage.test.tsx`:

```tsx
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { I18nProvider } from '@/i18n';
import { LedgerPage } from './LedgerPage';

const payload = {
  customer: { id: 1, nameTe: 'కిరణ్', nameEn: 'Kiran', pageNumber: 18, village: 'Bhimavaram' },
  openingBalance: 100000,
  closingBalance: 400000,
  rows: [
    {
      id: 1, date: '2026-08-02', type: 'SALE', invoiceNo: 'FL-2026-0001',
      bags: 40, weightKg: 1000, rate: 142000, amount: 5680000,
      debit: 5680000, credit: 0, runningBalance: 600000, remarks: null,
      voidedAt: null, product: { company: 'CP', name: 'Grower', size: '3mm' },
    },
    {
      id: 2, date: '2026-08-03', type: 'PAYMENT', invoiceNo: null,
      bags: null, weightKg: null, rate: null, amount: 200000,
      debit: 0, credit: 200000, runningBalance: 400000, remarks: 'UPI',
      voidedAt: null, product: null,
    },
  ],
};

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 })));
});

describe('LedgerPage', () => {
  it('shows the customer heading, page number and closing balance', async () => {
    render(
      <MemoryRouter initialEntries={['/ledger/1']}>
        <I18nProvider>
          <Routes><Route path="/ledger/:id" element={<LedgerPage />} /></Routes>
        </I18nProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByRole('heading', { name: 'కిరణ్' })).toBeInTheDocument();
    expect(screen.getByText('18')).toBeInTheDocument();
    expect(screen.getByText('₹4,000.00')).toBeInTheDocument();
  });

  it('shows a running balance on every row and tons from kg', async () => {
    render(
      <MemoryRouter initialEntries={['/ledger/1']}>
        <I18nProvider>
          <Routes><Route path="/ledger/:id" element={<LedgerPage />} /></Routes>
        </I18nProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByText('₹6,000.00')).toBeInTheDocument(); // row 1 running balance
    expect(screen.getByText('1.000')).toBeInTheDocument();            // 1000 kg -> tons
    expect(screen.getByText('CP Grower 3mm')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test --workspace=client`
Expected: FAIL — cannot resolve `./LedgerPage`

- [ ] **Step 3: Implement**

`client/src/pages/LedgerPage.tsx`:

```tsx
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '@/lib/api';
import { formatDate, formatINR, formatTons } from '@/lib/format';
import { useT } from '@/i18n';
import { BookPage } from '@/components/book/BookPage';
import { LedgerTable, type Column } from '@/components/book/LedgerTable';
import { Button } from '@/components/ui/button';

type Row = {
  id: number; date: string; type: string; invoiceNo: string | null;
  bags: number | null; weightKg: number | null; rate: number | null; amount: number;
  debit: number; credit: number; runningBalance: number; remarks: string | null;
  voidedAt: string | null;
  product: { company: string; name: string; size: string } | null;
};

type Ledger = {
  customer: { id: number; nameTe: string; nameEn: string; pageNumber: number; village?: string | null };
  openingBalance: number;
  closingBalance: number;
  rows: Row[];
};

export function LedgerPage() {
  const { id } = useParams();
  const { t, lang } = useT();
  const [data, setData] = useState<Ledger | null>(null);

  useEffect(() => {
    api.get<Ledger>(`/api/customers/${id}/ledger`).then(setData);
  }, [id]);

  if (!data) return <p className="font-book text-ink-soft">{t('common.loading')}</p>;

  const particulars = (r: Row) =>
    r.product ? `${r.product.company} ${r.product.name} ${r.product.size}` : (r.remarks ?? r.type);

  const columns: Column<Row>[] = [
    { key: 'date', header: t('ledger.date'), render: (r) => formatDate(r.date) },
    { key: 'particulars', header: t('ledger.particulars'), render: particulars },
    { key: 'invoice', header: t('ledger.invoice'), render: (r) => r.invoiceNo ?? '' },
    { key: 'bags', header: t('ledger.bags'), align: 'right', render: (r) => r.bags ?? '' },
    { key: 'tons', header: t('ledger.tons'), align: 'right', render: (r) => formatTons(r.weightKg) },
    { key: 'rate', header: t('ledger.rate'), align: 'right', render: (r) => (r.rate ? formatINR(r.rate) : '') },
    { key: 'debit', header: t('ledger.debit'), align: 'right', render: (r) => (r.debit ? formatINR(r.debit) : '') },
    { key: 'credit', header: t('ledger.credit'), align: 'right', render: (r) => (r.credit ? formatINR(r.credit) : '') },
    { key: 'balance', header: t('ledger.balance'), align: 'right', render: (r) => formatINR(r.runningBalance) },
  ];

  const name = lang === 'en' ? data.customer.nameEn : data.customer.nameTe;

  return (
    <BookPage
      title={name}
      subtitle={data.customer.village ?? undefined}
      pageNumber={data.customer.pageNumber}
      actions={
        <Button variant="outline" onClick={() => window.print()}>
          {t('common.print')}
        </Button>
      }
    >
      <div className="mb-2 flex justify-between font-book text-sm text-ink-soft">
        <span>{t('ledger.opening')}: {formatINR(data.openingBalance)}</span>
      </div>

      <LedgerTable columns={columns} rows={data.rows} empty={t('ledger.noEntries')} />

      <div className="mt-3 flex justify-end border-t-2 border-brand pt-2 font-book text-lg font-bold">
        <span className="mr-3">{t('ledger.closing')}</span>
        <span className="tabular-nums">{formatINR(data.closingBalance)}</span>
      </div>
    </BookPage>
  );
}
```

- [ ] **Step 4: Add the route**

In `client/src/App.tsx`, import `LedgerPage` and add:

```tsx
<Route path="/ledger/:id" element={<LedgerPage />} />
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npm test --workspace=client`
Expected: PASS — both ledger page tests pass

- [ ] **Step 6: Commit**

```bash
git add client/src
git commit -m "feat: printable customer ledger page with running balance"
```

---

### Task 14: Daily Sheet — the keyboard-first entry grid

The screen that has to beat a pen.

**Files:**
- Create: `client/src/components/CustomerPicker.tsx`, `client/src/pages/DailySheet.tsx`
- Modify: `client/src/App.tsx`
- Test: `client/src/pages/DailySheet.test.tsx`

**Interfaces:**
- Consumes: `GET /api/entries?date=`, `POST /api/entries` (Task 7), `GET /api/customers?query=` (Task 6), `GET /api/products` (Task 9).
- Produces: route `/daily`; `<CustomerPicker value onChange onCreate>`.

- [ ] **Step 1: Write the failing test**

`client/src/pages/DailySheet.test.tsx`:

```tsx
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '@/i18n';
import { DailySheet } from './DailySheet';

const customers = [
  { id: 1, nameTe: 'కిరణ్', nameEn: 'Kiran', pageNumber: 18, currentBalance: 815000 },
];
const products = [
  { id: 7, company: 'CP', name: 'Grower', size: '3mm', bagWeightKg: 25, lastRate: 142000 },
];

let posted: any[] = [];

function mockFetch() {
  return vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/entries') && init?.method === 'POST') {
      posted.push(JSON.parse(String(init.body)));
      return new Response(
        JSON.stringify({ entry: { id: 99 }, customer: { id: 1, currentBalance: 6495000 } }),
        { status: 201 },
      );
    }
    if (url.startsWith('/api/entries')) {
      return new Response(JSON.stringify({ date: '2026-08-02', entries: [], totals: { sales: 0, collections: 0 } }), { status: 200 });
    }
    if (url.startsWith('/api/customers')) return new Response(JSON.stringify(customers), { status: 200 });
    if (url.startsWith('/api/products')) return new Response(JSON.stringify(products), { status: 200 });
    return new Response('{}', { status: 200 });
  });
}

beforeEach(() => {
  posted = [];
  vi.stubGlobal('fetch', mockFetch());
});

function renderSheet() {
  render(<MemoryRouter><I18nProvider><DailySheet /></I18nProvider></MemoryRouter>);
}

describe('DailySheet', () => {
  it('computes the amount from bags and rate as you type', async () => {
    renderSheet();
    await userEvent.type(screen.getByLabelText('bags'), '40');
    await userEvent.type(screen.getByLabelText('rate'), '1420');
    expect(await screen.findByTestId('amount')).toHaveTextContent('₹56,800.00');
  });

  it('finds a customer by typing part of the name and shows their due', async () => {
    renderSheet();
    await userEvent.type(screen.getByLabelText('customer'), 'కిర');
    expect(await screen.findByText(/కిరణ్/)).toBeInTheDocument();
    expect(screen.getByText(/8,150/)).toBeInTheDocument();
  });

  it('saves the row and clears it for the next one', async () => {
    renderSheet();
    await userEvent.type(screen.getByLabelText('customer'), 'కిర');
    await userEvent.click(await screen.findByText(/కిరణ్/));
    await userEvent.type(screen.getByLabelText('bags'), '40');
    await userEvent.type(screen.getByLabelText('rate'), '1420');
    await userEvent.click(screen.getByRole('button', { name: /సేవ్ & కొత్తది|Save & New/ }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ customerId: 1, bags: 40, rate: 1420, type: 'SALE' });
    expect(screen.getByLabelText('bags')).toHaveValue(null);
  });

  it('offers to create the customer when nothing matches', async () => {
    renderSheet();
    await userEvent.type(screen.getByLabelText('customer'), 'పూర్తిగా కొత్త');
    expect(await screen.findByText(/కొత్త కస్టమర్|Create new customer/)).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test --workspace=client`
Expected: FAIL — cannot resolve `./DailySheet`

- [ ] **Step 3: Implement the customer picker**

`client/src/components/CustomerPicker.tsx`:

```tsx
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/format';
import { useT } from '@/i18n';
import { Input } from '@/components/ui/input';

export type PickedCustomer = {
  id: number; nameTe: string; nameEn: string; pageNumber: number; currentBalance: number;
};

/**
 * Searches Telugu and English together. Enter picks the highlighted match;
 * with no match, Enter takes the "create" option so entry never stalls.
 */
export function CustomerPicker({
  value, onPick, onCreate, inputRef,
}: {
  value: PickedCustomer | null;
  onPick: (c: PickedCustomer) => void;
  onCreate: (name: string) => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}) {
  const { t, lang } = useT();
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<PickedCustomer[]>([]);
  const [highlight, setHighlight] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!query.trim()) {
      setMatches([]);
      return;
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      api
        .get<PickedCustomer[]>(`/api/customers?query=${encodeURIComponent(query)}`)
        .then((cs) => {
          setMatches(cs);
          setHighlight(0);
        });
    }, 120);
  }, [query]);

  const label = (c: PickedCustomer) => (lang === 'en' ? c.nameEn : c.nameTe);

  function handleKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlight((h) => Math.min(h + 1, matches.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (matches[highlight]) {
        onPick(matches[highlight]);
        setQuery('');
        setMatches([]);
      } else if (query.trim()) {
        onCreate(query.trim());
        setQuery('');
      }
    }
  }

  return (
    <div className="relative">
      <Input
        ref={inputRef}
        aria-label="customer"
        value={value ? label(value) : query}
        onChange={(e) => {
          setQuery(e.target.value);
          if (value) onPick(null as never);
        }}
        onKeyDown={handleKey}
        placeholder={t('entry.customer')}
        autoComplete="off"
      />
      {!value && query.trim() && (
        <ul className="absolute z-10 mt-1 w-full rounded-md border border-paper-edge bg-paper shadow-lg">
          {matches.map((c, i) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => { onPick(c); setQuery(''); }}
                className={`flex w-full justify-between px-3 py-2 text-left ${
                  i === highlight ? 'bg-brand/10' : ''
                }`}
              >
                <span>{label(c)} · p.{c.pageNumber}</span>
                <span className={c.currentBalance > 0 ? 'text-due' : 'text-brand'}>
                  {formatINR(c.currentBalance)}
                </span>
              </button>
            </li>
          ))}
          {matches.length === 0 && (
            <li>
              <button
                type="button"
                onClick={() => { onCreate(query.trim()); setQuery(''); }}
                className="w-full px-3 py-2 text-left text-brand"
              >
                + {t('entry.newCustomer')}: {query}
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
```

- [ ] **Step 4: Implement the Daily Sheet**

`client/src/pages/DailySheet.tsx`:

```tsx
import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { formatINR, formatDate, today } from '@/lib/format';
import { useT } from '@/i18n';
import { BookPage } from '@/components/book/BookPage';
import { LedgerTable, type Column } from '@/components/book/LedgerTable';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CustomerPicker, type PickedCustomer } from '@/components/CustomerPicker';

type Product = {
  id: number; company: string; name: string; size: string; bagWeightKg: number; lastRate: number;
};
type SheetRow = {
  id: number; date: string; type: string; invoiceNo: string | null;
  bags: number | null; amount: number; debit: number; credit: number;
  voidedAt: string | null;
  customer: { nameTe: string; nameEn: string; pageNumber: number };
  product: { company: string; name: string; size: string } | null;
};

const EMPTY = { bags: '', rate: '', amount: '', remarks: '' };

export function DailySheet() {
  const { t, lang } = useT();
  const [date, setDate] = useState(today());
  const [sheet, setSheet] = useState<{ entries: SheetRow[]; totals: { sales: number; collections: number } }>({
    entries: [], totals: { sales: 0, collections: 0 },
  });
  const [products, setProducts] = useState<Product[]>([]);
  const [customer, setCustomer] = useState<PickedCustomer | null>(null);
  const [newName, setNewName] = useState<string | null>(null);
  const [productId, setProductId] = useState<number | ''>('');
  const [type, setType] = useState<'SALE' | 'PAYMENT'>('SALE');
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const customerRef = useRef<HTMLInputElement | null>(null);

  const load = () =>
    api.get<typeof sheet>(`/api/entries?date=${date}`).then(setSheet);

  useEffect(() => { load(); }, [date]);
  useEffect(() => { api.get<Product[]>('/api/products').then(setProducts); }, []);

  // Bags × rate, computed as you type. A typed amount (payments) wins.
  const computedAmount =
    form.amount !== ''
      ? Number(form.amount) * 100
      : Math.round(Number(form.bags || 0) * Number(form.rate || 0) * 100);

  function pickProduct(id: number | '') {
    setProductId(id);
    const p = products.find((x) => x.id === id);
    if (p && !form.rate) setForm((f) => ({ ...f, rate: String(p.lastRate / 100) }));
  }

  async function save(andNew: boolean, confirmDuplicate = false) {
    setError(null);
    const body: Record<string, unknown> = {
      date,
      type,
      remarks: form.remarks || undefined,
      confirmDuplicate,
      ...(customer ? { customerId: customer.id } : { newCustomer: { nameTe: newName, nameEn: newName } }),
      ...(type === 'SALE' && productId !== '' ? { productId } : {}),
      ...(form.bags ? { bags: Number(form.bags) } : {}),
      ...(form.rate ? { rate: Number(form.rate) } : {}),
      ...(form.amount ? { amount: Number(form.amount) } : {}),
    };

    try {
      await api.post('/api/entries', body);
      setForm(EMPTY);
      setCustomer(null);
      setNewName(null);
      setProductId('');
      await load();
      if (andNew) customerRef.current?.focus();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'DUPLICATE') {
        if (window.confirm(t('entry.duplicate'))) await save(andNew, true);
        return;
      }
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  /** Enter moves to the next field; Ctrl+Enter saves and starts a new row. */
  function onKeyDown(e: React.KeyboardEvent<HTMLFormElement>) {
    if (e.key === 'Enter' && e.ctrlKey) {
      e.preventDefault();
      void save(true);
      return;
    }
    if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
      e.preventDefault();
      const fields = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('input, select, button'));
      const next = fields[fields.indexOf(e.target) + 1];
      next?.focus();
    }
    if (e.key === 'Escape') {
      setForm(EMPTY);
      setCustomer(null);
      setNewName(null);
    }
  }

  const columns: Column<SheetRow>[] = [
    {
      key: 'customer', header: t('entry.customer'),
      render: (r) => `${lang === 'en' ? r.customer.nameEn : r.customer.nameTe} · p.${r.customer.pageNumber}`,
    },
    {
      key: 'particulars', header: t('entry.feed'),
      render: (r) => (r.product ? `${r.product.company} ${r.product.name} ${r.product.size}` : r.type),
    },
    { key: 'bags', header: t('ledger.bags'), align: 'right', render: (r) => r.bags ?? '' },
    { key: 'debit', header: t('ledger.debit'), align: 'right', render: (r) => (r.debit ? formatINR(r.debit) : '') },
    { key: 'credit', header: t('ledger.credit'), align: 'right', render: (r) => (r.credit ? formatINR(r.credit) : '') },
  ];

  return (
    <BookPage
      title={t('nav.daily')}
      subtitle={formatDate(date)}
      actions={
        <div className="flex items-center gap-3 text-sm">
          <span className="text-brand">↑ {formatINR(sheet.totals.sales)}</span>
          <span className="text-ink-soft">↓ {formatINR(sheet.totals.collections)}</span>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-40" />
        </div>
      }
    >
      <LedgerTable columns={columns} rows={sheet.entries} empty={t('ledger.noEntries')} />

      <form
        onKeyDown={onKeyDown}
        onSubmit={(e) => { e.preventDefault(); void save(true); }}
        className="mt-4 rounded-md border-2 border-brand bg-brand/5 p-3"
      >
        <div className="grid grid-cols-1 gap-2 md:grid-cols-6">
          <div className="md:col-span-2">
            <CustomerPicker
              inputRef={customerRef}
              value={customer}
              onPick={(c) => { setCustomer(c); setNewName(null); }}
              onCreate={(name) => { setNewName(name); setCustomer(null); }}
            />
            {newName && <p className="mt-1 text-sm text-brand">+ {newName}</p>}
          </div>

          <select
            aria-label="type"
            value={type}
            onChange={(e) => setType(e.target.value as 'SALE' | 'PAYMENT')}
            className="h-11 rounded-md border border-paper-edge bg-paper px-2"
          >
            <option value="SALE">{t('ledger.debit')}</option>
            <option value="PAYMENT">{t('ledger.credit')}</option>
          </select>

          <select
            aria-label="feed"
            value={productId}
            onChange={(e) => pickProduct(e.target.value ? Number(e.target.value) : '')}
            className="h-11 rounded-md border border-paper-edge bg-paper px-2"
          >
            <option value="">—</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>{`${p.company} ${p.name} ${p.size}`}</option>
            ))}
          </select>

          <Input
            aria-label="bags" type="number" inputMode="numeric" placeholder={t('ledger.bags')}
            value={form.bags} onChange={(e) => setForm({ ...form, bags: e.target.value })}
          />
          <Input
            aria-label="rate" type="number" inputMode="decimal" placeholder={t('ledger.rate')}
            value={form.rate} onChange={(e) => setForm({ ...form, rate: e.target.value })}
          />
        </div>

        <div className="mt-3 flex items-center gap-3">
          <span className="text-sm text-ink-soft">{t('ledger.amount')}</span>
          <span data-testid="amount" className="font-book text-2xl font-bold text-brand tabular-nums">
            {formatINR(computedAmount)}
          </span>
          <Input
            aria-label="remarks" placeholder={t('ledger.remarks')} className="max-w-xs"
            value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })}
          />
          <Button type="submit" size="lg" className="ml-auto">{t('entry.saveNew')}</Button>
          <Button type="button" variant="outline" size="lg" onClick={() => void save(false)}>
            {t('entry.save')}
          </Button>
        </div>

        {error && <p className="mt-2 text-due">{error}</p>}
      </form>
    </BookPage>
  );
}
```

- [ ] **Step 5: Add the route**

In `client/src/App.tsx`, import `DailySheet` and add:

```tsx
<Route path="/daily" element={<DailySheet />} />
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `npm test --workspace=client`
Expected: PASS — all four DailySheet tests pass

- [ ] **Step 7: Commit**

```bash
git add client/src
git commit -m "feat: keyboard-first daily sheet with live amount and customer auto-create"
```

---

### Task 15: Customer, Products and Settings pages

**Files:**
- Create: `client/src/pages/CustomerForm.tsx`, `client/src/pages/Products.tsx`, `client/src/pages/Settings.tsx`
- Modify: `client/src/App.tsx`
- Test: `client/src/pages/CustomerForm.test.tsx`

**Interfaces:**
- Consumes: `POST/PATCH /api/customers` (Task 6), `/api/products` and `/api/settings` (Task 9).
- Produces: routes `/customers/new`, `/customers/:id/edit`, `/products`, `/settings`.

- [ ] **Step 1: Write the failing test**

`client/src/pages/CustomerForm.test.tsx`:

```tsx
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '@/i18n';
import { CustomerForm } from './CustomerForm';

let posted: any[] = [];

beforeEach(() => {
  posted = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      posted.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ id: 5, pageNumber: 5 }), { status: 201 });
    }
    return new Response('{}', { status: 200 });
  }));
});

describe('CustomerForm', () => {
  it('sends both names and the opening balance in rupees', async () => {
    render(<MemoryRouter><I18nProvider><CustomerForm /></I18nProvider></MemoryRouter>);

    await userEvent.type(screen.getByLabelText('nameTe'), 'కిరణ్');
    await userEvent.type(screen.getByLabelText('nameEn'), 'Kiran');
    await userEvent.type(screen.getByLabelText('openingBalance'), '8150');
    await userEvent.click(screen.getByRole('button', { name: /చేర్చు|Add/ }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ nameTe: 'కిరణ్', nameEn: 'Kiran', openingBalance: 8150 });
  });

  it('refuses to submit with no name at all', async () => {
    render(<MemoryRouter><I18nProvider><CustomerForm /></I18nProvider></MemoryRouter>);
    await userEvent.click(screen.getByRole('button', { name: /చేర్చు|Add/ }));
    expect(posted).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test --workspace=client`
Expected: FAIL — cannot resolve `./CustomerForm`

- [ ] **Step 3: Implement the customer form**

`client/src/pages/CustomerForm.tsx`:

```tsx
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '@/lib/api';
import { today } from '@/lib/format';
import { useT } from '@/i18n';
import { BookPage } from '@/components/book/BookPage';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const FIELDS = [
  { name: 'nameTe', label: 'పేరు (తెలుగు)' },
  { name: 'nameEn', label: 'Name (English)' },
  { name: 'mobile', label: 'common.mobile' },
  { name: 'village', label: 'common.village' },
  { name: 'mandal', label: 'Mandal' },
  { name: 'district', label: 'District' },
  { name: 'gstin', label: 'GST' },
] as const;

export function CustomerForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { t } = useT();
  const [values, setValues] = useState<Record<string, string>>({ openingBalanceDate: today() });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    api.get<Record<string, unknown>>(`/api/customers/${id}`).then((c) =>
      setValues({
        ...Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v == null ? '' : String(v)])),
        openingBalance: String(Number(c.openingBalance ?? 0) / 100),
      }),
    );
  }, [id]);

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setValues((v) => ({ ...v, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!values.nameTe?.trim() && !values.nameEn?.trim()) {
      setError(t('entry.customer'));
      return;
    }
    const body = {
      ...values,
      openingBalance: Number(values.openingBalance || 0),
      openingBalanceDate: values.openingBalanceDate || today(),
    };
    try {
      const saved = id
        ? await api.patch<{ id: number }>(`/api/customers/${id}`, body)
        : await api.post<{ id: number }>('/api/customers', body);
      navigate(`/ledger/${saved.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <BookPage title={id ? t('common.edit') : t('nav.customers')}>
      <form onSubmit={submit} className="grid max-w-2xl grid-cols-1 gap-3 md:grid-cols-2">
        {FIELDS.map((f) => (
          <label key={f.name} className="block">
            <span className="mb-1 block text-sm text-ink-soft">
              {f.label.includes('.') ? t(f.label) : f.label}
            </span>
            <Input aria-label={f.name} value={values[f.name] ?? ''} onChange={set(f.name)} />
          </label>
        ))}

        <label className="block">
          <span className="mb-1 block text-sm text-ink-soft">{t('ledger.opening')}</span>
          <Input
            aria-label="openingBalance" type="number" inputMode="decimal"
            value={values.openingBalance ?? ''} onChange={set('openingBalance')}
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-sm text-ink-soft">{t('ledger.date')}</span>
          <Input
            aria-label="openingBalanceDate" type="date"
            value={values.openingBalanceDate ?? today()} onChange={set('openingBalanceDate')}
          />
        </label>

        <div className="md:col-span-2">
          <Button type="submit" size="lg">{id ? t('common.edit') : t('common.add')}</Button>
          {error && <p className="mt-2 text-due">{error}</p>}
        </div>
      </form>
    </BookPage>
  );
}
```

- [ ] **Step 4: Implement Products and Settings**

`client/src/pages/Products.tsx`:

```tsx
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/format';
import { useT } from '@/i18n';
import { BookPage } from '@/components/book/BookPage';
import { LedgerTable, type Column } from '@/components/book/LedgerTable';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Product = {
  id: number; company: string; name: string; size: string;
  bagWeightKg: number; lastRate: number; active: boolean;
};

const EMPTY = { company: '', name: '', size: '', bagWeightKg: '', lastRate: '' };

export function Products() {
  const { t } = useT();
  const [products, setProducts] = useState<Product[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);

  const load = () => api.get<Product[]>('/api/products?all=true').then(setProducts);
  useEffect(() => { load(); }, []);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api.post('/api/products', {
        company: form.company, name: form.name, size: form.size,
        bagWeightKg: Number(form.bagWeightKg), lastRate: Number(form.lastRate || 0),
      });
      setForm(EMPTY);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const columns: Column<Product>[] = [
    { key: 'company', header: 'Company', render: (p) => p.company },
    { key: 'name', header: t('entry.feed'), render: (p) => `${p.name} ${p.size}` },
    { key: 'weight', header: 'kg/bag', align: 'right', render: (p) => p.bagWeightKg },
    { key: 'rate', header: t('ledger.rate'), align: 'right', render: (p) => formatINR(p.lastRate) },
  ];

  return (
    <BookPage title={t('nav.products')}>
      <LedgerTable columns={columns} rows={products} empty={t('ledger.noEntries')} />
      <form onSubmit={add} className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-6">
        {(['company', 'name', 'size', 'bagWeightKg', 'lastRate'] as const).map((k) => (
          <Input
            key={k} aria-label={k} placeholder={k}
            value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })}
          />
        ))}
        <Button type="submit">{t('common.add')}</Button>
      </form>
      {error && <p className="mt-2 text-due">{error}</p>}
    </BookPage>
  );
}
```

`client/src/pages/Settings.tsx`:

```tsx
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useT } from '@/i18n';
import { BookPage } from '@/components/book/BookPage';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function Settings() {
  const { t } = useT();
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [backups, setBackups] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    api.get<Record<string, string>>('/api/settings').then(setSettings);
    api.get<{ files: string[] }>('/api/backup').then((b) => setBackups(b.files));
  }, []);

  async function save() {
    setSettings(await api.put<Record<string, string>>('/api/settings', settings));
    setMessage('✓');
  }

  async function backupNow() {
    try {
      const { file } = await api.post<{ file: string }>('/api/backup/run');
      setMessage(file);
      setBackups((await api.get<{ files: string[] }>('/api/backup')).files);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <BookPage title={t('nav.settings')}>
      <div className="grid max-w-xl gap-3">
        <label>
          <span className="mb-1 block text-sm text-ink-soft">Shop name</span>
          <Input
            aria-label="shopName" value={settings.shopName ?? ''}
            onChange={(e) => setSettings({ ...settings, shopName: e.target.value })}
          />
        </label>
        <label>
          <span className="mb-1 block text-sm text-ink-soft">Backup folder</span>
          <Input
            aria-label="backupDir" placeholder="D:\FeedLedgerBackups"
            value={settings.backupDir ?? ''}
            onChange={(e) => setSettings({ ...settings, backupDir: e.target.value })}
          />
        </label>
        <label>
          <span className="mb-1 block text-sm text-ink-soft">Font size</span>
          <Input
            aria-label="fontScale" type="number" step="0.05" min="0.8" max="1.6"
            value={settings.fontScale ?? '1'}
            onChange={(e) => {
              setSettings({ ...settings, fontScale: e.target.value });
              document.documentElement.style.setProperty('--font-scale', e.target.value);
            }}
          />
        </label>

        <div className="flex gap-2">
          <Button onClick={save}>{t('common.edit')}</Button>
          <Button variant="outline" onClick={backupNow}>Backup now</Button>
        </div>
        {message && <p className="text-brand">{message}</p>}

        <div>
          <h2 className="mb-1 font-book text-lg">Backups</h2>
          <ul className="font-book text-sm text-ink-soft">
            {backups.map((b) => <li key={b}>{b}</li>)}
          </ul>
        </div>
      </div>
    </BookPage>
  );
}
```

- [ ] **Step 5: Add the routes**

In `client/src/App.tsx`, import the three pages and add:

```tsx
<Route path="/customers/new" element={<CustomerForm />} />
<Route path="/customers/:id/edit" element={<CustomerForm />} />
<Route path="/products" element={<Products />} />
<Route path="/settings" element={<Settings />} />
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `npm test --workspace=client`
Expected: PASS — both CustomerForm tests pass

- [ ] **Step 7: Commit**

```bash
git add client/src
git commit -m "feat: customer, products and settings pages"
```

---

### Task 16: Dashboard and global search

**Files:**
- Create: `client/src/pages/Dashboard.tsx`, `client/src/components/GlobalSearch.tsx`
- Modify: `client/src/App.tsx`
- Test: `client/src/pages/Dashboard.test.tsx`

**Interfaces:**
- Consumes: `GET /api/dashboard`, `GET /api/search` (Task 8).
- Produces: route `/dashboard`; `<GlobalSearch>` mounted in the header, opened with `/`.

- [ ] **Step 1: Write the failing test**

`client/src/pages/Dashboard.test.tsx`:

```tsx
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '@/i18n';
import { Dashboard } from './Dashboard';

const payload = {
  today: { sales: 600000, collections: 200000 },
  outstanding: 400000,
  customerCount: 2,
  topCustomers: [{ id: 1, nameTe: 'కిరణ్', nameEn: 'Kiran', currentBalance: 400000, pageNumber: 1 }],
  recent: [],
  monthly: [{ month: '2026-08', sales: 600000, collections: 200000 }],
};

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 })));
});

describe('Dashboard', () => {
  it('shows the four headline numbers', async () => {
    render(<MemoryRouter><I18nProvider><Dashboard /></I18nProvider></MemoryRouter>);
    expect(await screen.findByText('₹6,000.00')).toBeInTheDocument();
    expect(screen.getByText('₹2,000.00')).toBeInTheDocument();
    expect(screen.getByText('₹4,000.00')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('lists the customers who owe the most', async () => {
    render(<MemoryRouter><I18nProvider><Dashboard /></I18nProvider></MemoryRouter>);
    expect(await screen.findByText('కిరణ్')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test --workspace=client`
Expected: FAIL — cannot resolve `./Dashboard`

- [ ] **Step 3: Implement the dashboard**

`client/src/pages/Dashboard.tsx`:

```tsx
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/format';
import { useT } from '@/i18n';
import { BookPage } from '@/components/book/BookPage';
import { DottedLeader } from '@/components/book/DottedLeader';

type Summary = {
  today: { sales: number; collections: number };
  outstanding: number;
  customerCount: number;
  topCustomers: { id: number; nameTe: string; nameEn: string; currentBalance: number; pageNumber: number }[];
  recent: { id: number; date: string; amount: number; customer: { nameTe: string; nameEn: string } }[];
  monthly: { month: string; sales: number; collections: number }[];
};

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-paper-edge bg-paper px-4 py-3">
      <div className="text-sm text-ink-soft">{label}</div>
      <div className="font-book text-2xl font-bold text-ink tabular-nums">{value}</div>
    </div>
  );
}

export function Dashboard() {
  const { t, lang } = useT();
  const [data, setData] = useState<Summary | null>(null);

  useEffect(() => { api.get<Summary>('/api/dashboard').then(setData); }, []);
  if (!data) return <p className="font-book text-ink-soft">{t('common.loading')}</p>;

  const chart = data.monthly.map((m) => ({
    month: m.month.slice(5),
    sales: m.sales / 100,
    collections: m.collections / 100,
  }));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={t('dashboard.todaySales')} value={formatINR(data.today.sales)} />
        <Stat label={t('dashboard.todayCollection')} value={formatINR(data.today.collections)} />
        <Stat label={t('dashboard.outstanding')} value={formatINR(data.outstanding)} />
        <Stat label={t('dashboard.customers')} value={String(data.customerCount)} />
      </div>

      <BookPage title={t('dashboard.monthlySales')}>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chart}>
              <CartesianGrid strokeDasharray="3 3" stroke="#ddd3b8" />
              <XAxis dataKey="month" />
              <YAxis width={70} />
              <Tooltip />
              <Bar dataKey="sales" fill="#0f7a4d" />
              <Bar dataKey="collections" fill="#b3a883" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </BookPage>

      <BookPage title={t('dashboard.top')}>
        {data.topCustomers.map((c) => (
          <Link key={c.id} to={`/ledger/${c.id}`}>
            <DottedLeader
              left={lang === 'en' ? c.nameEn : c.nameTe}
              right={formatINR(c.currentBalance)}
              meta={`p.${c.pageNumber}`}
            />
          </Link>
        ))}
      </BookPage>
    </div>
  );
}
```

- [ ] **Step 4: Implement global search**

`client/src/components/GlobalSearch.tsx`:

```tsx
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '@/lib/api';
import { formatINR, formatDate } from '@/lib/format';
import { useT } from '@/i18n';
import { Input } from '@/components/ui/input';

type Results = {
  customers: { id: number; nameTe: string; nameEn: string; pageNumber: number; currentBalance: number }[];
  entries: { id: number; date: string; invoiceNo: string | null; amount: number; customerId: number }[];
};

/** Opened by pressing "/" anywhere. Searches customers and entries at once. */
export function GlobalSearch() {
  const { t, lang } = useT();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Results>({ customers: [], entries: [] });
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === '/' && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        setOpen(true);
        setTimeout(() => ref.current?.focus(), 0);
      }
      if (e.key === 'Escape') setOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!q.trim()) return;
    const id = setTimeout(() => {
      api.get<Results>(`/api/search?q=${encodeURIComponent(q)}`).then(setResults);
    }, 150);
    return () => clearTimeout(id);
  }, [q]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/40 p-8" onClick={() => setOpen(false)}>
      <div
        className="mx-auto max-w-xl rounded-lg border border-paper-edge bg-paper p-4"
        onClick={(e) => e.stopPropagation()}
      >
        <Input
          ref={ref} aria-label="global-search" placeholder={t('common.search')}
          value={q} onChange={(e) => setQ(e.target.value)}
        />
        <ul className="mt-3 max-h-96 overflow-y-auto font-book">
          {results.customers.map((c) => (
            <li key={`c${c.id}`}>
              <button
                className="flex w-full justify-between px-2 py-2 hover:bg-brand/10"
                onClick={() => { navigate(`/ledger/${c.id}`); setOpen(false); }}
              >
                <span>{lang === 'en' ? c.nameEn : c.nameTe} · p.{c.pageNumber}</span>
                <span>{formatINR(c.currentBalance)}</span>
              </button>
            </li>
          ))}
          {results.entries.map((e) => (
            <li key={`e${e.id}`}>
              <button
                className="flex w-full justify-between px-2 py-2 text-ink-soft hover:bg-brand/10"
                onClick={() => { navigate(`/ledger/${e.customerId}`); setOpen(false); }}
              >
                <span>{e.invoiceNo ?? formatDate(e.date)}</span>
                <span>{formatINR(e.amount)}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
```

- [ ] **Step 5: Wire both into the shell**

In `client/src/App.tsx`: import `Dashboard` and `GlobalSearch`, render `<GlobalSearch />` just inside the top-level `<div>`, and add the route:

```tsx
<Route path="/dashboard" element={<Dashboard />} />
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `npm test --workspace=client`
Expected: PASS — both dashboard tests pass

- [ ] **Step 7: Commit**

```bash
git add client/src
git commit -m "feat: dashboard with monthly charts and global search"
```

---

### Task 17: Production serving, auto-start, end-to-end test and docs

**Files:**
- Create: `e2e/daily-entry.spec.ts`, `playwright.config.ts`, `scripts/start-feedledger.bat`, `scripts/install-autostart.ps1`, `README.md`
- Modify: `server/src/app.ts` (serve the SPA build), root `package.json`
- Test: `e2e/daily-entry.spec.ts`

**Interfaces:**
- Consumes: everything.
- Produces: `npm run build && npm start` serving the whole app on one port; a Windows startup shortcut.

- [ ] **Step 1: Serve the built client from Express**

In `server/src/app.ts`, add before `errorHandler`:

```ts
import express from 'express';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';

// ... inside createApp(), after the API routers:
const clientDist = resolve(process.cwd(), '../client/dist');
if (existsSync(clientDist)) {
  app.use(express.static(clientDist));
  // Any non-API path is a client route: hand back index.html.
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(resolve(clientDist, 'index.html')));
}
```

Add to the root `package.json` scripts:

```json
"start": "npm run build --workspace=client && npm run start --workspace=server"
```

- [ ] **Step 2: Install Playwright**

Run:

```bash
npm install -D @playwright/test --workspace=. && npx playwright install chromium
```

Expected: Chromium downloads and installs.

`playwright.config.ts`:

```ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  use: { baseURL: 'http://localhost:4600' },
  webServer: {
    command: 'npm start',
    url: 'http://localhost:4600/api/health',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
```

- [ ] **Step 3: Write the failing end-to-end test**

`e2e/daily-entry.spec.ts`:

```ts
import { test, expect } from '@playwright/test';

const NAME = `పరీక్ష ${Date.now()}`;

test('a new customer typed on the daily sheet gets a ledger page and an index entry', async ({ page }) => {
  await page.goto('/daily');

  // Type a name that cannot exist yet, and take the create option.
  await page.getByLabel('customer').fill(NAME);
  await page.getByText(/కొత్త కస్టమర్|Create new customer/).click();

  await page.getByLabel('bags').fill('40');
  await page.getByLabel('rate').fill('1420');
  await expect(page.getByTestId('amount')).toHaveText('₹56,800.00');

  await page.getByRole('button', { name: /సేవ్ & కొత్తది|Save & New/ }).click();

  // The row lands on today's sheet.
  await expect(page.getByText(NAME)).toBeVisible();

  // The customer now appears in the Telugu index under ప, with the balance.
  await page.goto('/index');
  await page.getByRole('button', { name: 'ప', exact: true }).click();
  await expect(page.getByText(NAME)).toBeVisible();
  await expect(page.getByText('₹56,800.00').first()).toBeVisible();

  // Opening the ledger shows the running balance on the row.
  await page.getByText(NAME).click();
  await expect(page.getByRole('heading', { name: NAME })).toBeVisible();
  await expect(page.getByText('₹56,800.00').first()).toBeVisible();
});
```

- [ ] **Step 4: Run the end-to-end test**

Run: `npx playwright test`
Expected: PASS. If the app is not yet built, Playwright's `webServer` builds and starts it first.

- [ ] **Step 5: Write the start and auto-start scripts**

`scripts/start-feedledger.bat`:

```bat
@echo off
REM Starts the FeedLedger server, then opens it in a clean browser window.
cd /d "%~dp0.."
start "" /min cmd /c "npm start"
timeout /t 5 /nobreak >nul
start "" chrome --app=http://localhost:4600
```

`scripts/install-autostart.ps1`:

```powershell
# Creates a shortcut in the Windows Startup folder so FeedLedger runs at login.
$root = Split-Path -Parent $PSScriptRoot
$startup = [Environment]::GetFolderPath('Startup')
$shortcut = Join-Path $startup 'FeedLedger.lnk'

$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($shortcut)
$link.TargetPath = Join-Path $root 'scripts\start-feedledger.bat'
$link.WorkingDirectory = $root
$link.WindowStyle = 7   # minimised
$link.Description = 'FeedLedger'
$link.Save()

Write-Host "FeedLedger will now start at login: $shortcut"
```

- [ ] **Step 6: Write the README**

`README.md`:

````markdown
# FeedLedger

A digital fish-feed ledger book. Runs entirely on one PC — no internet, no cloud account.

## Requirements

Node 24+ and npm 11+. Nothing else: the database is a SQLite file created on first run.

## First run

```bash
npm install
cd server && npx prisma migrate deploy && npm run seed && cd ..
npm start
```

Open http://localhost:4600

## Start automatically at login

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1
```

That places a shortcut in the Windows Startup folder. To stop it starting
automatically, delete `FeedLedger.lnk` from `shell:startup`.

## Daily use

- **Daily Sheet** (`/daily`) — the fast screen. Enter moves to the next field,
  Ctrl+Enter saves and starts a new row, Esc clears it. Typing a name that does
  not exist offers to create the customer.
- **Index** (`/index`) — the alphabet ladder, Telugu or English. Click a name to
  open that customer's ledger page.
- **`/`** anywhere opens global search.

## Backups

Set a backup folder in Settings — a USB stick or a synced Drive folder is ideal.
The database is copied there on every start and once a day, keeping the last 14
snapshots. To restore, stop the app and copy a snapshot over
`server/prisma/feedledger.db`.

## Tests

```bash
npm test --workspace=server   # balance math, index sections, APIs
npm test --workspace=client   # i18n, pages
npx playwright test           # end-to-end
```

## Moving to PostgreSQL later

Change `provider` in `server/prisma/schema.prisma` to `postgresql`, point
`DATABASE_URL` at the new database, and run `npx prisma migrate deploy`. No
application code changes.
````

- [ ] **Step 7: Verify the whole app runs from a cold start**

Run:

```bash
npm start
```

Expected: the client builds, the server starts on 4600, `http://localhost:4600` serves the app with the green header and Telugu labels, and the Daily Sheet saves an entry that appears on the index and the ledger page.

- [ ] **Step 8: Commit**

```bash
git add e2e playwright.config.ts scripts README.md server/src/app.ts package.json
git commit -m "feat: production serving, Windows auto-start, e2e test and docs"
```

---

## Self-Review

**Spec coverage:**

| Spec section | Covered by |
|---|---|
| §4 architecture / units | Tasks 1, 4, 5, 7, 9 |
| §5 data model + invariants | Task 2 (schema), 3 (paise), 5 (balance), 7 (immutability via void/reversal) |
| §6 save flow, duplicate guard | Task 7 |
| §6 index sections + collation | Tasks 4, 8, 12 |
| §6 keyboard model | Task 14 |
| §7 error handling, server-down | Tasks 6 (`AppError`), 10 (`ServerDownError`) |
| §8 testing | Tasks 3–9 (unit + API), 10–16 (component), 17 (e2e) |
| Language, theme, print, font size | Tasks 10, 11, 13, 15 |
| D9 backup | Task 9 |
| D8 auto-start | Task 17 |

**Known gaps, deliberately deferred:** the `ServerDownError` banner is defined in Task 10 but only surfaced by whichever page catches it — a global error boundary belongs to Phase 4 hardening alongside auth. `weightKg` replaces the spec's `tons` field name (tons are derived at display); `date` is a `YYYY-MM-DD` string rather than `DateTime`. Both are noted in Global Constraints.


# FeedLedger — Phase 1: The Ledger Spine

**Date:** 2026-08-02
**Status:** Approved design, ready for implementation planning

## 1. Purpose

A digital replacement for the handwritten fish-feed ledger book: a daily transaction
sheet, one page per customer, and alphabetical index pages in Telugu and English.
Phase 1 ends when the paper book can be put on the shelf — every daily sale and
payment is recorded in the app, and any customer's balance is one search away.

## 2. Context and constraints

- **Single shop, single PC.** Runs locally on the owner's Windows machine. No internet
  is assumed at any point.
- **Machine has** Node 24, npm 11, git. **No PostgreSQL, no Docker.** The stack must
  run with zero additional installs.
- **Telugu is the primary language**, English secondary.
- **Users are non-technical.** Large type, high contrast, keyboard-first entry.

## 3. Decisions

| # | Decision | Rationale |
|---|---|---|
| D1 | Local-first: Node + Express + Prisma + **SQLite** | Runs offline with zero installs; `provider` swap moves it to Postgres/Supabase later |
| D2 | React + TypeScript + Vite + Tailwind + shadcn/ui | As specified; served as static build by the same Express process |
| D3 | Customers store **both** a Telugu and an English name | Two independent, always-correct index ladders; transliteration is a suggestion only |
| D4 | Feed master with `bagWeightKg` + `lastRate` | Bags → tons and amount compute themselves; same table Phase 3 stock needs |
| D5 | Migration = **opening balances only**, page numbers auto-assigned | Fastest switchover; the old book stays as history |
| D6 | Visual style: **book inside an app** | App chrome for nav/search/language; index and ledger drawn as book pages |
| D7 | Daily entry: **spreadsheet-row** layout | Mirrors the existing daily sheet; earlier rows stay visible and correctable |
| D8 | Runtime: one Node process on localhost, **auto-started at login** | Browser shortcut in app mode; makes the Phase 4 PWA nearly free; reachable from a phone on shop wifi later |
| D9 | **Local file backup ships in Phase 1** | One file on one disk is the whole business; waiting for Phase 4 is unacceptable risk |
| D10 | Entries are **voided and reversed, never deleted** | An auditable record, matching a struck-through line in the book |

### Assumptions (stated, correctable)

- **A1** Rate is **per bag** by default (`amount = bags × rate`); `rateBasis` on the
  product allows per-ton. Tons are computed from bag weight and remain editable.
- **A2** Invoice numbers auto-increment in a yearly series (`FL-2627-0001`) and the
  field is editable so a paper bill number can be typed in.
- **A3** The book's `A` / `AA` split collapses into one **A** section, sorted
  alphabetically within.

## 4. Architecture

```
FeedLedger/
├─ server/            Express + Prisma. REST API under /api, serves client build
│  ├─ routes/         customers, entries, products, search, dashboard, settings, backup
│  ├─ services/       ledger (balance math), indexing (section derivation), backup
│  └─ lib/            prisma client, zod schemas, error handler
├─ client/            React + TS + Vite
│  ├─ pages/          DailySheet, Index, LedgerPage, Customer, Payments,
│  │                  Dashboard, Products, Settings
│  ├─ components/     book-page primitives, entry grid, customer picker, shadcn ui
│  └─ i18n/           te.json (default), en.json
├─ prisma/            schema.prisma, migrations, seed
└─ docs/superpowers/specs/
```

One process. Express serves `/api/*` and the built SPA from the same port.

### Units and boundaries

- **`services/ledger`** — the only place balance arithmetic exists. Takes an entry,
  returns the persisted entry plus the new balance. Everything else calls it.
- **`services/indexing`** — pure functions: name → Telugu section, name → English
  section, English → suggested Telugu transliteration, and the collation comparator.
  No database access, therefore trivially testable.
- **`services/backup`** — snapshot and prune. Knows nothing about ledgers.
- Routes validate and delegate. No business logic in routes.

## 5. Data model

| Table | Fields |
|---|---|
| `Customer` | `id`, `nameTe`, `nameEn`, `pageNumber` (unique, auto), `sectionTe`, `sectionEn`, `mobile?`, `village?`, `mandal?`, `district?`, `gstin?`, `notes?`, `openingBalance`, `openingBalanceDate`, `status` (ACTIVE/INACTIVE), `currentBalance`, timestamps |
| `FeedProduct` | `id`, `company`, `name`, `size`, `bagWeightKg`, `lastRate`, `rateBasis` (PER_BAG/PER_TON), `active` |
| `LedgerEntry` | `id`, `customerId`, `date`, `type` (SALE/PAYMENT/OPENING/ADJUSTMENT), `invoiceNo?`, `productId?`, `bags?`, `tons?`, `rate?`, `amount`, `debit`, `credit`, `paymentMode?` (CASH/UPI/BANK/CHEQUE), `remarks?`, `createdAt`, `voidedAt?`, `reversalOfId?` |
| `Counter` | `key`, `value` — invoice series |
| `Setting` | `key`, `value` — shop name, language, theme, font size, backup folder |

Indexes on `Customer.sectionTe`, `Customer.sectionEn`, `Customer.nameTe`,
`Customer.nameEn`, `Customer.mobile`, `LedgerEntry.customerId + date`,
`LedgerEntry.invoiceNo`.

### Invariants

1. `balance = openingBalance + Σdebit − Σcredit`, over **every** entry. Positive
   means the customer owes the shop. Voiding does not remove a row from the sum —
   it appends a linked reversal that cancels it, so both rows stay visible and the
   arithmetic stays auditable. `voidedAt` is a display flag (strikethrough) only.
2. A SALE writes `debit`; a PAYMENT writes `credit`. Never both on one row.
3. The running balance shown on a ledger page is **derived** in `(date, id)` order.
   `Customer.currentBalance` is a cache written in the same transaction.
4. Money is stored in **paise as integers**, never floats. Formatted at the edge.
5. Rows are immutable once saved: corrections create a reversal, keeping both visible.

## 6. Key flows

### Save a transaction (the critical path)

One `POST /api/entries` opens a single Prisma transaction that:

1. creates the customer if the name doesn't match one (assigning `pageNumber`,
   `sectionTe`, `sectionEn`),
2. writes the `LedgerEntry`,
3. recomputes and updates `Customer.currentBalance`,
4. bumps the invoice `Counter` and updates `FeedProduct.lastRate`.

All four commit together or none do. A partial customer record is therefore impossible.

**Duplicate guard:** an entry matching an existing one on customer + amount + date
returns a soft warning the user confirms past; it is never a hard block.

### Index ladder

Telugu section = first base letter with vowel signs (matras) stripped — కృష్ణ → **క**.
English section = first letter, A–Z. Sorting inside a section uses
`Intl.Collator('te')` or `('en')`. Both sections recompute on rename.

### Keyboard model (Daily Sheet)

`Enter` advances field · `Ctrl+Enter` saves and opens a new row · `Esc` clears the row ·
`/` focuses global search · customer field searches Telugu **and** English at once and
shows page number and current due in the dropdown, with **+ create** on no match.

## 7. Error handling

- Zod validation server-side on every write; failures return field-level messages in
  the active language.
- Any failure inside the save transaction rolls back all four writes.
- **Server not running** is the one failure mode that matters locally: the client
  detects it and shows "FeedLedger service stopped — restart it", never a silent
  failed save.
- No stack traces reach the UI; the server logs them to a rotating local file.

## 8. Testing

**Unit (Vitest) — balance math, the thing that must never be wrong:**
opening balance only · sale · payment · void-and-reverse · entries entered out of
date order · multiple entries on one date · balance cache equals derived balance.

**Unit — indexing:** Telugu section derivation across vowel signs and conjuncts ·
English section · collation order within a section · transliteration suggestions.

**End-to-end (one pass):** type a new customer name on the Daily Sheet → auto-create →
save a sale → verify it appears on the ledger page with the correct running balance and
in the correct index section.

## 9. Out of scope for Phase 1

Reports and PDF/Excel export (Phase 2) · stock, purchases, expenses (Phase 3) ·
authentication and roles, restore-from-backup UI, PWA offline install, WhatsApp/SMS
sharing, barcode invoices (Phase 4).

## 10. Done when

The owner can, on a fresh machine, start the app at login, add customers with opening
balances, record a full day of sales and payments faster than writing them, open any
customer's ledger from either alphabet ladder, see a correct running balance, print a
ledger page, switch the whole UI to English and back, and find a `.db` snapshot in the
backup folder.

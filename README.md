# FeedLedger

A digital fish-feed ledger book. Runs entirely on one PC — no internet, no cloud account.

## Requirements

Node 24+ and npm 11+. Nothing else: the database is a SQLite file created on first run.

## First run

```bash
npm install
cd server && npx prisma migrate deploy && npm run seed && cd ..
npm run build
npm start
```

Open http://localhost:4600

`npm start` never rebuilds the client itself — it only applies any pending database
migrations and serves the client that is already sitting in `client/dist`. If that
build is missing (e.g. right after a fresh clone with `npm run build` skipped), the
server refuses to start and tells you to run it, rather than serving a blank page.

## After an update

Pull the new code, then rebuild before restarting, so the shopkeeper never sees a
stale UI or (if a migration shipped) a server running against an out-of-date schema:

```bash
npm run build
```

The next `npm start` (including the auto-started one at the next login) applies any
new migration automatically before serving.

## Network access

By default the server only listens on `127.0.0.1` (loopback) — nothing else on the
shop's wifi can reach it, which matters because Phase 1 has no authentication yet.
To open it up deliberately later (e.g. once Phase 4 adds auth), set `HOST` before
starting, for example `HOST=0.0.0.0`. The port defaults to `4600` and is likewise
overridable via `PORT`.

## Start automatically at login

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1
```

That places a shortcut in the Windows Startup folder pointing at
`scripts\start-feedledger.bat`, which runs `npm start` (migrations, then serving) and
waits for the server to actually answer its health check before opening a browser
window — not a fixed sleep, so it works whether the PC is fast or a cold, slow boot.
To stop it starting automatically, delete `FeedLedger.lnk` from `shell:startup`.
Running the install command again is safe — it always updates the same shortcut
rather than creating a second one.

## Daily use

- **Daily Sheet** (`/daily`) — the fast screen, in two halves you switch between at
  the top: **Sales Payment** (what you sell to customers) and **Purchase Payment**
  (what you buy from suppliers). Enter moves to the next field, Ctrl+Enter saves and
  starts a new row, Esc clears it. Typing a name that does not exist offers to create
  the customer — or, on the purchase side, the supplier.
- **Index** (`/index`) — the alphabet ladder, Telugu or English. Click a name to
  open that customer's ledger page.
- **Feeds** (`/products`) — the feed master: what each product is, its bag weight,
  unit, product code and stock levels.
- **Suppliers** (`/suppliers`) — the mills and dealers you buy from, and what the
  shop still owes each of them.
- **Purchase Report** (`/reports/purchases`) — what was bought over a period,
  grouped by feed. Defaults to the current month.
- **`/`** anywhere opens global search.

## Pricing: there is no automatic price

This is a rule, not a preference, and the code enforces it in both directions:

- The **feed master holds no sale price**. It describes the product; it has no price
  column at all, and nothing can create one.
- **Every sale's rate is typed by hand.** Picking a feed does not prefill a rate.
  Selling the same feed to the same customer at ₹2,450 today and ₹2,520 tomorrow
  stores both rates independently, on their own ledger rows.
- **Nothing ever rewrites a rate already recorded.** A customer's statement always
  shows the rate that was actually charged on that row.

Purchase rates work the same way: the rate paid on a delivery lives on that purchase
entry and is never copied onto the feed master.

## Purchases, suppliers and stock

Saving a **purchase** posts to the supplier's ledger, raises the feed's stock by the
bags delivered, and feeds the purchase report. Saving a **payment to a supplier**
settles what is owed and deliberately moves no stock.

Supplier balances run the opposite way to customers': a positive supplier balance
means the *shop owes the mill*, whereas a positive customer balance means the
customer owes the shop.

Stock also comes **down** when a sale records bags — otherwise the figure would only
ever climb and the minimum-stock warning could never fire. Voiding either kind of
entry puts the stock back. Stock is allowed to go negative: a shopkeeper who records
a sale before the purchase that supplied it should see a figure to correct, not have
the entry refused mid-row.

A feed is flagged for reorder when its stock is at or below its minimum. A minimum of
`0` means no reorder level has been set, and is never flagged.

## Backups

Set a backup folder in Settings — a USB stick or a synced Drive folder is ideal.
The database is copied there on every start and once a day. Retention keeps every
snapshot from the last 14 *calendar days* (not the last 14 *files*): a power-cut day
with a dozen restarts can never evict an older day's history, since which days
survive depends only on how far back they are from today, never on how many
snapshots any single day produced. To restore, stop the app and copy a snapshot over
`server/prisma/feedledger.db`.

The outcome of the last backup attempt (when, and whether it succeeded) is recorded
and returned from `GET /api/backup` as `lastBackupAt` / `lastBackupStatus` /
`lastBackupError`, so a stale or silently-failing backup (USB unplugged, disk full)
no longer disappears into a minimized console window nobody reads. The client does
not yet surface this on the Settings screen — a future change should read those
three fields alongside the existing `files` list and warn the shopkeeper when
`lastBackupStatus` is `"failed"`, or when `lastBackupAt` is suspiciously old.

## Tests

```bash
npm test               # server + client, from the repo root
npm run typecheck      # tsc --noEmit for both workspaces
npm test --workspace=server   # balance math, index sections, purchases, APIs
npm test --workspace=client   # i18n, pages
npx playwright test           # end-to-end
```

## Moving to PostgreSQL later

Change `provider` in `server/prisma/schema.prisma` to `postgresql`, point
`DATABASE_URL` at the new database, and run `npx prisma migrate deploy`. No
application code changes.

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

import express from 'express';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { healthRouter } from './routes/health.js';
import { customersRouter } from './routes/customers.js';
import { entriesRouter } from './routes/entries.js';
import { ledgerRouter } from './routes/ledger.js';
import { indexRouter } from './routes/indexLadder.js';
import { searchRouter } from './routes/search.js';
import { dashboardRouter } from './routes/dashboard.js';
import { productsRouter } from './routes/products.js';
import { settingsRouter } from './routes/settings.js';
import { backupRouter } from './routes/backup.js';
import { errorHandler } from './lib/errors.js';

export function createApp() {
  const app = express();
  app.use(express.json());
  app.use('/api', healthRouter);
  app.use('/api', customersRouter);
  app.use('/api', entriesRouter);
  app.use('/api', ledgerRouter);
  app.use('/api', indexRouter);
  app.use('/api', searchRouter);
  app.use('/api', dashboardRouter);
  app.use('/api', productsRouter);
  app.use('/api', settingsRouter);
  app.use('/api', backupRouter);

  // Serve the built client (npm workspaces run this process with cwd = server/,
  // so the build one level up is at ../client/dist). Only wired up when that
  // build actually exists -- `npm run dev` has no client/dist and must keep
  // working exactly as before, API-only.
  const clientDist = resolve(process.cwd(), '../client/dist');
  if (existsSync(clientDist)) {
    app.use(express.static(clientDist));
    // Any non-API path is a client route: hand back index.html so the SPA's
    // router takes over. Express 5 rejects bare `*`/`(.*)` string patterns from
    // path-to-regexp v6 (they throw at startup), so this uses a real RegExp
    // route instead, which express 5 still accepts unmodified.
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(resolve(clientDist, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}

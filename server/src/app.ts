import express from 'express';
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
  app.use(errorHandler);
  return app;
}

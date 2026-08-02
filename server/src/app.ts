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

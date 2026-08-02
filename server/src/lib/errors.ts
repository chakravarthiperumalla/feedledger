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

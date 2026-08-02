import type { ZodType } from 'zod';
import { AppError } from './errors.js';

/**
 * Parse a request body, turning a Zod failure into a 400 with field messages.
 * Typed as ZodType<T, any, any> (not the ZodSchema<T> alias) so the Output type
 * parameter is inferred correctly even for schemas built with .refine()/.default(),
 * whose Input type differs from their Output type.
 */
export function parseBody<T>(schema: ZodType<T, any, any>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    const message = result.error.issues
      .map((i) => `${i.path.join('.') || 'body'}: ${i.message}`)
      .join('; ');
    throw new AppError(400, message, 'VALIDATION');
  }
  return result.data;
}

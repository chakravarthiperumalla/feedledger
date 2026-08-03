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

/** Only a positive whole number written in plain decimal form: digits 0-9, no leading
 * zero (other than the single digit "0" itself, which this still rejects since ids are
 * never 0), no sign, no decimal point, no exponent, no surrounding whitespace. */
const POSITIVE_INTEGER = /^[1-9]\d*$/;

/**
 * Parse a route :id param, rejecting anything that is not a positive integer in plain
 * decimal form -- used by every route that takes an :id, so this is the one place that
 * decides what counts as a valid id.
 *
 * `Number.isInteger(Number(raw))` (the old, duplicated check in four route files) is not
 * enough: `Number('')` and `Number(' ')` both coerce to 0, which is an integer, so both
 * slipped through; `Number('1e3')` coerces to 1000, so scientific notation silently
 * resolved to a different id than the one written in the URL; and it placed no floor at
 * zero, so a negative id like '-1' had to be caught by accident elsewhere (it wasn't).
 * Testing the raw string against a strict decimal-integer pattern first closes all of
 * those holes in one place instead of four slightly-different ones.
 *
 * `label` becomes the leading word of the 400 message (e.g. "Customer", "Entry",
 * "Product") so each route keeps its own existing wording.
 */
export function parseId(raw: string, label: string): number {
  if (!POSITIVE_INTEGER.test(raw)) {
    throw new AppError(400, `${label} id must be a number`, 'VALIDATION');
  }
  return Number(raw);
}

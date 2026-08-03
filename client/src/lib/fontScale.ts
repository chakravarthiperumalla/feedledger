/** Shared with the <input type="number" min max> in Settings -- the clamp range
 *  must never drift from what that control itself advertises. */
export const MIN_FONT_SCALE = 0.8;
export const MAX_FONT_SCALE = 1.6;

/**
 * Clamp to the range the Settings input itself advertises (0.8-1.6). A stray
 * out-of-range value -- typed by hand, or a corrupted setting on disk -- must
 * never reach `--font-scale` unclamped: a huge scale can make the whole app's
 * text unusably large (nothing fits, buttons run off-screen), and a tiny one
 * can make it unreadable. Non-numeric input (a cleared field mid-edit, or a
 * missing setting) falls back to 1 rather than writing NaN into the CSS variable.
 */
export function clampFontScale(raw: string): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 1;
  return Math.min(MAX_FONT_SCALE, Math.max(MIN_FONT_SCALE, n));
}

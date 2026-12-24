/** Progressive account lockout policy (pure). Extracted from auth.service.ts. */

/**
 * Progressive account lockout. The counter resets on a successful sign-in, or
 * after the previous lock expired more than a day ago.
 */
export function lockDurationMs(failedCount: number): number {
  if (failedCount >= 15) return 24 * 60 * 60 * 1000;
  if (failedCount >= 10) return 60 * 60 * 1000;
  if (failedCount >= 5) return 15 * 60 * 1000;
  return 0;
}
export const LOCK_DECAY_MS = 24 * 60 * 60 * 1000;

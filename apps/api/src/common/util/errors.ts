/**
 * Helpers for working with values caught in `catch (err: unknown)` blocks, so call sites do not need `err: any`.
 */

/** Best-effort human-readable message for any thrown value. */
export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const m = (err as { message?: unknown }).message;
    if (typeof m === 'string' && m) return m;
  }
  return String(err);
}

/** Stack trace when the thrown value is an Error (or looks like one). */
export function errorStack(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'stack' in err) {
    const s = (err as { stack?: unknown }).stack;
    if (typeof s === 'string') return s;
  }
  return undefined;
}

/** Reads a string `code` property (e.g. Prisma `P2002`, Node `ECONNRESET`) from a thrown value. */
export function errorCode(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const c = (err as { code?: unknown }).code;
    if (typeof c === 'string') return c;
  }
  return undefined;
}

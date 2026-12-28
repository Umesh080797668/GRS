/**
 * Offline actions report how long ago they were tapped. An age, not a date, so a
 * phone with a wrong clock still orders them correctly.
 * Returns undefined when the caller sent no usable age (older app, dashboard).
 */
export function tapTime(age: unknown, now = Date.now()): Date | undefined {
  if (age === undefined || age === null || age === '') return undefined;
  const seconds = Number(age);
  if (!Number.isFinite(seconds) || seconds < 0) return undefined;
  const at = new Date(now - seconds * 1000);
  return Number.isNaN(at.getTime()) ? undefined : at;
}

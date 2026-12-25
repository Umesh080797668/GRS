import { RETURN_REASONS, ReturnReason } from './back-check.dto';

export type ReturnFix = 'validation' | 'training';

/** Where to start on each reason: a rule in the form can catch it, or people need coaching. */
export const FIXES: Record<ReturnReason, ReturnFix> = {
  wrong_name: 'training',
  wrong_age: 'validation',
  wrong_phone: 'validation',
  wrong_education: 'training',
  wrong_job: 'training',
  wrong_benefits: 'training',
  duplicate_record: 'validation',
  wrong_household: 'validation',
  other: 'training',
};

/** Most common first. Returns closed without a reason (before this feature) are counted apart. */
export function summariseReturns(
  rows: { returnReason: string | null; checkedAt: Date | null }[],
  since: Date,
) {
  const current = new Map<string, number>();
  const previous = new Map<string, number>();
  let unrecorded = 0;
  for (const { returnReason, checkedAt } of rows) {
    if (!checkedAt) continue;
    const recent = checkedAt >= since;
    if (!returnReason) {
      if (recent) unrecorded++;
      continue;
    }
    const counts = recent ? current : previous;
    counts.set(returnReason, (counts.get(returnReason) ?? 0) + 1);
  }
  const total = [...current.values()].reduce((a, b) => a + b, 0);
  const reasons = RETURN_REASONS.filter((r) => current.has(r))
    .map((reason) => {
      const count = current.get(reason)!;
      return {
        reason,
        count,
        share: count / total,
        previous: previous.get(reason) ?? 0,
        fix: FIXES[reason],
      };
    })
    .sort((a, b) => b.count - a.count);
  return { total, unrecorded, reasons };
}

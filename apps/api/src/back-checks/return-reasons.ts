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

export interface ReasonCount {
  returnReason: string | null;
  _count: number;
}

/** Most common first. Returns closed without a reason (before this feature) are counted apart. */
export function summariseReturns(
  current: ReasonCount[],
  previous: ReasonCount[],
) {
  const countOf = (rows: ReasonCount[], reason: string | null) =>
    rows.find((r) => r.returnReason === reason)?._count ?? 0;
  const found = RETURN_REASONS.map((reason) => ({
    reason,
    count: countOf(current, reason),
    previous: countOf(previous, reason),
    fix: FIXES[reason],
  })).filter((r) => r.count > 0);
  const total = found.reduce((sum, r) => sum + r.count, 0);
  return {
    total,
    unrecorded: countOf(current, null),
    reasons: found
      .map((r) => ({ ...r, share: r.count / total }))
      .sort((a, b) => b.count - a.count),
  };
}

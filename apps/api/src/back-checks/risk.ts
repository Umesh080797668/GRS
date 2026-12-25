/**
 * Ranks RECORDS for review (never collectors). Pure and rule-based: every point shown to a supervisor
 * comes from a named reason. A high score means "look first", not "this is wrong".
 */
import { Candidate, Fix, findReasons } from './selection';

export const POINTS = {
  duplicate_probable: 40,
  mock_location: 35,
  duplicate_possible: 25,
  copied_answers: 25,
  rapid_entry: 20,
  shared_phone: 20,
  shared_spot: 20,
  far_from_household: 20,
  age_education: 15,
  no_location: 10,
  missing_answers: 10,
  low_accuracy: 5,
};
export type RiskReason = keyof typeof POINTS;

export const RULES = {
  rapidSeconds: 60,
  copiedHouseholds: 5,
  phoneHouseholds: 3,
  degreeAge: 19,
};

export interface RiskRecord extends Candidate {
  age: number;
  phoneE164: string | null;
  deviceId: string | null;
  /** Set by the phone when the record was saved. */
  consentAt: Date | null;
  highestEducation: string | null;
  highestVocational: string | null;
  interestedVocationalStream: string | null;
  interestedJob: string | null;
  futureHopes: string[];
  flags: boolean[];
}

export interface Ranked {
  clientId: string;
  score: number;
  reasons: RiskReason[];
}

/** Ids of records in groups that span at least `min` households. */
function inWideGroups(
  records: RiskRecord[],
  key: (r: RiskRecord) => string | null,
  min: number,
) {
  const groups = new Map<string, RiskRecord[]>();
  for (const r of records) {
    const k = key(r);
    if (k !== null) groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const ids = new Set<string>();
  for (const group of groups.values()) {
    if (new Set(group.map((r) => r.householdId)).size >= min) {
      group.forEach((r) => ids.add(r.clientId));
    }
  }
  return ids;
}

/** Two households saved by one phone user within a minute of each other. */
function rapidEntries(records: RiskRecord[]) {
  const timed = records
    .filter(
      (r): r is RiskRecord & { consentAt: Date } =>
        !!r.deviceId && !!r.consentAt,
    )
    .sort(
      (a, b) =>
        a.collector.localeCompare(b.collector) || +a.consentAt - +b.consentAt,
    );
  const ids = new Set<string>();
  for (let i = 1; i < timed.length; i++) {
    const a = timed[i - 1];
    const b = timed[i];
    if (
      a.collector === b.collector &&
      a.householdId !== b.householdId &&
      +b.consentAt - +a.consentAt < RULES.rapidSeconds * 1000
    ) {
      ids.add(a.clientId).add(b.clientId);
    }
  }
  return ids;
}

/** Null when too little was filled in for sameness to mean anything. */
function answerProfile(r: RiskRecord): string | null {
  const answers = [
    r.highestEducation,
    r.highestVocational,
    r.interestedVocationalStream,
    r.interestedJob,
  ];
  if (answers.filter(Boolean).length < 2) return null;
  return JSON.stringify([
    r.collector,
    r.age,
    answers,
    [...r.futureHopes].sort(),
    r.flags,
  ]);
}

export function rankByRisk(
  records: RiskRecord[],
  fixes: Fix[],
  duplicates: Map<string, 'probable' | 'possible'>,
): Ranked[] {
  const gps = findReasons(records, fixes);
  const rapid = rapidEntries(records);
  const copied = inWideGroups(records, answerProfile, RULES.copiedHouseholds);
  const phones = inWideGroups(
    records,
    (r) => r.phoneE164,
    RULES.phoneHouseholds,
  );

  return records
    .flatMap((r) => {
      const reasons: RiskReason[] = [];
      const duplicate = duplicates.get(r.clientId);
      if (duplicate) reasons.push(`duplicate_${duplicate}`);
      for (const g of gps.get(r.clientId) ?? [])
        if (g !== 'random') reasons.push(g);
      if (copied.has(r.clientId)) reasons.push('copied_answers');
      if (rapid.has(r.clientId)) reasons.push('rapid_entry');
      if (phones.has(r.clientId)) reasons.push('shared_phone');
      if (
        r.age < RULES.degreeAge &&
        (r.highestEducation === 'EDU_BACHELORS' ||
          r.highestEducation === 'EDU_POSTGRADUATE')
      ) {
        reasons.push('age_education');
      }
      if (!r.highestEducation && !r.interestedJob)
        reasons.push('missing_answers');
      if (!reasons.length) return [];
      reasons.sort((a, b) => POINTS[b] - POINTS[a]);
      const score = Math.min(
        100,
        reasons.reduce((sum, x) => sum + POINTS[x], 0),
      );
      return [{ clientId: r.clientId, score, reasons }];
    })
    .sort((a, b) => b.score - a.score);
}

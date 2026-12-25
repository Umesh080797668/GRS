/**
 * Chooses which records a supervisor should back-check (Decision D15). Pure.
 * A reason says why a record was picked, not that anything is wrong. There is deliberately no score
 * and no per-agent result. `collector` is used only to find shared spots and to spread the picks.
 */
export type Reason =
  | 'random'
  | 'no_location'
  | 'low_accuracy'
  | 'mock_location'
  | 'far_from_household'
  | 'shared_spot';

export interface Fix {
  clientId: string;
  householdId: string;
  status: string;
  latitude: number | null;
  longitude: number | null;
  accuracyM: number | null;
  isMock: boolean;
}
export interface Candidate {
  clientId: string;
  householdId: string;
  collector: string;
}
export interface Pick {
  clientId: string;
  reasons: Reason[];
}

export const LIMITS = {
  poorAccuracyM: 100,
  farM: 200,
  spotM: 30,
  spotHouseholds: 5,
  randomShare: 0.3,
};

type Point = Fix & { latitude: number; longitude: number };
const usable = (f: Fix | undefined): f is Point =>
  !!f &&
  f.status === 'ok' &&
  f.latitude !== null &&
  f.longitude !== null &&
  (f.accuracyM ?? 0) <= LIMITS.poorAccuracyM;

export function distanceM(
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number,
): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((bLat - aLat) * rad) / 2) ** 2 +
    Math.cos(aLat * rad) *
      Math.cos(bLat * rad) *
      Math.sin(((bLng - aLng) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/** `fixes` holds the candidates' fixes plus other fixes from the same households. */
export function findReasons(
  candidates: Candidate[],
  fixes: Fix[],
): Map<string, Reason[]> {
  const byClient = new Map(fixes.map((f) => [f.clientId, f]));
  const byHouse = new Map<string, Point[]>();
  for (const f of fixes) {
    if (usable(f))
      byHouse.set(f.householdId, [...(byHouse.get(f.householdId) ?? []), f]);
  }
  const byCollector = new Map<string, Point[]>();
  for (const c of candidates) {
    const f = byClient.get(c.clientId);
    if (usable(f))
      byCollector.set(c.collector, [
        ...(byCollector.get(c.collector) ?? []),
        f,
      ]);
  }
  const near = (a: Point, b: Point, limit: number) =>
    distanceM(a.latitude, a.longitude, b.latitude, b.longitude) <= limit;

  const out = new Map<string, Reason[]>();
  for (const c of candidates) {
    const f = byClient.get(c.clientId);
    // No row at all (web entry, older app) is not a reason.
    if (!f) continue;
    const reasons: Reason[] = [];
    if (f.status !== 'ok') reasons.push('no_location');
    else if ((f.accuracyM ?? 0) > LIMITS.poorAccuracyM)
      reasons.push('low_accuracy');
    if (f.isMock) reasons.push('mock_location');
    if (usable(f)) {
      const others = (byHouse.get(c.householdId) ?? []).filter(
        (o) => o.clientId !== c.clientId,
      );
      if (others.length && others.every((o) => !near(f, o, LIMITS.farM))) {
        reasons.push('far_from_household');
      }
      const households = new Set(
        (byCollector.get(c.collector) ?? [])
          .filter((o) => near(f, o, LIMITS.spotM))
          .map((o) => o.householdId),
      );
      if (households.size >= LIMITS.spotHouseholds) reasons.push('shared_spot');
    }
    if (reasons.length) out.set(c.clientId, reasons);
  }
  return out;
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function selectBackChecks(
  candidates: Candidate[],
  fixes: Fix[],
  count: number,
  random: () => number = Math.random,
): Pick[] {
  const reasons = findReasons(candidates, fixes);
  const total = Math.min(count, candidates.length);
  const picks = new Map<string, Reason[]>();

  // 1. A random control sample drawn from everyone, so being picked implies nothing.
  for (const c of shuffle(candidates, random).slice(
    0,
    Math.ceil(total * LIMITS.randomShare),
  )) {
    picks.set(c.clientId, ['random', ...(reasons.get(c.clientId) ?? [])]);
  }
  // 2. Flagged records, taken one collector at a time so no single person fills the list.
  const queues = new Map<string, Candidate[]>();
  for (const c of shuffle(candidates, random)) {
    if (reasons.has(c.clientId) && !picks.has(c.clientId)) {
      queues.set(c.collector, [...(queues.get(c.collector) ?? []), c]);
    }
  }
  while (picks.size < total && queues.size) {
    for (const [collector, queue] of queues) {
      if (picks.size >= total) break;
      const c = queue.pop()!;
      picks.set(c.clientId, reasons.get(c.clientId)!);
      if (!queue.length) queues.delete(collector);
    }
  }
  // 3. Fill any remaining places at random.
  for (const c of shuffle(candidates, random)) {
    if (picks.size >= total) break;
    if (!picks.has(c.clientId)) picks.set(c.clientId, ['random']);
  }
  return shuffle([...picks], random).map(([clientId, r]) => ({
    clientId,
    reasons: r,
  }));
}

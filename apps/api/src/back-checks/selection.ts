/** Location checks on records. Pure. A reason says why to look, not that anything is wrong. */
export type Reason =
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
export const LIMITS = {
  poorAccuracyM: 100,
  farM: 200,
  spotM: 30,
  spotHouseholds: 5,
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

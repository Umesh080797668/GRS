/** Aggregation for skills analytics. Only rounded group counts ever leave this file. */
export const MIN_GROUP = 10;
const ROUND_TO = 5;

export interface SkillGroup {
  areaId: string;
  code: string;
  qualification: string | null;
  count: number;
}

export interface SkillRow {
  areaId: string;
  code: string;
  interested: number;
  /** Interested people with no vocational qualification; null when withheld for privacy. */
  untrained: number | null;
  courses: number;
  action: 'open' | 'expand' | 'check';
}

const round = (n: number) => Math.floor(n / ROUND_TO) * ROUND_TO;

export function summariseSkills(
  groups: SkillGroup[],
  /** Keyed by `areaId|streamCode`. */
  courses: Map<string, number>,
  /** Areas with current courses that have no stream recorded yet. */
  unclassified: Set<string> = new Set(),
): SkillRow[] {
  const cells = new Map<string, { areaId: string; code: string; total: number; untrained: number }>();
  for (const g of groups) {
    const key = `${g.areaId}|${g.code}`;
    const cell = cells.get(key) ?? { areaId: g.areaId, code: g.code, total: 0, untrained: 0 };
    cell.total += g.count;
    if (!g.qualification || g.qualification === 'VOC_NONE') cell.untrained += g.count;
    cells.set(key, cell);
  }
  return [...cells.values()]
    .filter((c) => c.total >= MIN_GROUP)
    .map((c): SkillRow => {
      // A small remainder would identify the few who do (or do not) hold a qualification.
      const rest = c.total - c.untrained;
      const hide = c.untrained < MIN_GROUP || (rest > 0 && rest < MIN_GROUP);
      const available = courses.get(`${c.areaId}|${c.code}`) ?? 0;
      return {
        areaId: c.areaId,
        code: c.code,
        interested: round(c.total),
        untrained: hide ? null : round(c.untrained),
        courses: available,
        action: available ? 'expand' : unclassified.has(c.areaId) ? 'check' : 'open',
      };
    })
    .sort((a, b) => (b.untrained ?? 0) - (a.untrained ?? 0) || b.interested - a.interested);
}

import { Prisma } from '@prisma/client';

export const COLUMNS = [
  'households',
  'no_visit',
  'interviewed',
  'partly',
  'nobody_home',
  'refused',
  'vacant',
  'only_day',
  'day_attempts',
  'day_answered',
  'evening_attempts',
  'evening_answered',
  'weekend_attempts',
  'weekend_answered',
  'at_work',
  'studying',
  'away',
  'other',
] as const;

export type CoverageRow = Record<(typeof COLUMNS)[number], number> & {
  gn_name: string;
  gn_number: string;
};

/** Areas listed on the page; the totals always cover every area. */
const MAX_AREAS = 200;

const SCOPE_COLUMNS: Record<string, string> = {
  gnId: 'gn_id',
  dsId: 'ds_id',
  districtId: 'district_id',
  teamId: 'team_id',
  createdBy: 'created_by',
};

/**
 * The household scope filter as SQL, so the raw query cannot drift from ScopeService.
 * Throws on anything it does not understand rather than widening the scope.
 */
export function scopeSql(filter: Record<string, unknown>): Prisma.Sql {
  const parts = Object.entries(filter).map(([key, value]) => {
    if (key === 'deletedAt' && value === null)
      return Prisma.sql`deleted_at IS NULL`;
    if (key === 'OR' && Array.isArray(value)) {
      const any = (value as Record<string, unknown>[]).map(scopeSql);
      return Prisma.sql`(${Prisma.join(any, ' OR ')})`;
    }
    const column = SCOPE_COLUMNS[key];
    if (!column || typeof value !== 'string')
      throw new Error(`Unsupported scope condition: ${key}`);
    return Prisma.sql`${Prisma.raw(column)} = ${value}::uuid`;
  });
  if (!parts.length) throw new Error('Empty scope condition');
  return Prisma.sql`(${Prisma.join(parts, ' AND ')})`;
}

export function shapeCoverage(rows: CoverageRow[]) {
  const sum = Object.fromEntries(
    COLUMNS.map((c) => [c, rows.reduce((total, r) => total + r[c], 0)]),
  ) as Record<(typeof COLUMNS)[number], number>;
  const left = (r: CoverageRow) => r.partly + r.nobody_home + r.no_visit;
  return {
    totals: {
      households: sum.households,
      noVisit: sum.no_visit,
      interviewed: sum.interviewed,
      partly: sum.partly,
      nobodyHome: sum.nobody_home,
      refused: sum.refused,
      vacant: sum.vacant,
      onlyTriedByDay: sum.only_day,
    },
    bySlot: [
      {
        slot: 'weekday_day',
        attempts: sum.day_attempts,
        answered: sum.day_answered,
      },
      {
        slot: 'evening',
        attempts: sum.evening_attempts,
        answered: sum.evening_answered,
      },
      {
        slot: 'weekend',
        attempts: sum.weekend_attempts,
        answered: sum.weekend_answered,
      },
    ],
    missedPeople: (['at_work', 'studying', 'away', 'other'] as const)
      .map((reason) => ({ reason, people: sum[reason] }))
      .filter((m) => m.people > 0)
      .sort((a, b) => b.people - a.people),
    areas: [...rows]
      .sort((a, b) => left(b) - left(a))
      .slice(0, MAX_AREAS)
      .map((r) => ({
        gnName: `${r.gn_name} (${r.gn_number})`,
        households: r.households,
        toRevisit: r.partly + r.nobody_home,
        noVisit: r.no_visit,
      })),
  };
}

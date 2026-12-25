import { COLUMNS, CoverageRow, scopeSql, shapeCoverage } from './coverage';

const area = (gn_name: string, over: Partial<CoverageRow>) =>
  ({
    ...Object.fromEntries(COLUMNS.map((c) => [c, 0])),
    gn_name,
    gn_number: '1',
    ...over,
  }) as CoverageRow;

describe('visit coverage', () => {
  it('adds up areas and lists the one with most left first', () => {
    const out = shapeCoverage([
      area('A', { households: 5, partly: 1, at_work: 2 }),
      area('B', { households: 9, no_visit: 4 }),
    ]);
    expect(out.totals).toMatchObject({ households: 14, noVisit: 4 });
    expect(out.missedPeople).toEqual([{ reason: 'at_work', people: 2 }]);
    expect(out.areas[0].gnName).toBe('B (1)');
  });

  it('turns the scope filter into bound SQL and refuses unknown conditions', () => {
    const sql = scopeSql({
      deletedAt: null,
      OR: [{ dsId: 'x' }, { createdBy: 'y' }],
    });
    expect(sql.values).toEqual(['x', 'y']);
    expect(sql.sql).toContain('ds_id');
    expect(() => scopeSql({ name: 'x' })).toThrow();
    expect(() => scopeSql({})).toThrow();
  });
});

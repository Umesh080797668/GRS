import { Pace, planForecast } from './forecast';
import type { AreaInput } from './redeployment';

const TODAY = '2026-12-26';

const area = (gnId: string, remaining: number, agents: number): AreaInput => ({
  gnId,
  dsId: 'ds',
  gnName: gnId,
  name: gnId,
  dsName: 'ds',
  districtName: 'd',
  households: 500,
  remaining,
  teams: [
    {
      id: `team-${gnId}`,
      teamNo: 1,
      maxMembers: 10,
      remaining,
      agents: Array.from({ length: agents }, (_, i) => ({
        id: `${gnId}${i}`,
        name: `${gnId}${i}`,
        movable: true,
      })),
    },
  ],
});

/** Ten days of work by every agent, at `rate` houses per agent per day. */
const pace = (gnId: string, agents: number, rate: number): Pace => ({
  finished: rate * agents * 10,
  started: '2026-12-17',
  activity: Array.from({ length: agents }, (_, i) => ({
    recorder: `${gnId}${i}`,
    first: '2026-12-17',
    last: TODAY,
  })),
});

const run = (areas: AreaInput[], paces: [string, Pace][], deadline?: string) =>
  planForecast(
    areas,
    new Map(paces),
    new Map(deadline ? areas.map((a) => [a.gnId, deadline]) : []),
    TODAY,
  );

describe('planForecast', () => {
  it('flags an area that will miss its deadline and says how many to add', () => {
    // 2 agents x 4 a day = 8 a day; 160 houses need 20 days, 10 are left.
    const [a] = run(
      [area('a', 160, 2)],
      [['a', pace('a', 2, 4)]],
      '2027-01-04',
    ).areas;
    expect(a).toMatchObject({
      status: 'at_risk',
      finishDate: '2027-01-14',
      extraAgents: 2,
      newStaff: 2,
    });
  });

  it('moves spare agents from a comfortable area first', () => {
    const plan = run(
      [area('a', 160, 2), area('b', 40, 5)],
      [
        ['a', pace('a', 2, 4)],
        ['b', pace('b', 5, 4)],
      ],
      '2027-01-04',
    );
    expect(plan.moves.map((m) => [m.fromGnId, m.toGnId])).toEqual([
      ['b', 'a'],
      ['b', 'a'],
    ]);
    expect(plan.areas[0].newStaff).toBe(0);
  });

  it('counts an agent who has just arrived without lowering the rate', () => {
    const before = pace('a', 2, 4);
    const [a] = run([area('a', 160, 3)], [['a', before]], '2027-01-04').areas;
    expect(a.perDay).toBe(12);
  });

  it('does not forecast from one or two days', () => {
    const young = { ...pace('a', 1, 4), started: TODAY };
    expect(
      run([area('a', 50, 1)], [['a', young]], '2027-01-04').areas[0].status,
    ).toBe('too_early');
  });

  it('flags an area nobody has visited, and overdue and untargeted areas', () => {
    expect(run([area('a', 50, 1)], [], '2027-01-04').areas[0].status).toBe(
      'at_risk',
    );
    expect(run([area('a', 50, 1)], [], '2026-12-25').areas[0].status).toBe(
      'overdue',
    );
    expect(run([area('a', 50, 1)], []).areas[0].status).toBe('no_target');
  });
});

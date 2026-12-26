import { AreaInput, planRedeployment, TeamInput } from './redeployment';

const team = (id: string, remaining: number, agents: number): TeamInput => ({
  id,
  teamNo: 1,
  maxMembers: 10,
  remaining,
  agents: Array.from({ length: agents }, (_, i) => ({
    id: `${id}-${i}`,
    name: `${id}-${i}`,
    movable: true,
  })),
});

const area = (gnId: string, t: TeamInput, dsId = 'ds1'): AreaInput => ({
  gnId,
  dsId,
  gnName: gnId,
  name: gnId,
  dsName: dsId,
  districtName: 'd1',
  households: 100,
  remaining: t.remaining,
  teams: [t],
});

describe('planRedeployment', () => {
  it('moves spare agents from a nearly finished area to a lagging one', () => {
    const plan = planRedeployment([
      area('a', team('a', 5, 4)),
      area('b', team('b', 80, 2)),
    ]);
    expect(plan.moves).toHaveLength(3);
    expect(plan.moves.every((m) => m.toTeamId === 'b')).toBe(true);
  });

  it('keeps one agent while houses are left, and releases all when none are', () => {
    const lagging = area('b', team('b', 80, 1));
    expect(
      planRedeployment([area('a', team('a', 10, 1)), lagging]).moves,
    ).toHaveLength(0);
    expect(
      planRedeployment([area('a', team('a', 0, 2)), lagging]).moves,
    ).toHaveLength(2);
  });

  it('never moves across DS divisions', () => {
    const plan = planRedeployment([
      area('a', team('a', 0, 3)),
      area('b', team('b', 80, 1), 'ds2'),
    ]);
    expect(plan.moves).toHaveLength(0);
  });

  it('respects team capacity and agents already moved this week', () => {
    const full = team('b', 80, 2);
    full.maxMembers = 2;
    expect(
      planRedeployment([area('a', team('a', 0, 3)), area('b', full)]).moves,
    ).toHaveLength(0);
    const moved = team('a', 0, 3);
    moved.agents.forEach((x) => (x.movable = false));
    expect(
      planRedeployment([area('a', moved), area('b', team('b', 80, 1))]).moves,
    ).toHaveLength(0);
  });
});

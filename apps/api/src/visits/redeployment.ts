/** Weekly redeployment: move agents from nearly finished areas to lagging ones. */

export const NEARLY_DONE = 0.85;
export const LAGGING = 0.6;
/** Note stored on the assignment, so an agent is not moved twice in one week. */
export const REDEPLOY_NOTE = 'Weekly redeployment';

export type TeamInput = {
  id: string;
  teamNo: number;
  maxMembers: number;
  /** Houses of this team still to be finished. */
  remaining: number;
  agents: { id: string; name: string; movable: boolean }[];
};

export type AreaInput = {
  gnId: string;
  dsId: string;
  gnName: string;
  /** Names used to find the area's boundary on the map. */
  name: string;
  dsName: string;
  districtName: string;
  households: number;
  remaining: number;
  teams: TeamInput[];
};

export type AreaStatus = 'nearly_done' | 'on_track' | 'lagging';

export type Move = {
  agentId: string;
  agentName: string;
  fromGnId: string;
  fromArea: string;
  toGnId: string;
  toArea: string;
  toTeamId: string;
  toTeamNo: number;
};

const done = (a: AreaInput) =>
  a.households ? 1 - a.remaining / a.households : 1;

export const statusOf = (a: AreaInput): AreaStatus =>
  done(a) >= NEARLY_DONE
    ? 'nearly_done'
    : done(a) < LAGGING
      ? 'lagging'
      : 'on_track';

const agentCount = (a: AreaInput) =>
  a.teams.reduce((n, t) => n + t.agents.length, 0);

/** Houses left per agent. */
const load = (remaining: number, agents: number) =>
  remaining === 0 ? 0 : agents === 0 ? Infinity : remaining / agents;

/** The team in a lagging area that most needs one more person and has room. */
const teamNeedingHelp = (a: AreaInput) =>
  a.teams
    .filter((t) => t.remaining > 0 && t.agents.length < t.maxMembers)
    .sort(
      (x, y) =>
        y.remaining / (y.agents.length + 1) -
        x.remaining / (x.agents.length + 1),
    )[0];

/** An agent who can leave without leaving a team's unfinished houses unattended. */
const spareAgent = (a: AreaInput) => {
  for (const team of a.teams) {
    if (team.remaining > 0 && team.agents.length < 2) continue;
    const agent = team.agents.find((x) => x.movable);
    if (agent) return { team, agent };
  }
  return undefined;
};

export function planRedeployment(input: AreaInput[]) {
  const areas: AreaInput[] = input.map((a) => ({
    ...a,
    teams: a.teams.map((t) => ({ ...t, agents: [...t.agents] })),
  }));
  const moves: Move[] = [];
  // Fixed before any move, so the plan never changes an area's role half way.
  const donors = areas.filter((a) => statusOf(a) === 'nearly_done');
  let receivers = areas.filter((a) => statusOf(a) === 'lagging');

  while (receivers.length) {
    const to = receivers.sort(
      (x, y) =>
        load(y.remaining, agentCount(y)) - load(x.remaining, agentCount(x)) ||
        y.remaining - x.remaining,
    )[0];
    const toTeam = teamNeedingHelp(to);
    const after = load(to.remaining, agentCount(to) + 1);
    // Agents stay inside their DS division, and a donor must not end up busier than the receiver.
    const from = donors
      .filter((d) => d.dsId === to.dsId && spareAgent(d))
      .map((area) => ({
        area,
        load: load(area.remaining, agentCount(area) - 1),
      }))
      .filter((d) => d.load === 0 || d.load < after)
      .sort((x, y) => x.load - y.load)[0]?.area;
    if (!toTeam || !from) {
      receivers = receivers.filter((r) => r !== to);
      continue;
    }
    const { team, agent } = spareAgent(from)!;
    team.agents.splice(team.agents.indexOf(agent), 1);
    toTeam.agents.push({ ...agent, movable: false });
    moves.push({
      agentId: agent.id,
      agentName: agent.name,
      fromGnId: from.gnId,
      fromArea: from.gnName,
      toGnId: to.gnId,
      toArea: to.gnName,
      toTeamId: toTeam.id,
      toTeamNo: toTeam.teamNo,
    });
  }

  return {
    nearlyDone: NEARLY_DONE,
    lagging: LAGGING,
    note: REDEPLOY_NOTE,
    areas: input
      .map((a) => ({
        gnId: a.gnId,
        gnName: a.gnName,
        name: a.name,
        dsName: a.dsName,
        districtName: a.districtName,
        households: a.households,
        remaining: a.remaining,
        donePercent: Math.floor(done(a) * 100),
        agents: agentCount(a),
        status: statusOf(a),
      }))
      .sort((x, y) => x.donePercent - y.donePercent),
    moves,
  };
}

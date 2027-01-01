/**
 * Will each area finish by its deadline?
 * Pace = houses finished per agent per day recently x agents assigned now,
 * so adding or moving staff changes the forecast at once.
 */
import type { AreaInput, Move } from './redeployment';

export const WINDOW_DAYS = 14;
/** Fewer days of visits than this is too little to forecast from. */
export const MIN_DAYS = 3;
/** Finishing with less spare time than this is worth watching. */
export const SLACK_DAYS = 3;
/** An overdue area is staffed to finish within this many days. */
export const CATCH_UP_DAYS = 7;

/** Days are yyyy-mm-dd in Sri Lanka time. `recorder` worked in the area from `first` to `last`. */
export type Activity = { recorder: string; first: string; last: string };
export type Pace = {
  finished: number;
  started: string | null;
  activity: Activity[];
};

export type ForecastStatus =
  | 'overdue'
  | 'at_risk'
  | 'watch'
  | 'on_track'
  | 'too_early'
  | 'no_target'
  | 'done';

const ORDER: ForecastStatus[] = [
  'overdue',
  'at_risk',
  'watch',
  'too_early',
  'on_track',
  'no_target',
  'done',
];

const DAY = 86_400_000;
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY);
const addDays = (day: string, n: number) =>
  new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);

const agentIds = (a: AreaInput) =>
  new Set(a.teams.flatMap((t) => t.agents.map((x) => x.id)));

/** Finished houses and agent-days, so someone who arrived yesterday counts as one or two days. */
function effort(area: AreaInput, pace: Pace | undefined, today: string) {
  const current = agentIds(area);
  const agentDays = (pace?.activity ?? []).reduce(
    (n, x) =>
      n + daysBetween(x.first, current.has(x.recorder) ? today : x.last) + 1,
    0,
  );
  return { finished: pace?.finished ?? 0, agentDays };
}

export function planForecast(
  input: AreaInput[],
  paces: Map<string, Pace>,
  deadlines: Map<string, string>,
  today: string,
) {
  // DS-wide rate, for areas that have no pace of their own yet.
  const ds = new Map<string, { finished: number; agentDays: number }>();
  for (const a of input) {
    const e = effort(a, paces.get(a.gnId), today);
    const sum = ds.get(a.dsId) ?? { finished: 0, agentDays: 0 };
    ds.set(a.dsId, {
      finished: sum.finished + e.finished,
      agentDays: sum.agentDays + e.agentDays,
    });
  }

  const rows = input.map((area) => {
    const pace = paces.get(area.gnId);
    const { finished, agentDays } = effort(area, pace, today);
    const agents = agentIds(area).size;
    const daysSeen = pace?.started ? daysBetween(pace.started, today) + 1 : 0;
    const tooEarly = daysSeen > 0 && daysSeen < MIN_DAYS;
    const ownRate = !tooEarly && agentDays ? finished / agentDays : null;
    const dsSum = ds.get(area.dsId)!;
    const dsRate = dsSum.agentDays ? dsSum.finished / dsSum.agentDays : 0;
    const perAgent = ownRate || dsRate || null;
    const perDay = daysSeen && !tooEarly ? (ownRate ?? 0) * agents : 0;

    const deadline = deadlines.get(area.gnId) ?? null;
    const daysLeft = deadline ? daysBetween(today, deadline) + 1 : null;
    const daysNeeded = perDay ? Math.ceil(area.remaining / perDay) : null;

    let status: ForecastStatus;
    if (area.remaining === 0) status = 'done';
    else if (daysLeft === null) status = 'no_target';
    else if (daysLeft <= 0) status = 'overdue';
    // No visits yet and the deadline is far off: there is no pace to judge.
    else if (tooEarly || (!daysSeen && daysLeft > WINDOW_DAYS))
      status = 'too_early';
    else if (daysNeeded === null || daysNeeded > daysLeft) status = 'at_risk';
    else if (daysLeft - daysNeeded < SLACK_DAYS) status = 'watch';
    else status = 'on_track';

    const horizon =
      daysLeft === null ? null : daysLeft > 0 ? daysLeft : CATCH_UP_DAYS;
    const needed =
      area.remaining && horizon && perAgent
        ? Math.ceil(area.remaining / horizon / perAgent)
        : null;
    const active = new Set(pace?.activity.map((x) => x.recorder));

    return {
      area,
      deadline,
      daysLeft,
      status,
      perDay,
      finishDate:
        area.remaining && daysNeeded !== null
          ? addDays(today, daysNeeded - 1)
          : null,
      agents,
      neededAgents: needed,
      extraAgents:
        needed !== null && (status === 'at_risk' || status === 'overdue')
          ? Math.max(needed - agents, 0)
          : 0,
      idleAgents:
        daysSeen >= MIN_DAYS
          ? [...agentIds(area)].filter((id) => !active.has(id)).length
          : 0,
    };
  });

  const moves = suggestMoves(rows);

  return {
    today,
    windowDays: WINDOW_DAYS,
    areas: rows
      .sort(
        (x, y) =>
          ORDER.indexOf(x.status) - ORDER.indexOf(y.status) ||
          (x.daysLeft ?? Infinity) - (y.daysLeft ?? Infinity),
      )
      .map(({ area, ...r }) => ({
        gnId: area.gnId,
        gnName: area.gnName,
        dsName: area.dsName,
        households: area.households,
        remaining: area.remaining,
        ...r,
        perDay: Math.round(r.perDay * 10) / 10,
        // Still short after the suggested moves: these have to be new staff.
        newStaff: Math.max(
          r.extraAgents - moves.filter((m) => m.toGnId === area.gnId).length,
          0,
        ),
      })),
    moves,
  };
}

type Row = {
  area: AreaInput;
  status: ForecastStatus;
  daysLeft: number | null;
  agents: number;
  neededAgents: number | null;
  extraAgents: number;
};

/** Move spare agents, within one DS division, to areas that will miss their deadline. */
function suggestMoves(rows: Row[]): Move[] {
  const teams = new Map(
    rows.map((r) => [
      r.area.gnId,
      r.area.teams.map((t) => ({ ...t, agents: [...t.agents] })),
    ]),
  );
  // How many each area can give away and still meet its own deadline.
  const surplus = new Map(
    rows.map((r) => [
      r.area.gnId,
      r.status === 'done'
        ? r.agents
        : r.status === 'on_track' && r.neededAgents !== null
          ? r.agents - r.neededAgents
          : 0,
    ]),
  );
  const moves: Move[] = [];

  const receivers = rows
    .filter((r) => r.extraAgents > 0)
    .sort((x, y) => x.daysLeft! - y.daysLeft! || y.extraAgents - x.extraAgents);

  for (const to of receivers) {
    for (let short = to.extraAgents; short > 0; short--) {
      const toTeam = teams
        .get(to.area.gnId)!
        .filter((t) => t.remaining > 0 && t.agents.length < t.maxMembers)
        .sort(
          (x, y) =>
            y.remaining / (y.agents.length + 1) -
            x.remaining / (x.agents.length + 1),
        )[0];
      if (!toTeam) break;
      const donors = rows
        .filter((d) => d.area.dsId === to.area.dsId)
        .filter((d) => surplus.get(d.area.gnId)! > 0)
        .sort((x, y) => surplus.get(y.area.gnId)! - surplus.get(x.area.gnId)!);
      let found = false;
      for (const d of donors) {
        // Never leave a team's unfinished houses with nobody.
        const team = teams
          .get(d.area.gnId)!
          .find(
            (t) =>
              (t.remaining === 0 || t.agents.length > 1) &&
              t.agents.some((x) => x.movable),
          );
        if (!team) continue;
        const [agent] = team.agents.splice(
          team.agents.findIndex((x) => x.movable),
          1,
        );
        surplus.set(d.area.gnId, surplus.get(d.area.gnId)! - 1);
        toTeam.agents.push({ ...agent, movable: false });
        moves.push({
          agentId: agent.id,
          agentName: agent.name,
          fromGnId: d.area.gnId,
          fromArea: d.area.gnName,
          toGnId: to.area.gnId,
          toArea: to.area.gnName,
          toTeamId: toTeam.id,
          toTeamNo: toTeam.teamNo,
        });
        found = true;
        break;
      }
      if (!found) break;
    }
  }
  return moves;
}

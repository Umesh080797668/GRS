import {
  ConflictException,
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeService } from '../common/scope/scope.service';
import { ScopeContext, UserRole } from '../common/scope/scope.types';
import {
  CompleteBackCheckDto,
  ListBackChecksDto,
  QueueQueryDto,
  ReturnReasonsQueryDto,
  ReviewQueueDto,
  StartRoundDto,
} from './back-check.dto';
import { classifyDuplicateScore } from '../duplicates/duplicate-scoring';
import { POINTS, rankByRisk } from './risk';
import { drawOffsets, estimate, pool } from './rounds';
import { summariseReturns } from './return-reasons';

/** Newest records considered per selection run. */
const MAX_CANDIDATES = 2000;
export const BACK_CHECK_PAGE = 100;

const CLIENT_SUMMARY = {
  name: true,
  age: true,
  phoneRaw: true,
  household: {
    select: { houseNo: true, address: true, houseLeaderName: true },
  },
} as const;

const DAY = 86_400_000;
const daysAgo = (days = 14) => new Date(Date.now() - days * DAY);

@Injectable()
export class BackCheckService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scopeService: ScopeService,
  ) { }

  /** Records in the caller's area that someone else collected. */
  private scope(user: ScopeContext) {
    return this.scopeService.combineConditions(
      this.scopeService.getClientScopeFilter(user),
      { deletedAt: null, collectedBy: { not: user.userId } },
    );
  }

  /** Rounds cover consecutive periods per area, so every record gets exactly one chance. */
  private scopeKey(user: ScopeContext) {
    const area = user.gnId ?? user.teamId ?? user.dsId ?? '';
    const national = user.role === UserRole.super_admin;
    return `${user.role}:${national ? 'all' : area}`;
  }

  async startRound(user: ScopeContext, dto: StartRoundDto) {
    const scopeKey = this.scopeKey(user);
    const last = await this.prisma.backCheckRound.findFirst({
      where: { scopeKey },
      orderBy: { periodEnd: 'desc' },
    });
    const end = new Date();
    let start = last?.periodEnd ?? new Date(end.getTime() - 14 * DAY);
    // By server receipt, not phone time: a record synced late still falls in the next round.
    // Every one counts, flagged and already reviewed ones included.
    const inRange = () => ({
      AND: [this.scope(user), { receivedAt: { gte: start, lt: end } }],
    });
    let population = await this.prisma.client.count({ where: inRange() });
    // A first round with nothing recent takes the older records instead of refusing.
    if (!population && !last) {
      const oldest = await this.prisma.client.findFirst({
        where: this.scope(user),
        orderBy: { receivedAt: 'asc' },
        select: { receivedAt: true },
      });
      if (oldest) {
        start = oldest.receivedAt;
        population = await this.prisma.client.count({ where: inRange() });
      }
    }
    if (!population)
      throw new ConflictException({ code: 'BACK_CHECK_NO_NEW_RECORDS' });
    const where = inRange();

    // Uniform draw by position, independent of any flag.
    const randomIds: string[] = [];
    for (const skip of drawOffsets(population, dto.random ?? 10)) {
      const [row] = await this.prisma.client.findMany({
        where,
        orderBy: { id: 'asc' },
        skip,
        take: 1,
        select: { id: true },
      });
      if (row) randomIds.push(row.id);
    }

    // Reach back to when the oldest record of this round was collected, however late it synced.
    const [oldestInRound] = await this.prisma.client.findMany({
      where,
      orderBy: { collectedAt: 'asc' },
      take: 1,
      select: { collectedAt: true },
    });
    const compareFrom = new Date(
      Math.min(
        start.getTime(),
        end.getTime() - 14 * DAY,
        oldestInRound?.collectedAt?.getTime() ?? end.getTime(),
      ),
    );
    const { items } = await this.ranked(user, compareFrom);
    const inPeriod = await this.prisma.client.findMany({
      where: { AND: [where, { id: { in: items.map((i) => i.clientId) } }] },
      select: { id: true },
    });
    const eligible = new Set(inPeriod.map((r) => r.id));
    const drawn = new Set(randomIds);
    const risky = items
      .filter((i) => eligible.has(i.clientId) && !drawn.has(i.clientId))
      .slice(0, dto.risk ?? 10);

    await this.prisma.$transaction(async (tx) => {
      // A desk review is not a household visit, so it cannot stand in for one in the sample.
      await tx.backCheck.updateMany({
        where: { clientId: { in: randomIds }, outcome: 'no_action' },
        data: { outcome: null, checkedBy: null, checkedAt: null },
      });
      await tx.backCheck.createMany({
        data: [
          ...randomIds.map((clientId) => ({
            clientId,
            reasons: ['random'],
            selectedBy: user.userId,
          })),
          ...risky.map((r) => ({
            clientId: r.clientId,
            reasons: r.reasons,
            selectedBy: user.userId,
          })),
        ],
        skipDuplicates: true,
      });
      // A sampled record may already have been visited; keep that result.
      const visited = await tx.backCheck.findMany({
        where: { clientId: { in: randomIds }, outcome: { not: null } },
        select: { clientId: true, outcome: true },
      });
      const known = new Map(visited.map((v) => [v.clientId, v.outcome]));
      await tx.backCheckRound.create({
        data: {
          scopeKey,
          periodStart: start,
          periodEnd: end,
          population,
          createdBy: user.userId,
          items: {
            create: [
              ...randomIds.map((clientId) => ({
                clientId,
                arm: 'random',
                outcome: known.get(clientId) ?? null,
              })),
              ...risky.map((r) => ({ clientId: r.clientId, arm: 'risk' })),
            ],
          },
        },
      });
    });
    return { population, random: randomIds.length, risk: risky.length };
  }

  /** Accuracy comes from the random arm only. The risk arm is reported as a count of problems found. */
  async rounds(user: ScopeContext) {
    const rows = await this.prisma.backCheckRound.findMany({
      where: { scopeKey: this.scopeKey(user) },
      include: { items: true },
      orderBy: { periodEnd: 'desc' },
      take: 26,
    });
    const open = rows.flatMap((r) =>
      r.items.filter((i) => i.outcome === null).map((i) => i.clientId),
    );
    const existing = await this.prisma.client.findMany({
      where: { id: { in: open }, deletedAt: null },
      select: { id: true },
    });
    const alive = new Set(existing.map((c) => c.id));
    const rounds = rows.map((r) => {
      const random = r.items.filter((i) => i.arm === 'random');
      const risk = r.items.filter((i) => i.arm === 'risk');
      return {
        id: r.id,
        periodStart: r.periodStart,
        periodEnd: r.periodEnd,
        population: r.population,
        random: estimate(
          random.map((i) => i.outcome),
          random.filter((i) => i.outcome === null && !alive.has(i.clientId))
            .length,
        ),
        risk: {
          sampled: risk.length,
          checked: risk.filter((i) => i.outcome !== null).length,
          needsCorrection: risk.filter((i) => i.outcome === 'needs_correction')
            .length,
        },
      };
    });
    return { rounds, overall: pool(rounds) };
  }

  /** No collector and no coordinates are returned: this is a list of records, not of agents. */
  async list(user: ScopeContext, query: ListBackChecksDto) {
    const done = query.status === 'done';
    const where = {
      outcome: done ? { not: null } : null,
      client: this.scope(user),
    };
    const total = await this.prisma.backCheck.count({ where });
    const items = await this.prisma.backCheck.findMany({
      where,
      orderBy: [
        done ? { checkedAt: 'desc' } : { selectedAt: 'asc' },
        { id: 'asc' },
      ],
      skip: query.offset ?? 0,
      take: BACK_CHECK_PAGE,
      select: {
        id: true,
        reasons: true,
        selectedAt: true,
        outcome: true,
        returnReason: true,
        note: true,
        checkedAt: true,
        client: { select: CLIENT_SUMMARY },
      },
    });
    return { items, total };
  }

  /** Records what the human found. It changes nothing on the record or on any account. */
  async complete(user: ScopeContext, id: string, dto: CompleteBackCheckDto) {
    if (!user.userId) throw new ForbiddenException({ code: 'FORBIDDEN_SCOPE' });
    const found = await this.prisma.backCheck.findFirst({
      where: { id, client: this.scope(user) },
      select: { id: true, clientId: true },
    });
    if (!found) throw new NotFoundException({ code: 'BACK_CHECK_NOT_FOUND' });
    const { count } = await this.prisma.backCheck.updateMany({
      where: { id, outcome: null },
      data: {
        outcome: dto.outcome,
        returnReason:
          dto.outcome === 'needs_correction' ? dto.returnReason : null,
        note: dto.note?.trim() || null,
        checkedBy: user.userId,
        checkedAt: new Date(),
      },
    });
    if (!count)
      throw new ConflictException({ code: 'BACK_CHECK_ALREADY_DONE' });
    await this.prisma.backCheckRoundItem.updateMany({
      where: { clientId: found.clientId, outcome: null },
      data: { outcome: dto.outcome },
    });
    return { ok: true };
  }

  /**
   * Counts of return reasons in the caller's area, this period against the one before.
   * Totals only: nothing is grouped by collector.
   */
  async returnReasons(user: ScopeContext, query: ReturnReasonsQueryDto) {
    const days = query.days ?? 90;
    const since = daysAgo(days);
    const client = this.scopeService.combineConditions(
      this.scopeService.getClientScopeFilter(user),
      { collectedBy: { not: user.userId } },
    );
    // Counted in the database. Deleted records still count: a duplicate is often returned, then removed.
    const count = async (checkedAt: { gte: Date; lt?: Date }) => {
      const rows = await this.prisma.backCheck.groupBy({
        by: ['returnReason'],
        where: { outcome: 'needs_correction', checkedAt, client },
        _count: { _all: true },
      });
      return rows.map((r) => ({
        returnReason: r.returnReason,
        _count: r._count._all,
      }));
    };
    const [current, previous] = await Promise.all([
      count({ gte: since }),
      count({ gte: daysAgo(days * 2), lt: since }),
    ]);
    return { days, ...summariseReturns(current, previous) };
  }

  /** Unreviewed records in scope with at least one flag, highest score first. */
  private async ranked(user: ScopeContext, since: Date) {
    // Reviewed and own records stay in this read so that patterns are compared against them too.
    const rows = await this.prisma.client.findMany({
      where: {
        AND: [
          this.scopeService.getClientScopeFilter(user),
          { collectedAt: { gte: since } },
        ],
      },
      include: { backCheck: { select: { id: true } } },
      orderBy: { collectedAt: 'desc' },
      take: MAX_CANDIDATES,
    });
    const ids = rows.map((r) => r.id);
    const [fixes, pairs] = await Promise.all([
      this.prisma.clientLocation.findMany({
        where: {
          householdId: { in: [...new Set(rows.map((r) => r.householdId))] },
        },
      }),
      this.prisma.duplicateCandidate.findMany({
        where: {
          status: 'open',
          OR: [{ clientA: { in: ids } }, { clientB: { in: ids } }],
        },
        select: { clientA: true, clientB: true, score: true },
      }),
    ]);
    const duplicates = new Map<string, 'probable' | 'possible'>();
    for (const pair of pairs) {
      const tier = classifyDuplicateScore(pair.score);
      if (tier === 'ignore') continue;
      for (const id of [pair.clientA, pair.clientB]) {
        if (duplicates.get(id) !== 'probable') duplicates.set(id, tier);
      }
    }
    const reviewable = new Set(
      rows
        .filter((r) => !r.backCheck && r.collectedBy !== user.userId)
        .map((r) => r.id),
    );
    const items = rankByRisk(
      rows.map((r) => ({
        ...r,
        clientId: r.id,
        collector: r.collectedBy,
        flags: [
          r.isEpf,
          r.isEtf,
          r.isAswesuma,
          r.isSamurdhi,
          r.hasSpecialNeeds,
        ],
      })),
      fixes,
      duplicates,
    ).filter((item) => reviewable.has(item.clientId));
    return { items, truncated: rows.length === MAX_CANDIDATES };
  }

  async queue(user: ScopeContext, query: QueueQueryDto) {
    const { items, truncated } = await this.ranked(user, daysAgo(query.days));
    const top = items.slice(0, 100);
    const clients = await this.prisma.client.findMany({
      where: { id: { in: top.map((i) => i.clientId) } },
      select: { id: true, ...CLIENT_SUMMARY },
    });
    const byId = new Map(clients.map((c) => [c.id, c]));
    return {
      items: top.flatMap(({ clientId, score, reasons }) => {
        const client = byId.get(clientId);
        if (!client) return [];
        const detail = reasons.map((key) => ({ key, points: POINTS[key] }));
        return [{ id: clientId, score, reasons: detail, client }];
      }),
      total: items.length,
      truncated,
    };
  }

  /** The stored reasons are recomputed here; the browser cannot supply them. */
  async review(user: ScopeContext, clientId: string, dto: ReviewQueueDto) {
    const { items } = await this.ranked(user, daysAgo(dto.days));
    const item = items.find((i) => i.clientId === clientId);
    if (!item) throw new NotFoundException({ code: 'NOT_IN_REVIEW_QUEUE' });
    const closed =
      dto.action === 'no_action'
        ? {
          outcome: 'no_action',
          checkedBy: user.userId,
          checkedAt: new Date(),
        }
        : {};
    const { count } = await this.prisma.backCheck.createMany({
      data: [
        { clientId, reasons: item.reasons, selectedBy: user.userId, ...closed },
      ],
      skipDuplicates: true,
    });
    if (!count)
      throw new ConflictException({ code: 'BACK_CHECK_ALREADY_DONE' });
    return { ok: true };
  }
}

import {
  ConflictException,
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeService } from '../common/scope/scope.service';
import { ScopeContext } from '../common/scope/scope.types';
import {
  CompleteBackCheckDto,
  ListBackChecksDto,
  QueueQueryDto,
  ReviewQueueDto,
  SelectBackChecksDto,
} from './back-check.dto';
import { classifyDuplicateScore } from '../duplicates/duplicate-scoring';
import { POINTS, rankByRisk } from './risk';
import { selectBackChecks } from './selection';

/** Newest records considered per selection run. */
const MAX_CANDIDATES = 2000;

const CLIENT_SUMMARY = {
  name: true,
  age: true,
  phoneRaw: true,
  household: {
    select: { houseNo: true, address: true, houseLeaderName: true },
  },
} as const;

@Injectable()
export class BackCheckService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scopeService: ScopeService,
  ) {}

  /** Records in the caller's area that someone else collected. */
  private scope(user: ScopeContext) {
    return this.scopeService.combineConditions(
      this.scopeService.getClientScopeFilter(user),
      { deletedAt: null, collectedBy: { not: user.userId } },
    );
  }

  async select(user: ScopeContext, dto: SelectBackChecksDto) {
    const since = new Date(Date.now() - (dto.days ?? 14) * 86_400_000);
    const rows = await this.prisma.client.findMany({
      where: {
        AND: [
          this.scope(user),
          { collectedAt: { gte: since } },
          { backCheck: { is: null } },
        ],
      },
      select: { id: true, householdId: true, collectedBy: true },
      orderBy: { collectedAt: 'desc' },
      take: MAX_CANDIDATES,
    });
    if (!rows.length) return { selected: 0 };
    const fixes = await this.prisma.clientLocation.findMany({
      where: {
        householdId: { in: [...new Set(rows.map((r) => r.householdId))] },
      },
    });
    const picks = selectBackChecks(
      rows.map((r) => ({
        clientId: r.id,
        householdId: r.householdId,
        collector: r.collectedBy,
      })),
      fixes,
      dto.count ?? 10,
    );
    const created = await this.prisma.backCheck.createMany({
      data: picks.map((p) => ({ ...p, selectedBy: user.userId })),
      skipDuplicates: true,
    });
    return { selected: created.count };
  }

  /** No collector and no coordinates are returned: this is a list of records, not of agents. */
  async list(user: ScopeContext, query: ListBackChecksDto) {
    const done = query.status === 'done';
    const items = await this.prisma.backCheck.findMany({
      where: { outcome: done ? { not: null } : null, client: this.scope(user) },
      orderBy: [
        done ? { checkedAt: 'desc' } : { selectedAt: 'asc' },
        { id: 'asc' },
      ],
      take: 100,
      select: {
        id: true,
        reasons: true,
        selectedAt: true,
        outcome: true,
        note: true,
        checkedAt: true,
        client: { select: CLIENT_SUMMARY },
      },
    });
    return { items };
  }

  /** Records what the human found. It changes nothing on the record or on any account. */
  async complete(user: ScopeContext, id: string, dto: CompleteBackCheckDto) {
    if (!user.userId) throw new ForbiddenException({ code: 'FORBIDDEN_SCOPE' });
    const found = await this.prisma.backCheck.findFirst({
      where: { id, client: this.scope(user) },
      select: { id: true },
    });
    if (!found) throw new NotFoundException({ code: 'BACK_CHECK_NOT_FOUND' });
    const { count } = await this.prisma.backCheck.updateMany({
      where: { id, outcome: null },
      data: {
        outcome: dto.outcome,
        note: dto.note?.trim() || null,
        checkedBy: user.userId,
        checkedAt: new Date(),
      },
    });
    if (!count)
      throw new ConflictException({ code: 'BACK_CHECK_ALREADY_DONE' });
    return { ok: true };
  }

  /** Unreviewed records in scope with at least one flag, highest score first. */
  private async ranked(user: ScopeContext, days = 14) {
    const since = new Date(Date.now() - days * 86_400_000);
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
    const { items, truncated } = await this.ranked(user, query.days);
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
    const { items } = await this.ranked(user, dto.days);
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

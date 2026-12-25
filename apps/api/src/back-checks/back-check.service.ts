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
  SelectBackChecksDto,
} from './back-check.dto';
import { selectBackChecks } from './selection';

/** Newest records considered per selection run. */
const MAX_CANDIDATES = 2000;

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
        client: {
          select: {
            name: true,
            age: true,
            phoneRaw: true,
            household: {
              select: { houseNo: true, address: true, houseLeaderName: true },
            },
          },
        },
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
}

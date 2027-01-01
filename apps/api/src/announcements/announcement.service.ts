import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeContext, UserRole } from '../common/scope/scope.types';
import { CreateAnnouncementDto } from './announcement.dto';
import { repeatedMistakes } from './repeated';

const DAY = 86_400_000;

@Injectable()
export class AnnouncementService {
  constructor(private readonly prisma: PrismaService) { }

  private async areaOf(user: ScopeContext) {
    if (user.role === UserRole.sda) return { dsId: user.dsId ?? null, gnId: null };
    let gnId = user.gnId ?? null;
    if (!gnId && user.teamId) {
      gnId = (await this.prisma.team.findUnique({ where: { id: user.teamId } }))?.gnId ?? null;
    }
    const gn = gnId ? await this.prisma.gnDivision.findUnique({ where: { id: gnId } }) : null;
    return { dsId: gn?.dsId ?? null, gnId };
  }

  async list(user: ScopeContext) {
    let where: object = {};
    if (user.role !== UserRole.super_admin) {
      const { dsId, gnId } = await this.areaOf(user);
      if (!dsId) return [];
      // An SDA sees everything sent within the division; field users see their area and division-wide notes.
      where = user.role === UserRole.sda ? { dsId } : { dsId, OR: [{ gnId: null }, { gnId }] };
    }
    const rows = await this.prisma.announcement.findMany({
      where: { ...where, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, gnId: true, title: true, body: true, createdAt: true },
    });
    const reads = await this.prisma.announcementRead.findMany({
      where: { announcementId: { in: rows.map((r) => r.id) } },
      select: { announcementId: true, userId: true },
    });
    const sender = user.role === UserRole.sda || user.role === UserRole.super_admin;
    return rows.map((r) => {
      const seen = reads.filter((x) => x.announcementId === r.id);
      return {
        ...r,
        read: seen.some((x) => x.userId === user.userId),
        ...(sender ? { readCount: seen.length } : {}),
      };
    });
  }

  /** Only announcements addressed to the caller can be marked, and marking twice is harmless. */
  async markRead(user: ScopeContext, id: string) {
    if (!(await this.list(user)).some((a) => a.id === id)) return { ok: false };
    await this.prisma.announcementRead.createMany({
      data: [{ announcementId: id, userId: user.userId }],
      skipDuplicates: true,
    });
    return { ok: true };
  }

  async suggestions(user: ScopeContext) {
    const dsId = user.role === UserRole.sda ? user.dsId : undefined;
    if (user.role === UserRole.sda && !dsId) throw new ForbiddenException({ code: 'FORBIDDEN_SCOPE' });
    const checks = await this.prisma.backCheck.findMany({
      where: {
        returnReason: { not: null },
        checkedAt: { gte: new Date(Date.now() - 30 * DAY) },
        client: { deletedAt: null, ...(dsId ? { dsId } : {}) },
      },
      select: { returnReason: true, client: { select: { gnId: true } } },
    });
    const since = new Date(Date.now() - 30 * DAY);
    const mistakes = checks.map((c) => ({ gnId: c.client.gnId, reason: c.returnReason! }));

    const duplicates = await this.prisma.duplicateCandidate.findMany({
      where: {
        status: { not: 'dismissed' },
        createdAt: { gte: since },
        clientARecord: { deletedAt: null },
        clientBRecord: { deletedAt: null },
        ...(dsId
          ? { OR: [{ clientARecord: { dsId } }, { clientBRecord: { dsId } }] }
          : {}),
      },
      select: {
        clientARecord: { select: { gnId: true, dsId: true, createdAt: true } },
        clientBRecord: { select: { gnId: true, dsId: true, createdAt: true } },
      },
    });
    // The later entry is the one that repeated an existing record.
    for (const { clientARecord: x, clientBRecord: y } of duplicates) {
      const later = x.createdAt > y.createdAt ? x : y;
      // A pair can cross divisions; it counts only where the repeat was entered.
      if (dsId && later.dsId !== dsId) continue;
      mistakes.push({ gnId: later.gnId, reason: 'duplicate_record' });
    }

    const logs = await this.prisma.syncLog.findMany({
      where: { status: 'rejected', createdAt: { gte: since } },
      select: { details: true },
    });
    const inScope = dsId
      ? new Set((await this.prisma.gnDivision.findMany({ where: { dsId }, select: { id: true } })).map((g) => g.id))
      : null;
    const counted = new Set<string>();
    for (const log of logs) {
      const items = (log.details as { rejected?: { id: string; gnId: string; code: string }[] } | null)?.rejected ?? [];
      for (const r of items) {
        // A phone retries a rejected record, so count each record and code once.
        const key = `${r.id}|${r.code}`;
        if (counted.has(key) || (inScope && !inScope.has(r.gnId))) continue;
        counted.add(key);
        mistakes.push({ gnId: r.gnId, reason: `sync_${r.code.toLowerCase()}` });
      }
    }
    const repeated = repeatedMistakes(mistakes);
    const areas = await this.prisma.gnDivision.findMany({
      where: dsId ? { dsId } : {}, // no dsId means super admin: any area
      select: { id: true, gnNumber: true, gnName: true },
      orderBy: { gnName: 'asc' },
    });
    return { repeated, areas };
  }

  async create(user: ScopeContext, dto: CreateAnnouncementDto) {
    const title = dto.title.trim();
    const body = dto.body.trim();
    if (!title || !body) throw new BadRequestException({ code: 'EMPTY_ANNOUNCEMENT' });
    const gn = dto.gnId ? await this.prisma.gnDivision.findUnique({ where: { id: dto.gnId } }) : null;
    if (dto.gnId && !gn) throw new BadRequestException({ code: 'UNKNOWN_AREA' });
    const dsId = user.role === UserRole.sda ? user.dsId : gn?.dsId;
    if (!dsId || (gn && gn.dsId !== dsId)) throw new ForbiddenException({ code: 'FORBIDDEN_SCOPE' });
    return this.prisma.announcement.create({
      data: { dsId, gnId: gn?.id ?? null, title, body, createdBy: user.userId, expiresAt: new Date(Date.now() + 14 * DAY) },
    });
  }

  /** Withdraws a correction that was sent in error. */
  async remove(user: ScopeContext, id: string) {
    const own = user.role === UserRole.sda ? { dsId: user.dsId ?? '' } : {};
    const { count } = await this.prisma.announcement.deleteMany({ where: { id, ...own } });
    return { removed: count };
  }
}

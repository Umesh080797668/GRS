import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SecurityEventsService } from '../common/security/security-events.service';

export interface SessionView {
  id: string; // token family id
  clientType: string | null;
  deviceId: string | null;
  userAgent: string | null;
  ipMasked: string | null;
  createdAt: Date;
  lastUsedAt: Date | null;
  current: boolean;
}

function maskIp(ip?: string | null): string | null {
  if (!ip) return null;
  if (ip.includes(':')) return ip.split(':').slice(0, 3).join(':') + ':…';
  const p = ip.split('.');
  return p.length === 4 ? `${p[0]}.${p[1]}.${p[2]}.•` : null;
}

/** Lets users (and admins) see and end signed-in devices. One session = one refresh-token family. */
@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: SecurityEventsService,
  ) { }

  async list(profileId: string, currentFamilyId?: string): Promise<SessionView[]> {
    const rows = await this.prisma.refreshToken.findMany({
      where: { profileId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        familyId: true,
        clientType: true,
        deviceId: true,
        userAgent: true,
        createdIp: true,
        createdAt: true,
        lastUsedAt: true,
      },
    });
    const byFamily = new Map<string, SessionView>();
    for (const r of rows) {
      const id = r.familyId ?? r.id;
      if (byFamily.has(id)) continue; // newest token of the family
      byFamily.set(id, {
        id,
        clientType: r.clientType,
        deviceId: r.deviceId,
        userAgent: r.userAgent,
        ipMasked: maskIp(r.createdIp),
        createdAt: r.createdAt,
        lastUsedAt: r.lastUsedAt,
        current: id === currentFamilyId,
      });
    }
    return [...byFamily.values()];
  }

  async revoke(profileId: string, familyId: string, actorId = profileId): Promise<void> {
    const res = await this.prisma.refreshToken.updateMany({
      where: { profileId, revokedAt: null, OR: [{ familyId }, { id: familyId }] },
      data: { revokedAt: new Date() },
    });
    if (res.count === 0) throw new NotFoundException({ code: 'SESSION_NOT_FOUND' });
    await this.events.record({
      type: 'session_revoked',
      profileId,
      meta: { familyId, by: actorId === profileId ? 'self' : 'admin' },
    });
  }

  async revokeOthers(profileId: string, keepFamilyId?: string): Promise<number> {
    const res = await this.prisma.refreshToken.updateMany({
      where: {
        profileId,
        revokedAt: null,
        ...(keepFamilyId ? { NOT: { OR: [{ familyId: keepFamilyId }, { id: keepFamilyId }] } } : {}),
      },
      data: { revokedAt: new Date() },
    });
    if (res.count > 0) {
      await this.events.record({ type: 'session_revoked', profileId, meta: { others: res.count } });
    }
    return res.count;
  }

  /** Family of a presented refresh token (used to mark the current session). */
  async familyOfToken(rawHash: string): Promise<string | undefined> {
    const row = await this.prisma.refreshToken.findFirst({
      where: { tokenHash: rawHash },
      select: { id: true, familyId: true },
    });
    return row ? (row.familyId ?? row.id) : undefined;
  }
}

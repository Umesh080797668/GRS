import { Injectable, NotFoundException } from '@nestjs/common';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { SecurityEventsService } from '../common/security/security-events.service';
import { DeviceKind, parseDeviceInfo } from './device-info';

export interface SessionView {
  id: string; // token family id
  clientType: string | null;
  deviceId: string | null;
  userAgent: string | null;
  ipMasked: string | null;
  createdAt: Date;
  lastUsedAt: Date | null;
  current: boolean;
  /** Readable device details parsed from the User-Agent. */
  deviceName: string;
  deviceKind: DeviceKind;
  os: string | null;
  browser: string | null;
  appVersion: string | null;
  /** When this device first signed in (start of the refresh-token family). */
  signedInAt: Date;
}

/** Stable family id for one browser or app install of one user (no cross-user collisions). */
export function deviceFamilyId(profileId: string, clientType: string, deviceKey: string): string {
  const h = crypto.createHash('sha256').update(`${profileId}|${clientType}|${deviceKey}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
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
    // Rotation replaces tokens, so the first sign-in is the oldest token of the family.
    const familyIds = [...new Set(rows.map((r) => r.familyId).filter((f): f is string => !!f))];
    const firstSeen = new Map<string, Date>();
    if (familyIds.length > 0) {
      const history = await this.prisma.refreshToken.findMany({
        // Only the live chain: rotated tokens and still-active ones, not sign-outs of earlier logins.
        where: {
          profileId,
          familyId: { in: familyIds },
          OR: [{ revokedAt: null }, { replacedBy: { not: null } }],
        },
        orderBy: { createdAt: 'asc' },
        select: { familyId: true, createdAt: true },
      });
      for (const h of history) {
        if (h.familyId && !firstSeen.has(h.familyId)) firstSeen.set(h.familyId, h.createdAt);
      }
    }
    const byFamily = new Map<string, SessionView>();
    for (const r of rows) {
      const id = r.familyId ?? r.id;
      if (byFamily.has(id)) continue; // newest token of the family
      const info = parseDeviceInfo(r.userAgent, r.clientType);
      byFamily.set(id, {
        id,
        clientType: r.clientType,
        deviceId: r.deviceId,
        userAgent: r.userAgent,
        ipMasked: maskIp(r.createdIp),
        createdAt: r.createdAt,
        lastUsedAt: r.lastUsedAt,
        current: id === currentFamilyId,
        deviceName: info.name,
        deviceKind: info.kind,
        os: info.os,
        browser: info.browser,
        appVersion: info.appVersion,
        signedInAt: firstSeen.get(id) ?? r.createdAt,
      });
    }
    return [...byFamily.values()];
  }

  /**
   * Puts a freshly issued sign-in into the family of the browser/app it came from and
   * ends that device's earlier sign-ins, so one device shows up once however often it
   * signs in, switches area or changes password.
   */
  async bindToDevice(
    profileId: string,
    rawRefreshToken: string,
    clientType: string,
    deviceKey: string,
  ): Promise<void> {
    const tokenHash = crypto.createHash('sha256').update(rawRefreshToken).digest('hex');
    const token = await this.prisma.refreshToken.findFirst({
      where: { tokenHash, profileId },
      select: { id: true, familyId: true },
    });
    if (!token) return;
    const target = deviceFamilyId(profileId, clientType, deviceKey);
    if ((token.familyId ?? token.id) === target) return;
    await this.prisma.refreshToken.update({ where: { id: token.id }, data: { familyId: target } });
    await this.prisma.refreshToken.updateMany({
      where: { profileId, familyId: target, revokedAt: null, NOT: { id: token.id } },
      data: { revokedAt: new Date() },
    });
  }

  async revoke(profileId: string, familyId: string, actorId = profileId): Promise<void> {
    const res = await this.prisma.refreshToken.updateMany({
      where: { profileId, revokedAt: null, OR: [{ familyId }, { id: familyId }] },
      data: { revokedAt: new Date(), replacedBy: null },
    });
    if (res.count === 0) throw new NotFoundException({ code: 'SESSION_NOT_FOUND' });
    await this.prisma.refreshToken.updateMany({
      where: { profileId, OR: [{ familyId }, { id: familyId }], replacedBy: { not: null } },
      data: { replacedBy: null },
    });
    await this.events.record({
      type: 'session_revoked',
      profileId,
      meta: { familyId, by: actorId === profileId ? 'self' : 'admin' },
    });
  }

  async revokeOthers(profileId: string, keepFamilyId?: string): Promise<number> {
    const filter = {
      profileId,
      ...(keepFamilyId ? { NOT: { OR: [{ familyId: keepFamilyId }, { id: keepFamilyId }] } } : {}),
    };
    const res = await this.prisma.refreshToken.updateMany({
      where: { ...filter, revokedAt: null },
      data: { revokedAt: new Date(), replacedBy: null },
    });
    await this.prisma.refreshToken.updateMany({
      where: { ...filter, replacedBy: { not: null } },
      data: { replacedBy: null },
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

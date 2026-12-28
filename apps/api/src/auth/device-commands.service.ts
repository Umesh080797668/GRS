import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SecurityEventsService } from '../common/security/security-events.service';
import type { ScopeContext } from '../common/scope/scope.types';
import { SessionsService } from './sessions.service';
import type {
  DeviceCommandName,
  IntegritySignal,
} from './dto/device-command.dto';

export interface DeviceCommandView {
  id: string;
  command: DeviceCommandName;
  device_id: string | null;
  issued_at: string;
  expires_at: string;
  acked_at: string | null;
}

interface DeviceCommandRow {
  id: string;
  command: string;
  deviceId: string | null;
  issuedAt: Date;
  expiresAt: Date;
  ackedAt: Date | null;
}

const toView = (r: DeviceCommandRow): DeviceCommandView => ({
  id: r.id,
  command: r.command as DeviceCommandName,
  device_id: r.deviceId,
  issued_at: r.issuedAt.toISOString(),
  expires_at: r.expiresAt.toISOString(),
  acked_at: r.ackedAt ? r.ackedAt.toISOString() : null,
});

/**
 * Remote lock / wipe for lost or compromised devices, plus the tamper signal the app reports about itself.
 *
 * Delivery model: the command waits in `device_commands` until the device next contacts the API (the app polls on
 * start-up and after every sync), executes it locally, then acknowledges. A wipe therefore cannot reach a device that
 * never goes online again; see docs/security/mobile-hardening.md for the offline-expiry mitigation.
 */
@Injectable()
export class DeviceCommandsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: SecurityEventsService,
    private readonly sessions: SessionsService,
  ) { }

  /** Admin: queue a command. Idempotent — an identical un-acknowledged, unexpired command is returned instead. */
  async issue(
    actor: ScopeContext,
    profileId: string,
    input: {
      command: DeviceCommandName;
      deviceId?: string;
      reason?: string;
      revokeSessions?: boolean;
    },
  ): Promise<DeviceCommandView> {
    const target = await this.prisma.profile.findUnique({
      where: { id: profileId },
      select: { id: true },
    });
    if (!target) {
      throw new NotFoundException({
        code: 'ACCOUNT_NOT_FOUND',
        message: 'Account not found',
      });
    }

    const deviceId = input.deviceId ?? null;
    const existing = await this.prisma.deviceCommand.findFirst({
      where: {
        profileId,
        deviceId,
        command: input.command,
        ackedAt: null,
        // A command some phone has already run is not "still waiting": issuing again must reach that phone too.
        ackedDeviceIds: { isEmpty: true },
        expiresAt: { gt: new Date() },
      },
    });
    if (existing) {
      // "Sign out everywhere" must still happen when the command itself was queued earlier.
      if (input.revokeSessions) await this.sessions.revokeOthers(profileId);
      return toView(existing);
    }

    const row = await this.prisma.deviceCommand.create({
      data: {
        profileId,
        deviceId,
        command: input.command,
        reason: input.reason?.slice(0, 200) ?? null,
        issuedBy: actor.userId,
      },
    });

    await this.events.record({
      type: 'device_command_issued',
      profileId,
      meta: {
        command: input.command,
        deviceId,
        actor: actor.userId,
        commandId: row.id,
        revokeSessions: !!input.revokeSessions,
      },
    });

    if (input.revokeSessions) {
      await this.sessions.revokeOthers(profileId);
    }
    return toView(row);
  }

  /** Device: commands waiting for this account on this installation (or addressed to all of its devices). */
  async pendingFor(
    profileId: string,
    deviceId?: string,
  ): Promise<DeviceCommandView[]> {
    const rows = await this.prisma.deviceCommand.findMany({
      where: {
        profileId,
        ackedAt: null,
        expiresAt: { gt: new Date() },
        OR: deviceId
          ? [{ deviceId: null }, { deviceId }]
          : [{ deviceId: null }],
        ...(deviceId ? { NOT: { ackedDeviceIds: { has: deviceId } } } : {}),
      },
      orderBy: { issuedAt: 'asc' },
    });
    if (!deviceId || !rows.some((r) => r.command === 'lock')) {
      return rows.map(toView);
    }

    // A lock only asks for a fresh sign-in. An installation whose first sign-in came after it was issued (the app was
    // reinstalled, or the phone is new) has already done that. A wipe is still delivered to every installation.
    const first = await this.prisma.userSession.findFirst({
      where: { profileId, deviceId: `mobile-${deviceId}` },
      orderBy: { startedAt: 'asc' },
      select: { startedAt: true },
    });
    return rows
      .filter((r) => r.command !== 'lock' || !first || first.startedAt <= r.issuedAt)
      .map(toView);
  }

  /** Device: confirm the command was executed. Idempotent. */
  async acknowledge(
    profileId: string,
    commandId: string,
    deviceId?: string,
  ): Promise<DeviceCommandView> {
    const row = await this.prisma.deviceCommand.findFirst({
      where: { id: commandId, profileId },
    });
    if (!row) {
      throw new NotFoundException({
        code: 'DEVICE_COMMAND_NOT_FOUND',
        message: 'Command not found',
      });
    }
    if (row.ackedAt) return toView(row);
    // Account-wide commands are acknowledged per phone and stay open for the others.
    const perDevice = row.deviceId === null && !!deviceId;
    if (perDevice && row.ackedDeviceIds?.includes(deviceId)) return toView(row);

    const updated = await this.prisma.deviceCommand.update({
      where: { id: row.id },
      data: perDevice
        ? { ackedDeviceIds: { push: deviceId } }
        : { ackedAt: new Date() },
    });
    await this.events.record({
      type: 'device_command_acked',
      profileId,
      meta: {
        command: row.command,
        commandId: row.id,
        deviceId: deviceId ?? row.deviceId,
      },
    });
    return toView(updated);
  }

  /**
   * Device: report integrity signals (root/tamper indicators). Recorded as a security event for administrators to
   * review; it never blocks the user — the server stays the authority via JWT, scope and row-level security.
   */
  async reportIntegrity(
    profileId: string,
    input: {
      deviceId: string;
      signals: IntegritySignal[];
      appVersion?: string;
    },
    ctx: { ip?: string | null; userAgent?: string | null } = {},
  ): Promise<{ recorded: boolean }> {
    const signals = [...new Set(input.signals)];
    if (signals.length === 0) return { recorded: false };
    await this.events.record({
      type: 'device_integrity_flagged',
      profileId,
      ip: ctx.ip ?? null,
      userAgent: ctx.userAgent ?? null,
      meta: {
        deviceId: input.deviceId,
        signals,
        appVersion: input.appVersion ?? null,
      },
    });
    return { recorded: true };
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Administrator views (used by the dashboard's Device security page)
  // ---------------------------------------------------------------------------------------------------------------

  /** Command history for an account, newest first. */
  async listForAccount(
    profileId: string,
    limit = 50,
  ): Promise<DeviceCommandHistoryView[]> {
    const rows = await this.prisma.deviceCommand.findMany({
      where: { profileId },
      orderBy: { issuedAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 200),
    });
    return rows.map((r) => ({
      ...toView(r),
      reason: r.reason,
      issued_by: r.issuedBy,
      status: r.ackedAt
        ? 'acknowledged'
        : r.expiresAt.getTime() >= Date.now()
          ? 'pending'
          : r.ackedDeviceIds?.length
            ? 'acknowledged'
            : 'expired',
    }));
  }

  /**
   * Phones this account has signed in from, derived from session records (`mobile-<installation id>`). Lets an
   * administrator target a lock/wipe at one phone. Older app versions report the constant `mobile-device`, which has no
   * installation id and can only be addressed by an account-wide command.
   */
  async devicesForAccount(profileId: string): Promise<AccountDeviceView[]> {
    const sessions = await this.prisma.userSession.findMany({
      where: { profileId, clientType: 'mobile', deviceId: { not: null } },
      orderBy: { lastActiveAt: 'desc' },
      take: 200,
    });
    const byDevice = new Map<string, AccountDeviceView>();
    for (const s of sessions) {
      const deviceId = s.deviceId as string;
      const existing = byDevice.get(deviceId);
      if (existing) {
        existing.sessions += 1;
        if (!s.endedAt) existing.active = true;
        continue;
      }
      byDevice.set(deviceId, {
        session_device_id: deviceId,
        install_id:
          deviceId.startsWith('mobile-') &&
            deviceId.length > 7 &&
            deviceId !== 'mobile-device'
            ? deviceId.slice(7)
            : null,
        last_active_at: s.lastActiveAt.toISOString(),
        active: !s.endedAt,
        sessions: 1,
      });
    }
    return [...byDevice.values()];
  }

  /** Recent lock/wipe and integrity events across all accounts. */
  async recentDeviceEvents(limit = 100): Promise<DeviceEventView[]> {
    const rows = await this.prisma.securityEvent.findMany({
      where: {
        eventType: {
          in: [
            'device_integrity_flagged',
            'device_command_issued',
            'device_command_acked',
          ],
        },
      },
      orderBy: { at: 'desc' },
      take: Math.min(Math.max(limit, 1), 200),
    });
    const ids = [
      ...new Set(rows.map((r) => r.profileId).filter((x): x is string => !!x)),
    ];
    const profiles = ids.length
      ? await this.prisma.profile.findMany({
        where: { id: { in: ids } },
        select: { id: true, userCode: true },
      })
      : [];
    const codes = new Map(profiles.map((p) => [p.id, p.userCode]));
    return rows.map((r) => ({
      id: r.id,
      type: r.eventType,
      profile_id: r.profileId,
      user_code: r.profileId ? (codes.get(r.profileId) ?? null) : null,
      at: r.at.toISOString(),
      meta: (r.meta ?? {}) as Record<string, unknown>,
    }));
  }
}

export interface DeviceCommandHistoryView extends DeviceCommandView {
  reason: string | null;
  issued_by: string | null;
  status: 'pending' | 'acknowledged' | 'expired';
}

export interface AccountDeviceView {
  /** The device id stored on sessions (`mobile-<installation id>` or the legacy constant). */
  session_device_id: string;
  /** The installation id to pass as `device_id` when issuing a command; null for legacy app versions. */
  install_id: string | null;
  last_active_at: string;
  active: boolean;
  sessions: number;
}

export interface DeviceEventView {
  id: string;
  type: string;
  profile_id: string | null;
  user_code: string | null;
  at: string;
  meta: Record<string, unknown>;
}

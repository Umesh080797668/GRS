import { Injectable, Logger } from '@nestjs/common';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailService } from '../../email/email.service';
import { SecurityEventsService } from './security-events.service';

export function deviceFingerprint(
  profileId: string,
  clientType: string | undefined,
  deviceId: string | undefined,
  userAgent: string | undefined,
): string {
  // Without a device id fall back to a coarse browser family (versions stripped)
  // so a routine browser update does not look like a new device.
  const family = (userAgent || 'unknown').toLowerCase().replace(/[\d._]+/g, '').slice(0, 80);
  return crypto
    .createHash('sha256')
    .update(`${profileId}|${clientType || 'web'}|${deviceId || family}`)
    .digest('hex');
}

/**
 * Remembers which devices a user signs in from. A sign-in from a device that is
 * new (and not the user's very first) is logged as a security event and, when the
 * account has a verified email, announced by email.
 */
@Injectable()
export class DeviceTrackingService {
  private readonly logger = new Logger(DeviceTrackingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: SecurityEventsService,
    private readonly email: EmailService,
  ) { }

  async noteLogin(input: {
    profile: { id: string; email?: string | null; preferredLanguage?: string | null };
    clientType?: string;
    deviceId?: string;
    ip?: string;
    userAgent?: string;
  }): Promise<{ isNew: boolean }> {
    try {
      const { profile } = input;
      const fingerprint = deviceFingerprint(profile.id, input.clientType, input.deviceId, input.userAgent);
      const existing = await this.prisma.loginDevice.findUnique({
        where: { profileId_fingerprint: { profileId: profile.id, fingerprint } },
      });
      const now = new Date();
      if (existing) {
        await this.prisma.loginDevice.update({
          where: { id: existing.id },
          data: { lastSeenAt: now, lastIp: input.ip?.slice(0, 45) },
        });
        return { isNew: false };
      }
      const known = await this.prisma.loginDevice.count({ where: { profileId: profile.id } });
      await this.prisma.loginDevice.create({
        data: {
          profileId: profile.id,
          fingerprint,
          label: `${input.clientType || 'web'}${input.deviceId ? ` ${input.deviceId.slice(0, 8)}` : ''}`.slice(0, 120),
          lastIp: input.ip?.slice(0, 45),
        },
      });
      if (known > 0) {
        await this.events.record({
          type: 'login_new_device',
          profileId: profile.id,
          ip: input.ip,
          userAgent: input.userAgent,
          meta: { clientType: input.clientType },
        });
        if (profile.email) {
          void this.email
            .sendSecurityNotice(
              profile.email,
              'New sign-in to your GRS account',
              `Your GRS account was just used to sign in from a new ${input.clientType || 'web'} device at ${now.toISOString()}.\n\nIf this was you, no action is needed. If not, change your password immediately and contact your administrator.`,
            )
            .catch(() => undefined);
        }
      }
      return { isNew: known > 0 };
    } catch (err) {
      this.logger.warn(`Device tracking skipped: ${err instanceof Error ? err.message.slice(0, 160) : 'unknown'}`);
      return { isNew: false };
    }
  }
}

import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimitService } from '../config/rate-limit.service';
import { EmailService } from '../email/email.service';
import {
  DEVICE_PROBLEMS,
  DeviceArea,
  DeviceHealthService,
  DeviceProblem,
} from '../auth/device-health.service';

const COOLDOWN_S = 24 * 3600;
const LISTED = 20;
const TITLES: Record<DeviceProblem, string> = {
  silent: 'Not reporting',
  stuck: 'Records stuck on the phone',
  outdated: 'Old app version',
};

/**
 * Emails support about silent, stuck and outdated phones, at most once a day per area. Staff codes only.
 * Off unless DEVICE_ALERTS_ENABLED=true. Silence needs no traffic to happen, so `pnpm --filter api
 * device-alerts` also runs this from an external cron.
 */
@Injectable()
export class DeviceAlertService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rateLimit: RateLimitService,
    private readonly email: EmailService,
    private readonly health: DeviceHealthService,
  ) { }

  /** Returns how many areas were alerted. */
  async runIfDue(now = new Date()): Promise<number> {
    if (process.env.DEVICE_ALERTS_ENABLED !== 'true') return 0;
    let alerted = 0;
    for (const { key, area, emails } of await this.recipients()) {
      const report = await this.health.report(area, undefined, now);
      const lines = DEVICE_PROBLEMS.flatMap((problem) => {
        const codes = report.devices
          .filter((d) => d.problems.includes(problem))
          .map((d) => d.user_code);
        if (!codes.length) return [];
        const more = report.summary[problem] - Math.min(codes.length, LISTED);
        return [
          `${TITLES[problem]}: ${report.summary[problem]}`,
          `  ${codes.slice(0, LISTED).join(', ')}${more > 0 ? ` and ${more} more` : ''}`,
        ];
      });
      // Claim the cooldown only when there is something to send.
      if (!lines.length || !(await this.claim(`device-alert:${key}`))) continue;
      // One message per person, so recipients never see each other's addresses.
      await Promise.all(
        emails.map((to) =>
          this.email.sendSecurityNotice(
            to,
            'GRS alert: phones needing support',
            [...lines, 'See Device health on the dashboard.'].join('\n'),
          ),
        ),
      );
      alerted++;
    }
    return alerted;
  }

  private async recipients(): Promise<
    { key: string; area: DeviceArea; emails: string[] }[]
  > {
    const users = await this.prisma.profile.findMany({
      where: {
        role: { in: ['sda', 'dc', 'admin', 'super_admin'] },
        isActive: true,
        email: { not: null },
      },
      select: { role: true, email: true, dsId: true, districtId: true },
    });
    const groups = new Map<
      string,
      { key: string; area: DeviceArea; emails: string[] }
    >();
    for (const u of users) {
      let key = 'national';
      let area: DeviceArea = {};
      if (u.role === 'sda') {
        if (!u.dsId) continue;
        key = `sda:${u.dsId}`;
        area = { dsId: u.dsId };
      } else if (u.role === 'dc') {
        if (!u.districtId) continue;
        key = `dc:${u.districtId}`;
        area = { districtId: u.districtId };
      }
      const group = groups.get(key) ?? { key, area, emails: [] };
      group.emails.push(u.email!);
      groups.set(key, group);
    }
    return [...groups.values()];
  }

  private async claim(key: string): Promise<boolean> {
    return (
      await this.rateLimit.checkRateLimit(`maintenance:${key}`, 1, COOLDOWN_S)
    ).allowed;
  }
}

import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimitService } from '../config/rate-limit.service';
import { EmailService } from '../email/email.service';

const DAY_MS = 86_400_000;
/** Sri Lanka is UTC+05:30 all year. */
const SL_OFFSET_MS = 5.5 * 3_600_000;
const SEND_FROM_HOUR = 7;
const ALERT_WINDOW_MS = 3_600_000;
const ALERT_COOLDOWN_S = 6 * 3600;

type Area = { dsId: string } | { districtId: string };
interface Rejection { id: string; gnId: string; code: string }

/**
 * Emails DS (sda) and district (dc) users about their own area. Totals and error codes only,
 * never names or other record fields. Off unless DAILY_REPORTS_ENABLED=true.
 */
@Injectable()
export class DailyReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rateLimit: RateLimitService,
    private readonly email: EmailService,
  ) { }

  async runIfDue(now = new Date()): Promise<void> {
    if (process.env.DAILY_REPORTS_ENABLED !== 'true') return;
    await this.dailySummary(now);
    await this.syncAlert(now);
  }

  /** Yesterday's totals, sent once per day after 07:00 Sri Lanka time. */
  private async dailySummary(now: Date): Promise<void> {
    const local = new Date(now.getTime() + SL_OFFSET_MS);
    if (local.getUTCHours() < SEND_FROM_HOUR) return;
    const today = local.toISOString().slice(0, 10);
    if (!(await this.claim(`daily-report:${today}`, 86_400))) return;

    const end = new Date(Date.parse(`${today}T00:00:00Z`) - SL_OFFSET_MS);
    const start = new Date(end.getTime() - DAY_MS);
    const day = new Date(start.getTime() + SL_OFFSET_MS).toISOString().slice(0, 10);
    const rejected = await this.rejections(start, end);
    const range = { gte: start, lt: end };

    for (const { area, emails } of await this.recipients()) {
      const [households, people] = await Promise.all([
        this.prisma.household.count({ where: { ...area, deletedAt: null, createdAt: range } }),
        this.prisma.client.count({ where: { ...area, deletedAt: null, collectedAt: range } }),
      ]);
      await this.send(emails, `GRS daily summary ${day}`, [
        `Totals for your area on ${day}:`,
        `Households registered: ${households}`,
        `People recorded: ${people}`,
        `Records rejected at sync: ${rejected(area).length}`,
      ]);
    }
  }

  /** Alerts an area when its rejected records in the last hour reach the threshold. */
  private async syncAlert(now: Date): Promise<void> {
    const threshold = Number(process.env.SYNC_ALERT_THRESHOLD) || 20;
    const rejected = await this.rejections(new Date(now.getTime() - ALERT_WINDOW_MS), now);

    for (const { key, area, emails } of await this.recipients()) {
      const list = rejected(area);
      // Claim the cooldown only when there is something to send.
      if (list.length < threshold || !(await this.claim(`sync-alert:${key}`, ALERT_COOLDOWN_S))) continue;
      const codes = new Map<string, number>();
      for (const r of list) codes.set(r.code, (codes.get(r.code) ?? 0) + 1);
      await this.send(emails, 'GRS alert: sync rejections', [
        `${list.length} records from your area were rejected at sync in the last hour.`,
        ...[...codes].map(([code, n]) => `${code}: ${n}`),
      ]);
    }
  }

  /** Rejected records in a period, counted once each however often a phone retried. */
  private async rejections(from: Date, to: Date): Promise<(area: Area) => Rejection[]> {
    const logs = await this.prisma.syncLog.findMany({
      where: { status: 'rejected', createdAt: { gte: from, lt: to } },
      select: { details: true },
    });
    const unique = new Map<string, Rejection>();
    for (const log of logs) {
      const items = (log.details as { rejected?: Rejection[] } | null)?.rejected ?? [];
      for (const item of items) unique.set(item.id, item);
    }
    const all = [...unique.values()];
    const gns = all.length
      ? await this.prisma.gnDivision.findMany({
        where: { id: { in: [...new Set(all.map((r) => r.gnId))] } },
        select: { id: true, dsId: true, ds: { select: { districtId: true } } },
      })
      : [];
    const byId = new Map(gns.map((g) => [g.id, g]));
    return (area) => all.filter((r) => {
      const gn = byId.get(r.gnId);
      if (!gn) return false;
      return 'dsId' in area ? gn.dsId === area.dsId : gn.ds.districtId === area.districtId;
    });
  }

  /** Active dc and sda users with an email, grouped by the area they cover. */
  private async recipients(): Promise<{ key: string; area: Area; emails: string[] }[]> {
    const users = await this.prisma.profile.findMany({
      where: { role: { in: ['dc', 'sda'] }, isActive: true, email: { not: null } },
      select: { role: true, email: true, dsId: true, districtId: true },
    });
    const groups = new Map<string, { key: string; area: Area; emails: string[] }>();
    for (const u of users) {
      const id = u.role === 'dc' ? u.districtId : u.dsId;
      if (!id || !u.email) continue;
      const key = `${u.role}:${id}`;
      const area: Area = u.role === 'dc' ? { districtId: id } : { dsId: id };
      const group = groups.get(key) ?? { key, area, emails: [] };
      group.emails.push(u.email);
      groups.set(key, group);
    }
    return [...groups.values()];
  }

  private async send(emails: string[], subject: string, lines: string[]): Promise<void> {
    // One message per person, so recipients never see each other's addresses.
    await Promise.all(emails.map((to) => this.email.sendSecurityNotice(to, subject, lines.join('\n'))));
  }

  private async claim(key: string, seconds: number): Promise<boolean> {
    return (await this.rateLimit.checkRateLimit(`maintenance:${key}`, 1, seconds)).allowed;
  }
}

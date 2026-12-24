import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { scrubText } from '../common/util/scrub-text';
import type { DiagnosticEntryDto } from './dto/device-command.dto';

const MAX_MESSAGE = 2000;
const HOURLY_CAP_PER_ACCOUNT = 200;
const MAX_AGE_MS = 30 * 24 * 3600 * 1000;
const FUTURE_SKEW_MS = 5 * 60 * 1000;

export interface DiagnosticView {
  id: string;
  user_code: string | null;
  install_id: string;
  app_version: string | null;
  category: string;
  message: string;
  occurred_at: string;
  received_at: string;
}

/**
 * Receives the scrubbed crash / ANR / error reports the mobile app uploads in the background.
 * Defence in depth: the app scrubs before upload and the API scrubs again, caps sizes and rate-limits per account.
 */
@Injectable()
export class DeviceDiagnosticsService {
  constructor(private readonly prisma: PrismaService) { }

  async ingest(
    profileId: string,
    input: {
      deviceId: string;
      appVersion?: string;
      entries: DiagnosticEntryDto[];
    },
    now: Date = new Date(),
  ): Promise<{ accepted: number }> {
    const entries = input.entries.slice(0, 20);
    if (entries.length === 0) return { accepted: 0 };

    const recent = await this.prisma.clientDiagnostic.count({
      where: {
        profileId,
        receivedAt: { gt: new Date(now.getTime() - 3600 * 1000) },
      },
    });
    if (recent + entries.length > HOURLY_CAP_PER_ACCOUNT) {
      throw new HttpException(
        {
          code: 'DIAGNOSTICS_RATE_LIMITED',
          message: 'Too many diagnostic reports; try again later',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const data = entries.map((e) => ({
      profileId,
      installId: input.deviceId.slice(0, 64),
      appVersion: input.appVersion?.slice(0, 32) ?? null,
      category: e.category.toLowerCase(),
      message: scrubText(e.message).slice(0, MAX_MESSAGE),
      occurredAt: this.clampTime(e.occurred_at, now),
    }));
    const res = await this.prisma.clientDiagnostic.createMany({ data });
    return { accepted: res.count };
  }

  async listRecent(opts: {
    limit: number;
    category?: string;
    profileId?: string;
  }): Promise<DiagnosticView[]> {
    const rows = await this.prisma.clientDiagnostic.findMany({
      where: {
        ...(opts.category ? { category: opts.category } : {}),
        ...(opts.profileId ? { profileId: opts.profileId } : {}),
      },
      orderBy: { receivedAt: 'desc' },
      take: Math.min(Math.max(opts.limit, 1), 200),
      include: { profile: { select: { userCode: true } } },
    });
    return rows.map((r) => ({
      id: r.id,
      user_code: r.profile?.userCode ?? null,
      install_id: r.installId,
      app_version: r.appVersion,
      category: r.category,
      message: r.message,
      occurred_at: r.occurredAt.toISOString(),
      received_at: r.receivedAt.toISOString(),
    }));
  }

  /** Device clocks are unreliable: anything unparseable, ancient or in the future becomes "now". */
  private clampTime(raw: string | undefined, now: Date): Date {
    const t = raw ? Date.parse(raw) : NaN;
    if (Number.isNaN(t)) return now;
    if (t < now.getTime() - MAX_AGE_MS || t > now.getTime() + FUTURE_SKEW_MS)
      return now;
    return new Date(t);
  }
}

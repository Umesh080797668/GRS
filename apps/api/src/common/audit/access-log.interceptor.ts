import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { from, Observable } from 'rxjs';
import { mergeMap } from 'rxjs/operators';
import { PrismaService } from '../../prisma/prisma.service';

/** Query values that may themselves be personal data, or are only noise. */
const REDACTED_KEYS = new Set(['search', 'cursor']);

export function redactFilters(
  query: Record<string, unknown> = {},
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === '') continue;
    out[key] = REDACTED_KEYS.has(key) ? '[set]' : String(value).slice(0, 100);
  }
  return out;
}

/** Number of items in each list of the response, e.g. { clients: 50 }. */
export function countRecords(body: unknown): Record<string, number> {
  if (Array.isArray(body)) return { items: body.length };
  const out: Record<string, number> = {};
  if (body && typeof body === 'object') {
    for (const [key, value] of Object.entries(body)) {
      if (Array.isArray(value)) out[key] = value.length;
    }
  }
  return out;
}

/**
 * Writes one access_log row for each successful read of personal records.
 * A logging failure never blocks the read; it is reported in the server log.
 * The write is awaited because serverless functions freeze after responding.
 */
@Injectable()
export class AccessLogInterceptor implements NestInterceptor {
  private readonly logger = new Logger(AccessLogInterceptor.name);

  constructor(private readonly prisma: PrismaService) { }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest();
    return next.handle().pipe(mergeMap((body) => from(this.record(req, body))));
  }

  private async record(req: any, body: unknown): Promise<unknown> {
    try {
      await this.prisma.accessLog.create({
        data: {
          userId: req.user.userId,
          role: String(req.user.role),
          route: String(req.route?.path ?? req.path).slice(0, 100),
          filters: redactFilters({ ...req.query, ...req.params }),
          counts: countRecords(body),
        },
      });
    } catch (error) {
      this.logger.warn(
        `Access log write failed: ${error instanceof Error ? error.message.slice(0, 200) : 'unknown'}`,
      );
    }
    return body;
  }
}

import type { Request } from 'express';
import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { from, Observable, throwError } from 'rxjs';
import { catchError, map, mergeMap } from 'rxjs/operators';
import { PrismaService } from '../prisma/prisma.service';
import { exceptionStatus } from '../common/filters/prisma-client-exception.filter';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** Routes never worth a row: liveness pings. */
const NEVER_LOG = ['/v1/auth/heartbeat', '/health', '/metrics'];
/** Reads of these are always recorded: the audit trail audits its own readers. */
const ALWAYS_LOG_READS = ['/v1/admin/audit'];

export interface ActionRecord {
  actorId: string;
  role: string;
  method: string;
  route: string;
  entity: string | null;
  entityId: string | null;
  status: number;
  outcome: 'success' | 'failure';
  durationMs: number;
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
}

/** `/v1/clients/:id/notes` -> `clients`. Never derived from user input, only from the route template. */
export function entityFromRoute(route: string): string | null {
  const seg = route.split('/').filter(Boolean);
  const i = seg[0] === 'v1' ? 1 : 0;
  const name = seg[i];
  return name && !name.startsWith(':') ? name.slice(0, 40) : null;
}

/** The first path parameter that is a UUID (id, clientId, teamId, ...). Free-text params are never stored. */
export function entityIdFromParams(params: Record<string, unknown> | undefined): string | null {
  for (const v of Object.values(params ?? {})) {
    if (typeof v === 'string' && UUID.test(v)) return v.toLowerCase();
  }
  return null;
}

export function shouldLogRequest(method: string, path: string, readsEnabled: boolean): boolean {
  if (NEVER_LOG.some((p) => path === p || path.startsWith(`${p}/`))) return false;
  if (MUTATING.has(method)) return true;
  if (ALWAYS_LOG_READS.some((p) => path === p || path.startsWith(`${p}/`))) return true;
  return readsEnabled && method === 'GET';
}

/**
 * Global interceptor: one `user_action_log` row per authenticated state-changing request, successful
 * or not (a refused or failed attempt is exactly what an auditor wants to see).
 *
 * Privacy: records the route template, a record id from the URL, status and timing. Never the body,
 * query string values or response. Set ACTION_LOG_READS=true to also record GET requests (access_log
 * already covers reads of personal records). Set ACTION_LOG_ENABLED=false to switch it off.
 * A logging failure never affects the request. The write is awaited because serverless functions
 * freeze once the response is sent.
 */
@Injectable()
export class ActionLogInterceptor implements NestInterceptor {
  private readonly logger = new Logger(ActionLogInterceptor.name);

  constructor(private readonly prisma: PrismaService) { }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http' || process.env.ACTION_LOG_ENABLED === 'false') return next.handle();
    const req = context.switchToHttp().getRequest();
    const actorId: unknown = req?.user?.userId;
    if (typeof actorId !== 'string') return next.handle();

    const route = String(req.route?.path ?? req.path ?? '').slice(0, 120);
    const method = String(req.method ?? '').toUpperCase();
    const path = String(req.path ?? route);
    if (!shouldLogRequest(method, path, process.env.ACTION_LOG_READS === 'true')) return next.handle();

    const started = Date.now();
    const okStatus = this.successStatus(context, method);

    return next.handle().pipe(
      mergeMap((body) => from(this.write(req, actorId, method, route, okStatus, started)).pipe(map(() => body))),
      catchError((err: unknown) => {
        // Same mapping the exception filter applies later, so the log matches the response.
        const status = exceptionStatus(err);
        return from(this.write(req, actorId, method, route, status, started)).pipe(
          mergeMap(() => throwError(() => err)),
        );
      }),
    );
  }

  private successStatus(context: ExecutionContext, method: string): number {
    const custom: unknown = Reflect.getMetadata('__httpCode__', context.getHandler());
    if (typeof custom === 'number') return custom;
    return method === 'POST' ? 201 : 200;
  }

  private async write(
    req: Request & { user?: { role?: unknown }; requestId?: string },
    actorId: string,
    method: string,
    route: string,
    status: number,
    started: number,
  ): Promise<void> {
    const headers = (req.headers ?? {}) as Record<string, unknown>;
    const ua = typeof headers['user-agent'] === 'string' ? headers['user-agent'].slice(0, 200) : null;
    const rec: ActionRecord = {
      actorId,
      role: String(req.user?.role ?? '').slice(0, 30),
      method,
      route,
      entity: entityFromRoute(route),
      entityId: entityIdFromParams(req.params),
      status,
      outcome: status < 400 ? 'success' : 'failure',
      durationMs: Math.max(0, Date.now() - started),
      ip: typeof req.ip === 'string' ? req.ip.slice(0, 45) : null,
      userAgent: ua,
      requestId: typeof req.requestId === 'string' ? req.requestId.slice(0, 64) : null,
    };
    try {
      await this.prisma.userActionLog.create({ data: rec });
    } catch (error) {
      this.logger.warn(`Action log write failed: ${error instanceof Error ? error.message.slice(0, 200) : 'unknown'}`);
    }
  }
}

import {
  CallHandler,
  ConflictException,
  ExecutionContext,
  HttpException,
  Injectable,
  NestInterceptor,
  UnprocessableEntityException,
} from '@nestjs/common';
import { HTTP_CODE_METADATA } from '@nestjs/common/constants';
import * as crypto from 'crypto';
import { from, Observable, of } from 'rxjs';
import { catchError, mergeMap } from 'rxjs/operators';
import { PrismaService } from '../../prisma/prisma.service';
import { SecurityEventsService } from '../security/security-events.service';

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const KEY_PATTERN = /^[A-Za-z0-9_\-:.]{8,100}$/;
const TTL_MS = 24 * 60 * 60 * 1000;
const LOCK_MS = 60 * 1000;

/**
 * Makes retried writes safe. A client that sends `Idempotency-Key: <uuid>` can repeat
 * the same request after a lost response and gets the ORIGINAL response back instead of
 * a duplicate record.
 *
 *  - same key + same request   -> stored response is replayed (header Idempotent-Replayed: true)
 *  - same key + different body -> 422 IDEMPOTENCY_KEY_REUSED
 *  - same key while the first request is still running -> 409 IDEMPOTENCY_IN_PROGRESS
 *  - failed requests are not stored, so a retry runs again
 *
 * Keys are scoped per user and kept for 24 hours. Requests without the header behave
 * exactly as before. Optional strictness: IDEMPOTENCY_REQUIRED_PREFIXES=/v1/sda,/v1/sync
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: SecurityEventsService,
  ) { }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest();
    const res = context.switchToHttp().getResponse();
    if (!WRITE_METHODS.has(req.method)) return next.handle();

    const header = req.headers?.['idempotency-key'];
    const key = Array.isArray(header) ? header[0] : header;
    const path = String(req.originalUrl || req.url || '').split('?')[0];

    if (!key) {
      const required = (process.env.IDEMPOTENCY_REQUIRED_PREFIXES || '')
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      if (req.user?.userId && required.some((p) => path.startsWith(p))) {
        throw new HttpException(
          { code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'Send an Idempotency-Key header on this endpoint' },
          400,
        );
      }
      return next.handle();
    }
    // Only authenticated callers can use keys (they are scoped to the user).
    const profileId: string | undefined = req.user?.userId;
    if (!profileId) return next.handle();
    if (!KEY_PATTERN.test(String(key))) {
      throw new HttpException(
        { code: 'IDEMPOTENCY_KEY_INVALID', message: 'Idempotency-Key must be 8-100 characters (letters, digits, - _ : .)' },
        400,
      );
    }
    if (String(req.headers['content-type'] || '').startsWith('multipart/')) return next.handle();

    const requestHash = crypto
      .createHash('sha256')
      .update(`${req.method}\n${path}\n${JSON.stringify(req.body ?? null)}`)
      .digest('hex');
    const successStatus: number =
      Reflect.getMetadata(HTTP_CODE_METADATA, context.getHandler()) ?? (req.method === 'POST' ? 201 : 200);

    return from(this.begin(profileId, String(key), req.method, path, requestHash)).pipe(
      mergeMap((state) => {
        if (state.kind === 'replay') {
          res.setHeader?.('Idempotent-Replayed', 'true');
          res.status?.(state.status);
          return of(state.body);
        }
        return next.handle().pipe(
          mergeMap((body) =>
            from(this.finish(profileId, String(key), successStatus, body)).pipe(mergeMap(() => of(body))),
          ),
          catchError((err) =>
            from(this.release(profileId, String(key))).pipe(
              mergeMap(() => {
                throw err;
              }),
            ),
          ),
        );
      }),
    );
  }

  private async begin(
    profileId: string,
    key: string,
    method: string,
    path: string,
    requestHash: string,
  ): Promise<{ kind: 'run' } | { kind: 'replay'; status: number; body: unknown }> {
    const now = new Date();
    try {
      await this.prisma.idempotencyKey.create({
        data: {
          profileId,
          key,
          method,
          path: path.slice(0, 200),
          requestHash,
          lockedUntil: new Date(now.getTime() + LOCK_MS),
          expiresAt: new Date(now.getTime() + TTL_MS),
        },
      });
      return { kind: 'run' };
    } catch (err: any) {
      if (err?.code !== 'P2002') throw err;
    }

    const existing = await this.prisma.idempotencyKey.findUnique({
      where: { profileId_key: { profileId, key } },
    });
    if (!existing || existing.expiresAt < now) {
      // expired or removed in between: start over
      await this.prisma.idempotencyKey.deleteMany({ where: { profileId, key } });
      return this.begin(profileId, key, method, path, requestHash);
    }
    if (existing.requestHash !== requestHash) {
      await this.events.record({ type: 'idempotency_conflict', profileId, meta: { path } });
      throw new UnprocessableEntityException({
        code: 'IDEMPOTENCY_KEY_REUSED',
        message: 'This Idempotency-Key was already used with a different request',
      });
    }
    if (existing.statusCode !== null && existing.statusCode !== undefined) {
      return { kind: 'replay', status: existing.statusCode, body: existing.responseBody };
    }
    if (existing.lockedUntil && existing.lockedUntil > now) {
      throw new ConflictException({
        code: 'IDEMPOTENCY_IN_PROGRESS',
        message: 'The original request is still being processed. Retry shortly.',
      });
    }
    // The first attempt died without finishing: take over the key.
    const taken = await this.prisma.idempotencyKey.updateMany({
      where: { profileId, key, statusCode: null, lockedUntil: existing.lockedUntil },
      data: { lockedUntil: new Date(now.getTime() + LOCK_MS) },
    });
    if (taken.count === 1) return { kind: 'run' };
    throw new ConflictException({ code: 'IDEMPOTENCY_IN_PROGRESS', message: 'Retry shortly.' });
  }

  private async finish(profileId: string, key: string, status: number, body: unknown): Promise<void> {
    if (
      body &&
      typeof body === 'object' &&
      Array.isArray((body as { results?: unknown[] }).results) &&
      (body as { results: Array<{ status?: string }> }).results.some(
        (r) => r?.status && r.status !== 'ok',
      )
    ) {
      await this.release(profileId, key);
      return;
    }
    await this.prisma.idempotencyKey.updateMany({
      where: { profileId, key },
      data: {
        statusCode: status,
        responseBody: (body === undefined ? null : JSON.parse(JSON.stringify(body))) as any,
        lockedUntil: null,
      },
    });
  }

  private async release(profileId: string, key: string): Promise<void> {
    await this.prisma.idempotencyKey.deleteMany({ where: { profileId, key } });
  }
}

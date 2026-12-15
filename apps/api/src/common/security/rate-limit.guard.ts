import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Optional,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RateLimitService } from '../../config/rate-limit.service';
import { JwtKeyService } from '../../auth/jwt-keys.service';

export const RATE_LIMIT_KEY = 'grs:rate-limit';
export const SKIP_RATE_LIMIT_KEY = 'grs:skip-rate-limit';

export interface RateLimitPolicy {
  /** Requests allowed per window. */
  limit: number;
  windowSeconds: number;
  /** Buckets are counted separately, e.g. "export" vs "api". */
  bucket?: string;
}

/**
 * Stricter limit for a controller or a single route:
 *   @RateLimit({ limit: 10, windowSeconds: 60, bucket: 'export' })
 */
export const RateLimit = (policy: RateLimitPolicy) => SetMetadata(RATE_LIMIT_KEY, policy);
export const SkipRateLimit = () => SetMetadata(SKIP_RATE_LIMIT_KEY, true);

const SKIP_PATHS = ['/health', '/metrics', '/.well-known/jwks.json'];

/**
 * Global default limiter for every route (not just login). The counters live in
 * Postgres (`rate_limits`, one atomic UPSERT per request), so the limit is shared by
 * every serverless instance without extra infrastructure.
 *
 *   RATE_LIMIT_ENABLED         = false to disable (default on)
 *   RATE_LIMIT_DEFAULT_LIMIT   = 300 requests
 *   RATE_LIMIT_DEFAULT_WINDOW  = 60 seconds
 *
 * Principal = verified user id when a valid bearer token is present, else client IP.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly rateLimit: RateLimitService,
    @Optional() private readonly keys?: JwtKeyService,
  ) { }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (process.env.RATE_LIMIT_ENABLED === 'false') return true;
    if (context.getType() !== 'http') return true;

    const handler = context.getHandler();
    const klass = context.getClass();
    if (this.reflector.getAllAndOverride<boolean>(SKIP_RATE_LIMIT_KEY, [handler, klass])) return true;

    const req = context.switchToHttp().getRequest();
    const res = context.switchToHttp().getResponse();
    const path: string = req.path || req.url || '';
    if (path === '/' || SKIP_PATHS.some((p) => path === p || path.startsWith(`${p}/`))) return true;

    const policy: RateLimitPolicy = this.reflector.getAllAndOverride<RateLimitPolicy>(RATE_LIMIT_KEY, [
      handler,
      klass,
    ]) ?? {
      limit: Number(process.env.RATE_LIMIT_DEFAULT_LIMIT) || 300,
      windowSeconds: Number(process.env.RATE_LIMIT_DEFAULT_WINDOW) || 60,
    };
    const bucket = policy.bucket ?? 'api';

    const result = await this.rateLimit.checkRateLimit(
      `g:${bucket}:${this.principal(req)}`,
      policy.limit,
      policy.windowSeconds,
    );
    res?.setHeader?.('X-RateLimit-Limit', String(result.limit));
    res?.setHeader?.('X-RateLimit-Remaining', String(result.remaining));
    if (!result.allowed) {
      res?.setHeader?.('Retry-After', String(result.retryAfter ?? policy.windowSeconds));
      this.rateLimit.throwThrottled(result.retryAfter ?? policy.windowSeconds);
    }
    return true;
  }

  private principal(req: any): string {
    const auth = req.headers?.authorization;
    if (typeof auth === 'string' && auth.startsWith('Bearer ') && this.keys) {
      const claims = this.keys.verifyToken<{ sub?: string }>(auth.slice(7).trim());
      if (claims?.sub) return `u:${claims.sub}`;
    }
    return `ip:${req.ip || req.socket?.remoteAddress || 'unknown'}`;
  }
}

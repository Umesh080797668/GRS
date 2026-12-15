import { Reflector } from '@nestjs/core';
import { RateLimit, RateLimitGuard } from './rate-limit.guard';

function ctx(path: string, handler: any = () => undefined, klass: any = class { }) {
  const headers: Record<string, string> = {};
  return {
    headers,
    context: {
      getType: () => 'http',
      getHandler: () => handler,
      getClass: () => klass,
      switchToHttp: () => ({
        getRequest: () => ({ path, headers: {}, ip: '10.0.0.1' }),
        getResponse: () => ({ setHeader: (k: string, v: string) => (headers[k] = v) }),
      }),
    } as any,
  };
}

describe('RateLimitGuard', () => {
  const svc = {
    checkRateLimit: jest.fn(),
    throwThrottled: jest.fn((s: number) => {
      throw new Error(`429:${s}`);
    }),
  };
  const guard = new RateLimitGuard(new Reflector(), svc as any);

  beforeEach(() => {
    svc.checkRateLimit.mockReset();
    delete process.env.RATE_LIMIT_ENABLED;
  });

  it('applies the global default to ordinary routes and exposes headers', async () => {
    svc.checkRateLimit.mockResolvedValue({ allowed: true, limit: 300, remaining: 299 });
    const { context, headers } = ctx('/v1/clients');
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(svc.checkRateLimit).toHaveBeenCalledWith('g:api:ip:10.0.0.1', 300, 60);
    expect(headers['X-RateLimit-Remaining']).toBe('299');
  });

  it('uses a stricter bucket from @RateLimit', async () => {
    @RateLimit({ limit: 10, windowSeconds: 60, bucket: 'export' })
    class ExportLike { }
    svc.checkRateLimit.mockResolvedValue({ allowed: true, limit: 10, remaining: 9 });
    const { context } = ctx('/v1/exports', () => undefined, ExportLike);
    await guard.canActivate(context);
    expect(svc.checkRateLimit).toHaveBeenCalledWith('g:export:ip:10.0.0.1', 10, 60);
  });

  it('returns 429 with Retry-After when the limit is exceeded', async () => {
    svc.checkRateLimit.mockResolvedValue({ allowed: false, limit: 300, remaining: 0, retryAfter: 17 });
    const { context, headers } = ctx('/v1/clients');
    await expect(guard.canActivate(context)).rejects.toThrow('429:17');
    expect(headers['Retry-After']).toBe('17');
  });

  it('skips health, metrics and the key set', async () => {
    for (const p of ['/health', '/health/ready', '/metrics', '/.well-known/jwks.json', '/']) {
      await guard.canActivate(ctx(p).context);
    }
    expect(svc.checkRateLimit).not.toHaveBeenCalled();
  });

  it('can be switched off', async () => {
    process.env.RATE_LIMIT_ENABLED = 'false';
    await guard.canActivate(ctx('/v1/clients').context);
    expect(svc.checkRateLimit).not.toHaveBeenCalled();
  });
});

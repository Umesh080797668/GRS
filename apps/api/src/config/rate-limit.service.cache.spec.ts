jest.mock('../prisma/prisma.service', () => ({
  PrismaService: class PrismaService { },
}));
import { RateLimitService } from './rate-limit.service';
import { CacheService } from '../common/cache/cache.service';
import { FakeSharedStore } from '../common/cache/fake-shared-store';

describe('RateLimitService with a shared cache store', () => {
  const OLD = process.env.RATE_LIMIT_BACKEND;
  afterEach(() => {
    if (OLD === undefined) delete process.env.RATE_LIMIT_BACKEND;
    else process.env.RATE_LIMIT_BACKEND = OLD;
  });
  const dbRow = (count: number) => [{ count, window_start: new Date() }];

  it('counts in the shared store and makes no database call', async () => {
    const prisma: any = { $queryRawUnsafe: jest.fn() };
    const svc = new RateLimitService(
      prisma,
      new CacheService({ l2: new FakeSharedStore() }),
    );
    const r1 = await svc.checkRateLimit('login:1', 2, 60);
    const r2 = await svc.checkRateLimit('login:1', 2, 60);
    const r3 = await svc.checkRateLimit('login:1', 2, 60);
    expect([r1.allowed, r2.allowed, r3.allowed]).toEqual([true, true, false]);
    expect(r1.remaining).toBe(1);
    expect(r3.retryAfter).toBeGreaterThan(0);
    expect(prisma.$queryRawUnsafe).not.toHaveBeenCalled();
  });

  it('separate keys have separate budgets', async () => {
    const svc = new RateLimitService(
      { $queryRawUnsafe: jest.fn() } as any,
      new CacheService({ l2: new FakeSharedStore() }),
    );
    await svc.checkRateLimit('a', 1, 60);
    expect((await svc.checkRateLimit('a', 1, 60)).allowed).toBe(false);
    expect((await svc.checkRateLimit('b', 1, 60)).allowed).toBe(true);
  });

  it('falls back to the database counter when the shared store is down', async () => {
    const shared = new FakeSharedStore();
    shared.failing = true;
    const prisma: any = {
      $queryRawUnsafe: jest.fn().mockResolvedValue(dbRow(1)),
    };
    const svc = new RateLimitService(prisma, new CacheService({ l2: shared }));
    const r = await svc.checkRateLimit('k', 5, 60);
    expect(r).toMatchObject({ allowed: true, remaining: 4 });
    expect(prisma.$queryRawUnsafe).toHaveBeenCalledTimes(1);
  });

  it('uses the database when there is no shared store, or when RATE_LIMIT_BACKEND=db', async () => {
    const prisma: any = {
      $queryRawUnsafe: jest.fn().mockResolvedValue(dbRow(1)),
    };
    await new RateLimitService(prisma).checkRateLimit('k', 5, 60);
    await new RateLimitService(
      prisma,
      new CacheService({ l2: null }),
    ).checkRateLimit('k', 5, 60);
    process.env.RATE_LIMIT_BACKEND = 'db';
    await new RateLimitService(
      prisma,
      new CacheService({ l2: new FakeSharedStore() }),
    ).checkRateLimit('k', 5, 60);
    expect(prisma.$queryRawUnsafe).toHaveBeenCalledTimes(3);
  });
});

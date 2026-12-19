jest.mock('../prisma/prisma.service', () => ({
  PrismaService: class PrismaService { },
}));
import { UnauthorizedException } from '@nestjs/common';
import { JwtStrategy } from './jwt.strategy';
import { CacheService } from '../common/cache/cache.service';
import { CacheModule } from '../common/cache/cache.module';
import { FakeSharedStore } from '../common/cache/fake-shared-store';
import { emitDataWrite } from '../common/cache/cache-invalidation';

describe('JwtStrategy principal cache', () => {
  const OLD = { ...process.env };
  let row: any;
  let prisma: any;
  let cache: CacheService;
  let moduleHooks: CacheModule;
  const config: any = { get: (k: string) => process.env[k] };
  const payload = (tokenVersion = 3) => ({
    sub: 'u1',
    userCode: 'x',
    role: 'dc',
    tokenVersion,
  });
  const ctx = { originalUrl: '/v1/stats/progress' };

  beforeEach(() => {
    process.env.JWT_ACCESS_SECRET = 'x'.repeat(48);
    row = {
      id: 'u1',
      role: 'dc',
      isActive: true,
      tokenVersion: 3,
      districtId: 'd1',
      dsId: null,
      gnId: null,
      teamId: null,
    };
    prisma = {
      profile: { findUnique: jest.fn(async () => (row ? { ...row } : null)) },
    };
    // tagSyncMs 0: this test is about correctness of invalidation, not about its propagation delay
    cache = new CacheService({ l2: new FakeSharedStore(), tagSyncMs: 0 });
    moduleHooks = new CacheModule(cache);
    moduleHooks.onModuleInit();
  });
  afterEach(() => {
    moduleHooks.onModuleDestroy();
    process.env = { ...OLD };
  });

  const strategy = () =>
    new JwtStrategy(config, prisma, undefined, undefined, cache);

  it('reads the database once for repeated requests by the same active user', async () => {
    const s = strategy();
    for (let i = 0; i < 5; i++) await s.validate(ctx, payload());
    expect(prisma.profile.findUnique).toHaveBeenCalledTimes(1);
  });

  it('a revocation (tokenVersion bump) takes effect on the very next request', async () => {
    const s = strategy();
    await s.validate(ctx, payload());
    row.tokenVersion = 4;
    await emitDataWrite({
      model: 'Profile',
      operation: 'update',
      args: { data: { tokenVersion: { increment: 1 } } },
      result: { id: 'u1' },
    });
    await expect(s.validate(ctx, payload(3))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(s.validate(ctx, payload(4))).resolves.toMatchObject({
      userId: 'u1',
    });
  });

  it('a deactivation takes effect on the very next request', async () => {
    const s = strategy();
    await s.validate(ctx, payload());
    row.isActive = false;
    await emitDataWrite({
      model: 'Profile',
      operation: 'update',
      args: { data: { isActive: false } },
      result: { id: 'u1' },
    });
    await expect(s.validate(ctx, payload())).rejects.toMatchObject({
      response: { code: 'ACCOUNT_DEACTIVATED' },
    });
  });

  it('a bulk deactivation (ids unknown) invalidates everyone', async () => {
    const s = strategy();
    await s.validate(ctx, payload());
    row.isActive = false;
    await emitDataWrite({
      model: 'Profile',
      operation: 'updateMany',
      args: { data: { isActive: false } },
      result: { count: 40 },
    });
    await expect(s.validate(ctx, payload())).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('never caches an inactive or missing account', async () => {
    const s = strategy();
    row.isActive = false;
    await expect(s.validate(ctx, payload())).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    row.isActive = true; // reactivated by an out-of-band change that emitted no event
    await expect(s.validate(ctx, payload())).resolves.toMatchObject({
      userId: 'u1',
    });
    row = null;
    await emitDataWrite({
      model: 'Profile',
      operation: 'delete',
      args: { where: { id: 'u1' } },
      result: { id: 'u1' },
    });
    await expect(s.validate(ctx, payload())).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('does not reject a newer token on the word of an older cached entry', async () => {
    const s = strategy();
    await s.validate(ctx, payload(3)); // cached with tokenVersion 3
    row.tokenVersion = 4; // change made out-of-band: no event, cache still says 3
    await expect(s.validate(ctx, payload(4))).resolves.toMatchObject({
      userId: 'u1',
    });
  });

  it('does not cache profile writes that are irrelevant to authorization', async () => {
    const s = strategy();
    await s.validate(ctx, payload());
    await emitDataWrite({
      model: 'Profile',
      operation: 'update',
      args: { data: { lastSeenAt: new Date() } },
      result: { id: 'u1' },
    });
    await s.validate(ctx, payload());
    expect(prisma.profile.findUnique).toHaveBeenCalledTimes(1);
  });

  it('without a shared store the principal cache is off: every request re-reads the account', async () => {
    const solo = new CacheService({ l2: null });
    const s = new JwtStrategy(config, prisma, undefined, undefined, solo);
    await s.validate(ctx, payload());
    await s.validate(ctx, payload());
    expect(prisma.profile.findUnique).toHaveBeenCalledTimes(2);
  });

  it('while the shared store is unreachable (circuit open) every request re-reads the account', async () => {
    const shared = new FakeSharedStore();
    const c = new CacheService({ l2: shared, tagSyncMs: 0 });
    const s = new JwtStrategy(config, prisma, undefined, undefined, c);
    await s.validate(ctx, payload());
    shared.failing = true;
    for (let i = 0; i < 10; i++) await c.invalidateTags(['noise']); // trips the breaker
    prisma.profile.findUnique.mockClear();
    await s.validate(ctx, payload());
    await s.validate(ctx, payload());
    expect(prisma.profile.findUnique).toHaveBeenCalledTimes(2);
  });
});

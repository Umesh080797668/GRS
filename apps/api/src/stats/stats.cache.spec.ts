jest.mock('../prisma/prisma.service', () => ({
  PrismaService: class PrismaService { },
}));
import { ForbiddenException } from '@nestjs/common';
import { StatsService } from './stats.service';
import { ScopeService } from '../common/scope/scope.service';
import { UserRole } from '../common/scope/scope.types';
import { CacheService } from '../common/cache/cache.service';
import { FakeSharedStore } from '../common/cache/fake-shared-store';

describe('StatsService progress cache', () => {
  let prisma: any;
  let cache: CacheService;
  let svc: StatsService;
  const stat = {
    housesAssigned: 10,
    housesStarted: 5,
    housesDone: 2,
    clientsCount: 7,
    epfCount: 0,
    etfCount: 0,
    aswesumaCount: 0,
    samurdhiCount: 0,
    specialNeedsCount: 0,
    refreshedAt: new Date('2026-12-01T00:00:00Z'),
  };
  const admin: any = { userId: 'a', role: UserRole.super_admin };
  const dc = (districtId: string, userId = 'dc1'): any => ({
    userId,
    role: UserRole.dc,
    districtId,
  });

  beforeEach(() => {
    delete process.env.RLS_SCOPE_ENABLED;
    prisma = {
      areaStat: {
        findUnique: jest.fn().mockResolvedValue(stat),
        findMany: jest.fn().mockResolvedValue([]),
      },
      teamStat: {
        findUnique: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
      district: { findMany: jest.fn().mockResolvedValue([]) },
      divisionalSecretariat: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(),
      },
      gnDivision: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(),
      },
      team: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
      },
    };
    cache = new CacheService({ l2: new FakeSharedStore() });
    svc = new StatsService(
      prisma,
      new ScopeService(),
      undefined,
      undefined,
      cache,
    );
  });

  it('serves repeated dashboard loads from the cache', async () => {
    const a = await svc.getProgress(admin);
    const b = await svc.getProgress(admin);
    expect(b).toEqual(JSON.parse(JSON.stringify(a)));
    expect(prisma.areaStat.findUnique).toHaveBeenCalledTimes(1);
  });

  it('authorization still runs on a cache HIT: a DC cannot read what an admin cached', async () => {
    await svc.getProgress(admin, { areaType: 'district', areaId: 'd2' }); // cached by the admin
    prisma.areaStat.findUnique.mockClear();
    await expect(
      svc.getProgress(dc('d1'), { areaType: 'district', areaId: 'd2' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      svc.getProgress(dc('d1'), { areaType: 'national', areaId: 'national' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('callers with different scope share nothing they should not', async () => {
    prisma.team.count.mockResolvedValueOnce(3).mockResolvedValueOnce(9);
    const a = await svc.getProgress(dc('d1'), {
      areaType: 'district',
      areaId: 'd1',
    });
    const b = await svc.getProgress(admin, {
      areaType: 'district',
      areaId: 'd1',
    });
    expect(a.dirtyTeamsCount).toBe(3); // filtered by the DC's district
    expect(b.dirtyTeamsCount).toBe(9); // unfiltered for the admin: separate entry
  });

  it('two DCs of the same district share an entry; another district does not', async () => {
    await svc.getProgress(dc('d1', 'x'));
    await svc.getProgress(dc('d1', 'y'));
    expect(prisma.team.count).toHaveBeenCalledTimes(1);
    await svc.getProgress(dc('d2', 'z'));
    expect(prisma.team.count).toHaveBeenCalledTimes(2);
  });

  it('with RLS enabled the entry is per user', async () => {
    const X = '11111111-1111-4111-8111-111111111111';
    const Y = '22222222-2222-4222-8222-222222222222';
    process.env.RLS_SCOPE_ENABLED = 'true';
    try {
      prisma.$transaction = (fn: any) => fn(prisma);
      prisma.$executeRaw = jest.fn();
      prisma.$executeRawUnsafe = jest.fn();
      await svc.getProgress(dc('d1', X));
      await svc.getProgress(dc('d1', X)); // hit
      expect(prisma.team.count).toHaveBeenCalledTimes(1);
      await svc.getProgress(dc('d1', Y)); // different user: must load for itself
      expect(prisma.team.count).toHaveBeenCalledTimes(2);
    } finally {
      delete process.env.RLS_SCOPE_ENABLED;
    }
  });

  it('a stats-tag invalidation (rollup finished) forces a reload', async () => {
    await svc.getProgress(admin);
    await cache.invalidateTags(['stats']);
    await svc.getProgress(admin);
    expect(prisma.areaStat.findUnique).toHaveBeenCalledTimes(2);
  });
});

jest.mock('../prisma/prisma.service', () => ({
  PrismaService: class PrismaService { },
}));
import { LookupService } from './lookup.service';
import { AreaService } from '../areas/area.service';
import { CacheService } from '../common/cache/cache.service';
import { FakeSharedStore } from '../common/cache/fake-shared-store';

const row = (code: string) => ({
  category: 'gender',
  code,
  labelEn: code,
  labelSi: code,
  labelTa: code,
  sort: 1,
  isActive: true,
});

describe('LookupService cache', () => {
  it('serves lookups from cache, refreshes after a lookups invalidation', async () => {
    const prisma: any = {
      lookupValue: { findMany: jest.fn().mockResolvedValue([row('male')]) },
    };
    const cache = new CacheService({ l2: new FakeSharedStore() });
    const svc = new LookupService(prisma, cache);
    await svc.getCategorizedLookups();
    await svc.getCategorizedLookups();
    await svc.getActiveLookupCodesByCategory();
    await svc.getActiveLookupCodesByCategory();
    expect(prisma.lookupValue.findMany).toHaveBeenCalledTimes(2); // one per distinct cached key
    prisma.lookupValue.findMany.mockResolvedValue([row('male'), row('female')]);
    await cache.invalidateTags(['lookups']);
    expect((await svc.getCategorizedLookups()).count).toBe(2);
    expect(
      (await svc.getActiveLookupCodesByCategory()).get('gender')!.has('female'),
    ).toBe(true);
  });

  it('keeps categories apart', async () => {
    const prisma: any = {
      lookupValue: { findMany: jest.fn().mockResolvedValue([row('a')]) },
    };
    const svc = new LookupService(prisma, new CacheService({ l2: null }));
    await svc.getCategorizedLookups('gender');
    await svc.getCategorizedLookups('other');
    expect(prisma.lookupValue.findMany).toHaveBeenCalledTimes(2);
  });

  it('a database failure returns the canonical fallback but does not cache it', async () => {
    const prisma: any = {
      lookupValue: {
        findMany: jest
          .fn()
          .mockRejectedValueOnce(new Error('db'))
          .mockResolvedValue([row('male')]),
      },
    };
    const svc = new LookupService(prisma, new CacheService({ l2: null }));
    const degraded = await svc.getCategorizedLookups();
    expect(degraded.count).toBeGreaterThan(1);
    const real = await svc.getCategorizedLookups();
    expect(real.count).toBe(1);
  });
});

describe('AreaService cache', () => {
  it('caches districts and refreshes on an areas invalidation', async () => {
    const prisma: any = {
      district: {
        findMany: jest.fn().mockResolvedValue([{ id: 'd1' }]),
        findUnique: jest.fn().mockResolvedValue({ id: 'd1', divisions: [] }),
      },
    };
    const cache = new CacheService({ l2: null });
    const svc = new AreaService(prisma, cache);
    await svc.getDistricts();
    await svc.getDistricts();
    await svc.getDistrictById('d1');
    await svc.getDistrictById('d1');
    expect(prisma.district.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.district.findUnique).toHaveBeenCalledTimes(1);
    await cache.invalidateTags(['areas']);
    await svc.getDistricts();
    expect(prisma.district.findMany).toHaveBeenCalledTimes(2);
  });

  it('a missing district is a 404 every time (errors are never cached)', async () => {
    const prisma: any = {
      district: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    const svc = new AreaService(prisma, new CacheService({ l2: null }));
    await expect(svc.getDistrictById('x')).rejects.toMatchObject({
      response: { code: 'DISTRICT_NOT_FOUND' },
    });
    await expect(svc.getDistrictById('x')).rejects.toBeDefined();
  });
});

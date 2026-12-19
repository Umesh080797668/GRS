import { Test } from '@nestjs/testing';
import { ReleasesService } from './releases.service';
import { PrismaService } from '../prisma/prisma.service';
import { normalizeFlavor, flavorApkAssetName } from './release-flavor';

describe('release flavors', () => {
  let service: ReleasesService;
  let prisma: any;
  const sha = 'a'.repeat(64);

  beforeEach(async () => {
    prisma = { appRelease: { findFirst: jest.fn(), create: jest.fn() } };
    const mod = await Test.createTestingModule({
      providers: [ReleasesService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = mod.get(ReleasesService);
  });

  it('normalizeFlavor defaults to full and rejects unknown values', () => {
    expect(normalizeFlavor(undefined)).toBe('full');
    expect(normalizeFlavor('')).toBe('full');
    expect(normalizeFlavor(' SDA ')).toBe('sda');
    expect(() => normalizeFlavor('../etc')).toThrow();
  });

  it('maps flavors to GitHub asset names', () => {
    expect(flavorApkAssetName('full')).toBe('app-release.apk');
    expect(flavorApkAssetName('dc')).toBe('grs-dc.apk');
  });

  it('queries only the requested flavor and caches per flavor', async () => {
    prisma.appRelease.findFirst.mockImplementation(({ where }: any) =>
      Promise.resolve({
        version: where.flavor === 'sda' ? '2.1.0' : '2.0.0',
        minSupportedVersion: '1.0.0',
        apkUrl: '/v1/releases/download',
        checksum: sha,
        releasedAt: new Date(),
      }),
    );
    const sda = await service.getLatestRelease(undefined, 'sda');
    const full = await service.getLatestRelease();
    expect(sda.version).toBe('2.1.0');
    expect(sda.apkUrl).toBe('/v1/releases/download?flavor=sda');
    expect(full.version).toBe('2.0.0');
    expect(full.apkUrl).toBe('/v1/releases/download');
    expect(prisma.appRelease.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { flavor: 'sda' } }),
    );
    // second call is served from the per-flavor cache
    await service.getLatestRelease(undefined, 'sda');
    expect(prisma.appRelease.findFirst).toHaveBeenCalledTimes(2);
  });

  it('createRelease stores the flavor', async () => {
    prisma.appRelease.create.mockImplementation(({ data }: any) =>
      Promise.resolve({ ...data, releasedAt: new Date() }),
    );
    await service.createRelease({
      version: '2.1.0',
      flavor: 'team',
      minSupportedVersion: '2.0.0',
      apkUrl:
        'https://github.com/Umesh080797668/GRS/releases/download/v2.1.0/grs-team.apk',
      sha256: sha,
    });
    expect(prisma.appRelease.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ flavor: 'team', version: '2.1.0' }),
    });
  });
});

import { UserRole } from '@prisma/client';
import {
  compareVersions,
  deviceProblems,
  DeviceHealthService,
} from './device-health.service';
import { supportArea } from './device-health.controller';

const NOW = new Date('2027-01-02T06:00:00Z');
const ago = (h: number) => new Date(NOW.getTime() - h * 3_600_000);
const LIMITS = { silentHours: 72, stuckHours: 24 };
const healthy = {
  lastSeenAt: ago(1),
  lastSyncAt: ago(1),
  queueCount: 0,
  queueSince: null,
  appVersion: '2.0.2',
};
const problems = (row: Partial<Parameters<typeof deviceProblems>[0]>) =>
  deviceProblems({ ...healthy, ...row }, '2.0.2', NOW, LIMITS);

const row = (userCode: string, installId: string, extra: object = {}) => ({
  ...healthy,
  installId,
  flavor: 'full',
  freeStorageMb: 100,
  batteryPercent: 50,
  lastErrorCode: null,
  profile: { userCode, fullName: userCode, role: 'team_member' },
  ...extra,
});

function service(rows: object[] = []) {
  const prisma = {
    $executeRaw: jest.fn().mockResolvedValue(1),
    deviceStatus: { findMany: jest.fn().mockResolvedValue(rows) },
    appRelease: {
      findMany: jest
        .fn()
        .mockResolvedValue([{ version: '2.0.2', flavor: 'full' }]),
    },
    appSetting: { findUnique: jest.fn().mockResolvedValue(null) },
  };
  return { prisma, health: new DeviceHealthService(prisma as never) };
}

describe('device fleet health', () => {
  it('compares versions numerically and ignores the build number', () => {
    expect(compareVersions('2.0.10', '2.0.9')).toBeGreaterThan(0);
    expect(compareVersions('2.0.2+6', '2.0.2')).toBe(0);
    expect(compareVersions('1.9', '2.0.0')).toBeLessThan(0);
  });

  it('flags silent, stuck and outdated phones', () => {
    expect(problems({})).toEqual([]);
    expect(problems({ lastSeenAt: ago(73) })).toEqual(['silent']);
    expect(
      problems({ queueCount: 3, queueSince: ago(25), lastSyncAt: ago(30) }),
    ).toEqual(['stuck']);
    expect(
      problems({ queueCount: 3, queueSince: ago(25), lastSyncAt: ago(2) }),
    ).toEqual([]);
    expect(
      problems({ queueCount: 3, queueSince: ago(2), lastSyncAt: null }),
    ).toEqual([]);
    expect(problems({ appVersion: '2.0.1' })).toEqual(['outdated']);
  });

  it('never fails the heartbeat, and skips a phone it cannot identify', async () => {
    const { prisma, health } = service();
    await health.record('p', { deviceId: 'mobile-device' }, {});
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
    prisma.$executeRaw.mockRejectedValue(new Error('down'));
    await expect(
      health.record('p', {}, { installId: 'a'.repeat(32) }),
    ).resolves.toBeUndefined();
  });

  it('drops values that are not codes or numbers', async () => {
    const { prisma, health } = service();
    await health.record(
      'p',
      { lastErrorCode: 'Kamal, 071 234 5678', queueCount: -4 },
      { installId: 'a'.repeat(32) },
    );
    const [call] = prisma.$executeRaw.mock.calls as unknown[][];
    const values = call.slice(1);
    expect(values).not.toContain('Kamal, 071 234 5678');
    expect(values).not.toContain(-4);
  });

  it('counts phones, and hides an old account on a shared phone unless it still holds records', async () => {
    const { health } = service([
      row('B', 'phone-1'),
      row('A', 'phone-1', { lastSeenAt: ago(100) }),
      row('C', 'phone-2', { lastSeenAt: ago(100) }),
    ]);
    const report = await health.report({}, 'silent', NOW);
    expect(report.summary).toEqual({
      total: 2,
      silent: 1,
      stuck: 0,
      outdated: 0,
    });
    expect(report.devices.map((d) => d.user_code)).toEqual(['C']);
  });

  it('asks only for the caller area', async () => {
    const { prisma, health } = service();
    await health.report(
      supportArea({ userId: 'u', role: UserRole.sda, dsId: 'ds1' }),
    );
    expect(prisma.deviceStatus.findMany.mock.calls[0][0].where).toEqual({
      profile: { isActive: true, dsId: 'ds1' },
    });
  });

  it('refuses an area officer with no area', () => {
    expect(() => supportArea({ userId: 'u', role: UserRole.dc })).toThrow();
    expect(() =>
      supportArea({ userId: 'u', role: UserRole.team_member, dsId: 'ds1' }),
    ).toThrow();
    expect(supportArea({ userId: 'u', role: UserRole.admin })).toEqual({});
  });
});

import { Test, TestingModule } from '@nestjs/testing';
import { HttpException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { AppModule } from '../app.module';
import { PrismaService } from '../prisma/prisma.service';
import { DeviceCommandsService } from './device-commands.service';
import { DeviceDiagnosticsService } from './device-diagnostics.service';
import { UserRole, type ScopeContext } from '../common/scope/scope.types';

describe('Real PostgreSQL crash-report upload and administrator device views', () => {
  let appModule: TestingModule;
  let prisma: PrismaService;
  let diag: DeviceDiagnosticsService;
  let commands: DeviceCommandsService;
  let adminId: string;
  let userId: string;
  let otherId: string;
  let userCode: string;
  let admin: ScopeContext;

  const newProfile = async (role: UserRole) =>
    prisma.profile.create({
      data: {
        userCode: `GRS${String(Math.floor(Math.random() * 9_000_000_000) + 1_000_000_000)}`,
        fullName: `Diag Test ${role}`,
        role,
        passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$dGVzdA$dGVzdA',
        preferredLanguage: 'en',
      },
    });

  beforeAll(async () => {
    appModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    prisma = appModule.get(PrismaService);
    diag = appModule.get(DeviceDiagnosticsService);
    commands = appModule.get(DeviceCommandsService);
    await prisma.$connect();
    adminId = (await newProfile(UserRole.admin)).id;
    const user = await newProfile(UserRole.team_member);
    userId = user.id;
    userCode = user.userCode;
    otherId = (await newProfile(UserRole.team_member)).id;
    admin = { userId: adminId, role: UserRole.admin };
  }, 60000);

  afterAll(async () => {
    const ids = [userId, otherId];
    await prisma.clientDiagnostic.deleteMany({
      where: { profileId: { in: ids } },
    });
    await prisma.deviceCommand.deleteMany({
      where: { profileId: { in: ids } },
    });
    await prisma.userSession.deleteMany({ where: { profileId: { in: ids } } });
    await prisma.securityEvent.deleteMany({
      where: { profileId: { in: ids } },
    });
    await prisma.profile
      .deleteMany({ where: { id: { in: [adminId, ...ids] } } })
      .catch(() => undefined);
    await prisma.$disconnect();
    await appModule?.close();
  }, 30000);

  describe('diagnostics upload', () => {
    it('scrubs personal data again on the server, normalises and bounds the entries', async () => {
      const now = new Date('2026-12-19T10:00:00Z');
      const res = await diag.ingest(
        userId,
        {
          deviceId: 'install-1',
          appVersion: '2.0.3',
          entries: [
            {
              category: 'Flutter_Error',
              message:
                'failed for nimal@example.com phone 0771234567 nic 199012345678',
            },
            {
              category: 'native_exit:anr',
              message: 'x'.repeat(5000),
              occurred_at: '2026-12-18T08:00:00Z',
            },
            {
              category: 'unhandled',
              message: 'bad clock',
              occurred_at: 'not-a-date',
            },
            {
              category: 'unhandled',
              message: 'ancient',
              occurred_at: '2001-01-01T00:00:00Z',
            },
            {
              category: 'unhandled',
              message: 'future',
              occurred_at: '2099-01-01T00:00:00Z',
            },
          ],
        },
        now,
      );
      expect(res.accepted).toBe(5);

      const rows = await prisma.clientDiagnostic.findMany({
        where: { profileId: userId },
        orderBy: { message: 'asc' },
      });
      const byMsg = (prefix: string) =>
        rows.find((r) => r.message.startsWith(prefix))!;

      const scrubbed = byMsg('failed for');
      expect(scrubbed.message).toBe(
        'failed for <email> phone <number> nic <number>',
      );
      expect(scrubbed.category).toBe('flutter_error'); // lower-cased
      expect(scrubbed.installId).toBe('install-1');
      expect(scrubbed.appVersion).toBe('2.0.3');

      expect(byMsg('xxxx').message.length).toBe(2000);
      expect(byMsg('xxxx').occurredAt.toISOString()).toBe(
        '2026-12-18T08:00:00.000Z',
      );
      // unreadable / ancient / future device clocks fall back to "now"
      for (const m of ['bad clock', 'ancient', 'future']) {
        expect(byMsg(m).occurredAt.toISOString()).toBe(now.toISOString());
      }
    });

    it('lists newest first with the account user code, and can filter by category', async () => {
      await diag.ingest(userId, {
        deviceId: 'install-2',
        entries: [{ category: 'native_exit:crash', message: 'boom' }],
      });
      const all = await diag.listRecent({ limit: 100, profileId: userId });
      expect(all.length).toBeGreaterThanOrEqual(2);
      expect(all[0].category).toBe('native_exit:crash');
      expect(all[0].user_code).toBe(userCode);
      const onlyCrash = await diag.listRecent({
        limit: 100,
        profileId: userId,
        category: 'native_exit:crash',
      });
      expect(onlyCrash.every((r) => r.category === 'native_exit:crash')).toBe(
        true,
      );
    });

    it('rate-limits an account that floods the endpoint (200 per hour)', async () => {
      await prisma.clientDiagnostic.createMany({
        data: Array.from({ length: 195 }, (_, i) => ({
          profileId: otherId,
          installId: 'flood',
          category: 'unhandled',
          message: `m${i}`,
          occurredAt: new Date(),
        })),
      });
      const entries = Array.from({ length: 10 }, (_, i) => ({
        category: 'unhandled',
        message: `n${i}`,
      }));
      await expect(
        diag.ingest(otherId, { deviceId: 'flood', entries }),
      ).rejects.toMatchObject({ status: 429 });
      await expect(
        diag.ingest(otherId, { deviceId: 'flood', entries }),
      ).rejects.toBeInstanceOf(HttpException);
      // a small batch that still fits is accepted
      await expect(
        diag.ingest(otherId, {
          deviceId: 'flood',
          entries: entries.slice(0, 5),
        }),
      ).resolves.toEqual({ accepted: 5 });
    });

    it('accepts an empty batch without touching the database', async () => {
      await expect(
        diag.ingest(userId, { deviceId: 'x', entries: [] }),
      ).resolves.toEqual({ accepted: 0 });
    });
  });

  describe('administrator device views', () => {
    it('devicesForAccount maps sessions to targetable installation ids', async () => {
      const installId = randomUUID();
      const now = new Date();
      await prisma.userSession.createMany({
        data: [
          {
            profileId: userId,
            clientType: 'mobile',
            deviceId: `mobile-${installId}`,
            lastActiveAt: now,
          },
          {
            profileId: userId,
            clientType: 'mobile',
            deviceId: `mobile-${installId}`,
            lastActiveAt: new Date(now.getTime() - 86400000),
            endedAt: now,
          },
          {
            profileId: userId,
            clientType: 'mobile',
            deviceId: 'mobile-device',
            lastActiveAt: new Date(now.getTime() - 2 * 86400000),
            endedAt: now,
          },
          {
            profileId: userId,
            clientType: 'web',
            deviceId: 'web-browser',
            lastActiveAt: now,
          },
        ],
      });

      const devices = await commands.devicesForAccount(userId);
      expect(devices.map((d) => d.session_device_id).sort()).toEqual(
        [`mobile-${installId}`, 'mobile-device'].sort(),
      );

      const real = devices.find(
        (d) => d.session_device_id === `mobile-${installId}`,
      )!;
      expect(real.install_id).toBe(installId);
      expect(real.active).toBe(true);
      expect(real.sessions).toBe(2);

      const legacy = devices.find(
        (d) => d.session_device_id === 'mobile-device',
      )!;
      expect(legacy.install_id).toBeNull(); // legacy app: only an account-wide command can reach it
      expect(legacy.active).toBe(false);
    });

    it('listForAccount reports pending, acknowledged and expired commands', async () => {
      const pending = await commands.issue(admin, userId, {
        command: 'lock',
        deviceId: 'dev-pending',
        reason: 'r1',
      });
      const acked = await commands.issue(admin, userId, {
        command: 'wipe',
        deviceId: 'dev-acked',
      });
      await commands.acknowledge(userId, acked.id, 'dev-acked');
      const expired = await commands.issue(admin, userId, {
        command: 'wipe',
        deviceId: 'dev-expired',
      });
      await prisma.deviceCommand.update({
        where: { id: expired.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });

      const history = await commands.listForAccount(userId);
      const status = (id: string) => history.find((h) => h.id === id)?.status;
      expect(status(pending.id)).toBe('pending');
      expect(status(acked.id)).toBe('acknowledged');
      expect(status(expired.id)).toBe('expired');
      expect(history.find((h) => h.id === pending.id)?.reason).toBe('r1');
      expect(history.find((h) => h.id === pending.id)?.issued_by).toBe(adminId);
    });

    it('recentDeviceEvents returns lock/wipe and integrity events with the user code', async () => {
      await commands.reportIntegrity(userId, {
        deviceId: 'install-9',
        signals: ['su_binary'],
      });
      const events = await commands.recentDeviceEvents(200);
      const mine = events.filter((e) => e.profile_id === userId);
      const types = new Set(mine.map((e) => e.type));
      expect(types.has('device_integrity_flagged')).toBe(true);
      expect(types.has('device_command_issued')).toBe(true);
      expect(mine.every((e) => e.user_code === userCode)).toBe(true);
      // newest first
      const times = events.map((e) => Date.parse(e.at));
      expect([...times].sort((a, b) => b - a)).toEqual(times);
    });
  });
});

import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { AppModule } from '../app.module';
import { PrismaService } from '../prisma/prisma.service';
import { DeviceCommandsService } from './device-commands.service';
import { UserRole, type ScopeContext } from '../common/scope/scope.types';

describe('Real PostgreSQL remote lock/wipe and integrity reporting (device_commands)', () => {
  let appModule: TestingModule;
  let prisma: PrismaService;
  let service: DeviceCommandsService;
  let adminId: string;
  let userId: string;
  let otherUserId: string;
  let admin: ScopeContext;

  const newProfile = async (role: UserRole) =>
    (
      await prisma.profile.create({
        data: {
          userCode: `GRS${String(Math.floor(Math.random() * 9_000_000_000) + 1_000_000_000)}`,
          fullName: `Device Test ${role}`,
          role,
          passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$dGVzdA$dGVzdA',
          preferredLanguage: 'si',
        },
      })
    ).id;

  beforeAll(async () => {
    appModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    prisma = appModule.get(PrismaService);
    service = appModule.get(DeviceCommandsService);
    await prisma.$connect();
    adminId = await newProfile(UserRole.admin);
    userId = await newProfile(UserRole.team_member);
    otherUserId = await newProfile(UserRole.team_member);
    admin = { userId: adminId, role: UserRole.admin };
  }, 60000);

  afterAll(async () => {
    await prisma.deviceCommand.deleteMany({
      where: { profileId: { in: [userId, otherUserId] } },
    });
    await prisma.securityEvent.deleteMany({
      where: { profileId: { in: [userId, otherUserId] } },
    });
    await prisma.profile
      .deleteMany({ where: { id: { in: [adminId, userId, otherUserId] } } })
      .catch(() => undefined);
    await prisma.$disconnect();
    await appModule?.close();
  }, 30000);

  it('queues a wipe, delivers it to the right device only, and acknowledges it', async () => {
    const issued = await service.issue(admin, userId, {
      command: 'wipe',
      deviceId: 'dev-A',
      reason: 'lost phone',
    });
    expect(issued.command).toBe('wipe');
    expect(issued.acked_at).toBeNull();

    expect(
      (await service.pendingFor(userId, 'dev-A')).map((c) => c.id),
    ).toEqual([issued.id]);
    expect(await service.pendingFor(userId, 'dev-B')).toEqual([]); // another installation of the same account
    expect(await service.pendingFor(otherUserId, 'dev-A')).toEqual([]); // another account

    const acked = await service.acknowledge(userId, issued.id, 'dev-A');
    expect(acked.acked_at).not.toBeNull();
    expect(await service.pendingFor(userId, 'dev-A')).toEqual([]);

    // idempotent
    const again = await service.acknowledge(userId, issued.id, 'dev-A');
    expect(again.acked_at).toBe(acked.acked_at);

    const events = await prisma.securityEvent.findMany({
      where: { profileId: userId },
      select: { eventType: true },
    });
    const types = events.map((e) => e.eventType);
    expect(types).toContain('device_command_issued');
    expect(types).toContain('device_command_acked');
  });

  it('a command without device_id applies to every device of the account', async () => {
    const issued = await service.issue(admin, userId, { command: 'lock' });
    expect(
      (await service.pendingFor(userId, 'dev-A')).map((c) => c.id),
    ).toContain(issued.id);
    expect(
      (await service.pendingFor(userId, 'dev-Z')).map((c) => c.id),
    ).toContain(issued.id);
    expect((await service.pendingFor(userId)).map((c) => c.id)).toContain(
      issued.id,
    );
  });

  it('issuing the same pending command twice is idempotent', async () => {
    const a = await service.issue(admin, otherUserId, {
      command: 'lock',
      deviceId: 'dev-X',
    });
    const b = await service.issue(admin, otherUserId, {
      command: 'lock',
      deviceId: 'dev-X',
    });
    expect(b.id).toBe(a.id);
    expect(
      await prisma.deviceCommand.count({
        where: { profileId: otherUserId, deviceId: 'dev-X', command: 'lock' },
      }),
    ).toBe(1);
  });

  it('expired commands are not delivered', async () => {
    const issued = await service.issue(admin, otherUserId, {
      command: 'wipe',
      deviceId: 'dev-old',
    });
    await prisma.deviceCommand.update({
      where: { id: issued.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(await service.pendingFor(otherUserId, 'dev-old')).toEqual([]);
  });

  it('an account-wide command stays open for the other phones after one acknowledges it', async () => {
    const issued = await service.issue(admin, userId, { command: 'lock' });
    await service.acknowledge(userId, issued.id, 'dev-A');

    const ids = async (device: string) =>
      (await service.pendingFor(userId, device)).map((c) => c.id);
    expect(await ids('dev-A')).not.toContain(issued.id);
    expect(await ids('dev-B')).toContain(issued.id);

    // Issuing again after a phone has run it creates a new command for that phone.
    const second = await service.issue(admin, userId, { command: 'lock' });
    expect(second.id).not.toBe(issued.id);
    expect(await ids('dev-A')).toContain(second.id);
  });

  it("an account cannot acknowledge another account's command", async () => {
    const issued = await service.issue(admin, otherUserId, {
      command: 'wipe',
      deviceId: 'dev-secret',
    });
    await expect(service.acknowledge(userId, issued.id)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('rejects commands for unknown accounts', async () => {
    await expect(
      service.issue(admin, randomUUID(), { command: 'lock' }),
    ).rejects.toThrow(NotFoundException);
  });

  it('the database refuses unknown command names', async () => {
    await expect(
      prisma.deviceCommand.create({
        data: { profileId: userId, command: 'explode' },
      }),
    ).rejects.toBeDefined();
  });

  it('records de-duplicated integrity signals as a security event', async () => {
    const res = await service.reportIntegrity(userId, {
      deviceId: 'dev-A',
      signals: ['su_binary', 'su_binary', 'emulator'],
      appVersion: '2.0.2',
    });
    expect(res.recorded).toBe(true);
    const ev = await prisma.securityEvent.findFirst({
      where: { profileId: userId, eventType: 'device_integrity_flagged' },
      orderBy: { at: 'desc' },
    });
    const meta = ev?.meta as { signals: string[]; deviceId: string };
    expect(meta.deviceId).toBe('dev-A');
    expect(meta.signals.sort()).toEqual(['emulator', 'su_binary']);
    expect(
      (
        await service.reportIntegrity(userId, {
          deviceId: 'dev-A',
          signals: [],
        })
      ).recorded,
    ).toBe(false);
  });
});

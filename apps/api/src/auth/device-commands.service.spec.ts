import { DeviceCommandsService } from './device-commands.service';

const issuedAt = new Date('2026-12-24T03:30:00Z');
const row = (command: string) => ({
  id: command,
  command,
  deviceId: null,
  issuedAt,
  expiresAt: new Date('2027-01-23T03:30:00Z'),
  ackedAt: null,
});

function service(firstSignIn: string | null) {
  const prisma = {
    deviceCommand: {
      findMany: jest.fn().mockResolvedValue([row('lock'), row('wipe')]),
    },
    userSession: {
      findFirst: jest
        .fn()
        .mockResolvedValue(
          firstSignIn ? { startedAt: new Date(firstSignIn) } : null,
        ),
    },
  };
  return new DeviceCommandsService(prisma as never, {} as never, {} as never);
}

const pending = async (firstSignIn: string | null) =>
  (await service(firstSignIn).pendingFor('user', 'install')).map(
    (c) => c.command,
  );

describe('DeviceCommandsService.pendingFor', () => {
  it('locks an installation that was signed in when the lock was issued', async () => {
    expect(await pending('2026-12-20T00:00:00Z')).toEqual(['lock', 'wipe']);
  });

  it('does not lock an installation first signed in afterwards, but still wipes it', async () => {
    expect(await pending('2026-12-28T06:00:00Z')).toEqual(['wipe']);
  });

  it('delivers the lock when there is no session record to judge by', async () => {
    expect(await pending(null)).toEqual(['lock', 'wipe']);
  });
});

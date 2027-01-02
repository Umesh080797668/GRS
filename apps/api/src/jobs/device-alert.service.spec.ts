import { DeviceAlertService } from './device-alert.service';

function setup(allowed = true, silent = 1) {
  const prisma = {
    profile: {
      findMany: jest
        .fn()
        .mockResolvedValue([
          { role: 'sda', email: 'a@x.lk', dsId: 'ds1', districtId: 'd1' },
        ]),
    },
  };
  const rateLimit = {
    checkRateLimit: jest.fn().mockResolvedValue({ allowed }),
  };
  const email = { sendSecurityNotice: jest.fn() };
  const health = {
    report: jest.fn().mockResolvedValue({
      summary: { total: 1, silent, stuck: 0, outdated: 0 },
      devices: silent ? [{ user_code: 'GRS1', problems: ['silent'] }] : [],
    }),
  };
  const alerts = new DeviceAlertService(
    prisma as never,
    rateLimit as never,
    email as never,
    health as never,
  );
  return { alerts, rateLimit, email };
}

describe('DeviceAlertService', () => {
  beforeEach(() => {
    process.env.DEVICE_ALERTS_ENABLED = 'true';
  });
  afterAll(() => {
    delete process.env.DEVICE_ALERTS_ENABLED;
  });

  it('emails staff codes to the area', async () => {
    const { alerts, email } = setup();
    expect(await alerts.runIfDue()).toBe(1);
    expect(email.sendSecurityNotice).toHaveBeenCalledWith(
      'a@x.lk',
      expect.any(String),
      expect.stringContaining('GRS1'),
    );
  });

  it('stays quiet inside the cooldown', async () => {
    const { alerts, email } = setup(false);
    expect(await alerts.runIfDue()).toBe(0);
    expect(email.sendSecurityNotice).not.toHaveBeenCalled();
  });

  it('does not use the cooldown when nothing is wrong', async () => {
    const { alerts, rateLimit } = setup(true, 0);
    await alerts.runIfDue();
    expect(rateLimit.checkRateLimit).not.toHaveBeenCalled();
  });

  it('is off unless enabled', async () => {
    delete process.env.DEVICE_ALERTS_ENABLED;
    expect(await setup().alerts.runIfDue()).toBe(0);
  });
});

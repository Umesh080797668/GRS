import { DailyReportService } from './daily-report.service';

describe('DailyReportService', () => {
  const rejected = [1, 2, 3].map((n) => ({ id: `r${n}`, gnId: 'g1', code: 'BAD_AGE' }));
  const prisma = {
    syncLog: { findMany: jest.fn().mockResolvedValue([{ details: { rejected } }, { details: { rejected } }]) },
    gnDivision: { findMany: jest.fn().mockResolvedValue([{ id: 'g1', dsId: 'ds1', ds: { districtId: 'd1' } }]) },
    profile: { findMany: jest.fn().mockResolvedValue([{ role: 'sda', email: 'a@x.lk', dsId: 'ds1', districtId: 'd1' }]) },
    household: { count: jest.fn().mockResolvedValue(4) },
    client: { count: jest.fn().mockResolvedValue(9) },
  };
  const email = { sendSecurityNotice: jest.fn() };
  const rateLimit = { checkRateLimit: jest.fn().mockResolvedValue({ allowed: true }) };
  const service = new DailyReportService(prisma as never, rateLimit as never, email as never);
  const now = new Date('2027-01-01T03:00:00Z');

  beforeEach(() => jest.clearAllMocks());
  afterEach(() => {
    delete process.env.DAILY_REPORTS_ENABLED;
    delete process.env.SYNC_ALERT_THRESHOLD;
  });

  it('sends nothing unless enabled', async () => {
    await service.runIfDue(now);
    expect(email.sendSecurityNotice).not.toHaveBeenCalled();
  });

  it('sends the summary and an alert, counting retries once', async () => {
    process.env.DAILY_REPORTS_ENABLED = 'true';
    process.env.SYNC_ALERT_THRESHOLD = '3';
    await service.runIfDue(now);
    const bodies = email.sendSecurityNotice.mock.calls.map((c) => c[2]);
    expect(bodies[0]).toContain('Records rejected at sync: 3');
    expect(bodies[1]).toContain('BAD_AGE: 3');
  });

  it('stays quiet during the cooldown', async () => {
    process.env.DAILY_REPORTS_ENABLED = 'true';
    process.env.SYNC_ALERT_THRESHOLD = '3';
    rateLimit.checkRateLimit.mockResolvedValue({ allowed: false });
    await service.runIfDue(now);
    expect(email.sendSecurityNotice).not.toHaveBeenCalled();
  });
});

import { MaintenanceService } from './maintenance.service';

const setup = (stale: boolean | null, allowed = true) => {
  const prisma = {
    $queryRaw: jest.fn().mockResolvedValue([{ stale }]),
    $executeRaw: jest.fn().mockResolvedValue(0),
  };
  const rateLimit = {
    checkRateLimit: jest.fn().mockResolvedValue({ allowed }),
  };
  return {
    prisma,
    service: new MaintenanceService(prisma as never, rateLimit as never),
  };
};

describe('MaintenanceService', () => {
  it('purges locations and refreshes a stale rollup', async () => {
    const { prisma, service } = setup(true);
    await service.runIfDue(1);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it('leaves a fresh rollup alone and waits before checking again', async () => {
    const { prisma, service } = setup(false);
    await service.runIfDue(1);
    await service.runIfDue(2);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('does nothing when another instance holds the job', async () => {
    const { prisma, service } = setup(true, false);
    await service.runIfDue(1);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });
});

import { ConflictException, ForbiddenException } from '@nestjs/common';
import { ScopeService } from '../common/scope/scope.service';
import { ScopeContext, UserRole } from '../common/scope/scope.types';
import { HouseholdService } from './household.service';

describe('HouseholdService list filters and reopen scope', () => {
  let prisma: any;
  let service: HouseholdService;

  const sda: ScopeContext = { userId: 'u1', role: UserRole.sda, dsId: 'ds-1' };

  beforeEach(() => {
    prisma = {
      household: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
      $executeRawUnsafe: jest.fn(),
      $queryRawUnsafe: jest.fn(),
    };
    service = new HouseholdService(prisma, new ScopeService());
  });

  const wheres = () =>
    prisma.household.count.mock.calls.map((c: any[]) => JSON.stringify(c[0].where));

  it('keeps the area limit on every count', async () => {
    await service.getHouseholds(sda, {});
    for (const where of wheres()) expect(where).toContain('"dsId":"ds-1"');
  });

  it.each(['assigned', 'unassigned'])(
    'keeps the team filter with status=%s',
    async (status) => {
      await service.getHouseholds(sda, { teamId: 'team-1', status } as any);
      const where = JSON.stringify(prisma.household.findMany.mock.calls[0][0].where);
      expect(where).toContain('"teamId":"team-1"');
    },
  );

  it('does not let a DC without a district reopen a house', async () => {
    prisma.household.findUnique.mockResolvedValue({
      id: 'h1', districtId: 'd-1', visitStatus: 'completed', teamId: null, clients: [],
    });
    await expect(
      service.reopenHousehold({ userId: 'u2', role: UserRole.dc }, 'h1'),
    ).rejects.toThrow(ForbiddenException);
  });
});

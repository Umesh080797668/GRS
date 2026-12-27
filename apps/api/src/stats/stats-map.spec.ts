import { StatsService } from './stats.service';
import { UserRole } from '../common/scope/scope.types';

const id = (n: number) => `00000000-0000-0000-0000-00000000000${n}`;

describe('getMapCounts scope', () => {
  const prisma = {
    client: { groupBy: jest.fn().mockResolvedValue([]) },
    district: { findUnique: jest.fn().mockResolvedValue({ id: id(1) }), findMany: jest.fn().mockResolvedValue([]) },
    divisionalSecretariat: {
      findUnique: jest.fn().mockResolvedValue({ id: id(2), districtId: id(1) }),
      findMany: jest.fn().mockResolvedValue([]),
    },
    gnDivision: { findUnique: jest.fn().mockResolvedValue({ id: id(3), dsId: id(2) }), findMany: jest.fn().mockResolvedValue([]) },
  };
  const run = (caller: object, districtId?: string, dsId?: string) =>
    StatsService.prototype.getMapCounts.call({ prisma } as never, { userId: id(9), ...caller } as never, districtId, dsId);
  const lastWhere = () => prisma.client.groupBy.mock.calls.at(-1)[0].where;

  it('limits a CDC secretary to their own GN division', async () => {
    await run({ role: UserRole.cdc_secretary, gnId: id(3) }, id(8), id(7));
    expect(lastWhere()).toMatchObject({ gnId: id(3) });
    expect(prisma.gnDivision.findMany).toHaveBeenLastCalledWith({ where: { id: id(3) } });
  });

  it('ignores another DS requested by an SDA', async () => {
    await run({ role: UserRole.sda, dsId: id(2) }, undefined, id(7));
    expect(lastWhere()).toMatchObject({ dsId: id(2) });
  });

  it('refuses a DC a DS division outside their district', async () => {
    await expect(run({ role: UserRole.dc, districtId: id(5) }, undefined, id(2))).rejects.toThrow();
  });

  it('refuses team members', async () => {
    await expect(run({ role: UserRole.team_member })).rejects.toThrow();
  });
});

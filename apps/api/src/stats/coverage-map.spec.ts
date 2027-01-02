import { coverageMap } from './coverage-map';
import { UserRole } from '../common/scope/scope.types';

const id = (n: number) => `00000000-0000-0000-0000-00000000000${n}`;

describe('coverageMap', () => {
  const prisma = {
    $queryRaw: jest.fn(),
    district: { findUnique: jest.fn() },
    divisionalSecretariat: { findUnique: jest.fn() },
    gnDivision: { findUnique: jest.fn() },
    team: { findUnique: jest.fn() },
  };
  const run = (caller: object, districtId?: string) =>
    coverageMap(prisma as never, { userId: id(9), ...caller } as never, districtId);
  /** Bound values of the last query, which show the area it was limited to. */
  const values = () => prisma.$queryRaw.mock.calls.at(-1)[0].values as unknown[];

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.$queryRaw.mockResolvedValue([]);
    prisma.district.findUnique.mockResolvedValue({ id: id(1), nameEn: 'Kandy' });
    prisma.divisionalSecretariat.findUnique.mockResolvedValue({ id: id(2), districtId: id(1) });
    prisma.gnDivision.findUnique.mockResolvedValue({ id: id(3), ds: { districtId: id(1) } });
  });

  it('lists districts for a national role', async () => {
    const result = await run({ role: UserRole.cg });
    expect(result.district).toBeNull();
    expect(values()).toEqual([]);
  });

  it('keeps a DC in their own district', async () => {
    await run({ role: UserRole.dc, districtId: id(1) }, id(7));
    expect(values()).toContain(id(1));
    expect(values()).not.toContain(id(7));
  });

  it('limits an SDA to their DS division', async () => {
    await run({ role: UserRole.sda, dsId: id(2) }, id(7));
    expect(values()).toContain(id(2));
    expect(values()).not.toContain(id(7));
  });

  it('limits a CDC secretary to their GN division', async () => {
    await run({ role: UserRole.cdc_secretary, gnId: id(3) }, id(7));
    expect(values()).toContain(id(3));
    expect(values()).not.toContain(id(7));
  });

  it.each([
    { role: UserRole.team_member },
    { role: UserRole.dc },
    { role: UserRole.sda },
    { role: UserRole.cdc_secretary },
  ])('refuses $role without an allowed area', async (caller) => {
    await expect(run(caller)).rejects.toThrow();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('refuses a district id that is not a UUID', async () => {
    await expect(run({ role: UserRole.admin }, "x' OR 1=1")).rejects.toThrow();
  });

  it('marks unfinished areas past their deadline, and returns no coordinates', async () => {
    const area = { households: 4, done: 4, deadline: '2000-01-01' };
    prisma.$queryRaw.mockResolvedValue([area, { ...area, done: 1 }, { ...area, done: 1, deadline: null }]);
    const result = await run({ role: UserRole.admin }, id(1));
    expect(result.areas.map((a) => a.overdue)).toEqual([false, true, false]);
    expect(prisma.$queryRaw.mock.calls.at(-1)[0].sql).not.toMatch(/lat|lng|longitude|location/i);
  });
});

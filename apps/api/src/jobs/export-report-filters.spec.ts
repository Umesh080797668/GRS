import { ExportReportQueries } from './export-report-queries';

describe('progress report filters', () => {
  it('counts people live with the gender filter and ignores cached totals', async () => {
    const prisma: any = {
      areaStat: {
        findUnique: jest.fn().mockResolvedValue({ clientsCount: 99, housesAssigned: 9 }),
        findMany: jest.fn().mockResolvedValue([{ areaId: 'd1', clientsCount: 99, housesAssigned: 9 }]),
      },
      district: { findMany: jest.fn().mockResolvedValue([{ id: 'd1', nameEn: 'Kandy' }]) },
      household: { count: jest.fn().mockResolvedValue(9), groupBy: jest.fn().mockResolvedValue([]) },
      client: {
        count: jest.fn().mockResolvedValue(4),
        groupBy: jest.fn().mockResolvedValue([{ districtId: 'd1', _count: { id: 4 } }]),
      },
    };
    const out = await new ExportReportQueries(prisma).buildProgressAndBeneficiaryData({ gender: 'female' } as any, 'en');
    expect(out.summary.clientsCount).toBe(4);
    expect(out.rows[0].clientsCount).toBe(4);
    expect(prisma.client.count.mock.calls[0][0].where).toMatchObject({ gender: 'female' });
    expect(prisma.client.groupBy.mock.calls[0][0].where).toMatchObject({ gender: 'female' });
  });
});

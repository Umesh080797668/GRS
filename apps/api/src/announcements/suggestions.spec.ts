import { AnnouncementService } from './announcement.service';
import { UserRole } from '../common/scope/scope.types';

describe('announcement suggestions', () => {
  it('counts a cross-division duplicate only where the later entry was made', async () => {
    const early = new Date('2026-12-01');
    const late = new Date('2026-12-02');
    const mine = { dsId: 'mine', gnId: 'gn-mine' };
    const other = { dsId: 'other', gnId: 'gn-other' };
    const pair = (a: typeof mine, b: typeof mine) => ({
      clientARecord: { ...a, createdAt: late },
      clientBRecord: { ...b, createdAt: early },
    });
    const prisma = {
      backCheck: { findMany: jest.fn().mockResolvedValue([]) },
      duplicateCandidate: {
        // Three repeats entered in another division, three in this one.
        findMany: jest
          .fn()
          .mockResolvedValue([
            ...[1, 2, 3].map(() => pair(other, mine)),
            ...[1, 2, 3].map(() => pair(mine, other)),
          ]),
      },
      syncLog: { findMany: jest.fn().mockResolvedValue([]) },
      gnDivision: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const result = await new AnnouncementService(prisma as never).suggestions({
      userId: 'u',
      role: UserRole.sda,
      dsId: 'mine',
    });

    expect(result.repeated).toEqual([
      { gnId: 'gn-mine', reason: 'duplicate_record', count: 3 },
    ]);
  });
});

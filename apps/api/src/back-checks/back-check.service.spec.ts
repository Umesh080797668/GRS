import { ScopeService } from '../common/scope/scope.service';
import { ScopeContext, UserRole } from '../common/scope/scope.types';
import { BackCheckService } from './back-check.service';

const user = { userId: 'boss', role: UserRole.super_admin } as ScopeContext;
const row = (id: string, over = {}) => ({
  id,
  householdId: id,
  collectedBy: 'agent',
  age: 30,
  phoneE164: null,
  deviceId: 'd',
  consentAt: null,
  highestEducation: null,
  highestVocational: null,
  interestedVocationalStream: null,
  interestedJob: null,
  futureHopes: [],
  backCheck: null,
  ...over,
});

function setup(rows: ReturnType<typeof row>[]) {
  const createMany = jest.fn().mockResolvedValue({ count: 1 });
  const prisma = {
    client: {
      findMany: jest
        .fn()
        .mockImplementation((args: { include?: unknown }) =>
          Promise.resolve(
            args.include ? rows : rows.map((r) => ({ id: r.id, name: r.id })),
          ),
        ),
    },
    clientLocation: { findMany: jest.fn().mockResolvedValue([]) },
    duplicateCandidate: {
      findMany: jest
        .fn()
        .mockResolvedValue([{ clientA: 'dup', clientB: 'x', score: 95 }]),
    },
    backCheck: { createMany },
  };
  const service = new BackCheckService(prisma as never, new ScopeService());
  return { service, createMany };
}

describe('review queue', () => {
  const rows = [
    row('plain'),
    row('dup'),
    row('mine', { collectedBy: 'boss' }),
    row('done', { backCheck: { id: 'b' } }),
  ];

  it('ranks unreviewed records collected by others, without naming them', async () => {
    const { service } = setup(rows);
    const { items, total } = await service.queue(user, {});
    expect(items.map((i) => i.id)).toEqual(['dup', 'plain']);
    expect(total).toBe(2);
    expect(items[0].score).toBe(50);
    expect(JSON.stringify(items)).not.toContain('agent');
  });

  it('stores server-computed reasons when closing without follow-up', async () => {
    const { service, createMany } = setup(rows);
    await service.review(user, 'plain', { action: 'no_action' });
    const calls = createMany.mock.calls as [{ data: unknown[] }][];
    expect(calls[0][0].data[0]).toMatchObject({
      clientId: 'plain',
      reasons: ['missing_answers'],
      outcome: 'no_action',
      checkedBy: 'boss',
    });
  });

  it('refuses a record that is not in the queue', async () => {
    const { service } = setup(rows);
    await expect(
      service.review(user, 'mine', { action: 'back_check' }),
    ).rejects.toThrow();
  });
});

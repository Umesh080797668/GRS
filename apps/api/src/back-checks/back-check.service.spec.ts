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

describe('back-check rounds', () => {
  it('counts a random-sample result even after the record is deleted', async () => {
    const items = [
      { clientId: 'a', arm: 'random', outcome: 'confirmed' },
      { clientId: 'b', arm: 'random', outcome: 'needs_correction' },
      { clientId: 'gone', arm: 'random', outcome: null },
      { clientId: 'r', arm: 'risk', outcome: 'needs_correction' },
    ];
    const prisma = {
      backCheckRound: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: '1', population: 100, items }]),
      },
      client: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new BackCheckService(prisma as never, new ScopeService());
    const { rounds } = await service.rounds(user);
    expect(rounds[0].random).toMatchObject({
      sampled: 3,
      confirmed: 1,
      needsCorrection: 1,
      removed: 1,
      pending: 0,
      accuracy: 0.5,
    });
    expect(rounds[0].risk.needsCorrection).toBe(1);
  });
});

describe('starting a back-check round', () => {
  it('draws from every record, flagged or reviewed, and adds high-risk ones apart', async () => {
    const rows = [
      row('a'),
      row('b'),
      row('c'),
      row('d'),
      row('e'),
      row('f', { backCheck: { id: 'x' } }),
    ];
    const backCheck = {
      updateMany: jest.fn(),
      createMany: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
    };
    const create = jest.fn();
    const count = jest.fn().mockResolvedValue(rows.length);
    const prisma = {
      client: {
        count,
        findMany: jest.fn().mockImplementation((args: { skip?: number }) => {
          if (args.skip !== undefined)
            return Promise.resolve([rows[args.skip]]);
          return Promise.resolve(rows);
        }),
      },
      clientLocation: { findMany: jest.fn().mockResolvedValue([]) },
      duplicateCandidate: { findMany: jest.fn().mockResolvedValue([]) },
      backCheckRound: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: (fn: (tx: unknown) => unknown) =>
        fn({ backCheck, backCheckRound: { create } }),
    };
    const service = new BackCheckService(prisma as never, new ScopeService());

    const out = await service.startRound(user, { random: 5, risk: 10 });

    // Six records, five drawn at random; at most the one left over can be a risk pick.
    expect(out.population).toBe(6);
    expect(out.random).toBe(5);
    expect(out.risk).toBeLessThanOrEqual(1);
    const calls = create.mock.calls as [
      { data: { items: { create: { clientId: string; arm: string }[] } } },
    ][];
    const items = calls[0][0].data.items.create;
    expect(new Set(items.map((i) => i.clientId)).size).toBe(items.length);
    expect(items.filter((i) => i.arm === 'random')).toHaveLength(5);
    expect(JSON.stringify(count.mock.calls)).not.toContain('backCheck');
  });
});

describe('a first round with no recent records', () => {
  const run = async (last: object | null) => {
    const count = jest.fn().mockResolvedValue(0);
    const findFirst = jest
      .fn()
      .mockResolvedValue({ receivedAt: new Date('2026-01-01') });
    const prisma = {
      client: { count, findFirst },
      backCheckRound: { findFirst: jest.fn().mockResolvedValue(last) },
    };
    const service = new BackCheckService(prisma as never, new ScopeService());
    await expect(service.startRound(user, {})).rejects.toMatchObject({
      response: { code: 'BACK_CHECK_NO_NEW_RECORDS' },
    });
    return count.mock.calls.length;
  };

  it('looks further back, but a later round does not', async () => {
    expect(await run(null)).toBe(2);
    expect(await run({ periodEnd: new Date() })).toBe(1);
  });
});

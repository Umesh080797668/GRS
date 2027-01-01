import { NotFoundException } from '@nestjs/common';
import { PrivacyService } from './privacy.service';

describe('PrivacyService', () => {
  const make = (found: boolean) => {
    const prisma: any = {
      client: {
        findUnique: jest.fn().mockResolvedValue(found ? { id: 'c1', name: 'A B', phoneE164: '+94771234567' } : null),
        update: jest.fn((a: any) => ({ op: 'client.update', a })),
        updateMany: jest.fn((a: any) => ({ op: 'client.updateMany', a })),
      },
      clientAudit: {
        findMany: jest.fn().mockResolvedValue([{ changedAt: new Date(0), changedBy: 'u', reason: null, before: {}, after: { name: 'A B' } }]),
        updateMany: jest.fn((a: any) => ({ op: 'audit.updateMany', a })),
      },
      duplicateCandidate: { deleteMany: jest.fn((a: any) => ({ op: 'dup.delete', a })) },
      clientLocation: { findUnique: jest.fn().mockResolvedValue(null), deleteMany: jest.fn((a: any) => ({ op: 'loc.delete', a })) },
      backCheck: { updateMany: jest.fn((a: any) => ({ op: 'check.updateMany', a })) },
      formAnswer: { findMany: jest.fn().mockResolvedValue([]), update: jest.fn((a: any) => ({ op: 'answer.update', a })) },
      deletedRecord: { upsert: jest.fn((a: any) => ({ op: 'deleted.upsert', a })), createMany: jest.fn((a: any) => ({ op: 'deleted.createMany', a })) },
      $transaction: jest.fn(async (ops: any[]) => ops),
    };
    const events = { record: jest.fn() };
    return { svc: new PrivacyService(prisma, events as any), prisma, events };
  };

  it('exports the record with its change history and logs the access', async () => {
    const { svc, events } = make(true);
    const out = await svc.exportSubject('c1', 'admin-1');
    expect(out.record).toMatchObject({ id: 'c1' });
    expect(out.changeHistory).toHaveLength(1);
    expect(events.record).toHaveBeenCalledWith(expect.objectContaining({ type: 'dsar_export', meta: { clientId: 'c1' } }));
  });

  it('erases identifiers, scrubs history and logs the request in one transaction', async () => {
    const { svc, prisma, events } = make(true);
    await svc.eraseSubject('c1', 'admin-1', 'subject request #12');
    const data = prisma.client.update.mock.calls[0][0].data;
    expect(data).toMatchObject({ name: '[erased]', phoneE164: null, phoneRaw: null, address: null, phoneE164Bidx: null });
    expect(data.deletedAt).toBeInstanceOf(Date);
    expect(prisma.clientAudit.updateMany).toHaveBeenCalledWith({ where: { clientId: 'c1' }, data: { before: {}, after: {}, reason: 'erased' } });
    expect(prisma.clientLocation.deleteMany).toHaveBeenCalledWith({ where: { clientId: { in: ['c1'] } } });
    expect(prisma.backCheck.updateMany).toHaveBeenCalledWith({ where: { clientId: { in: ['c1'] } }, data: { note: null } });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(events.record).toHaveBeenCalledWith(expect.objectContaining({ type: 'dsar_erase' }));
  });

  it('releases duplicate links and blanks the head name on the house', async () => {
    const { svc, prisma } = make(true);
    prisma.client.findUnique.mockResolvedValue({ id: 'c1', name: 'A B', householdId: 'h1' });
    prisma.household = {
      findMany: jest.fn().mockResolvedValue([{ id: 'h1', houseLeaderName: 'a  b', clients: [{ id: 'c2' }], formAnswers: [] }]),
      update: jest.fn((a: any) => ({ op: 'house.update', a })),
    };
    await svc.eraseSubject('c1', 'admin-1', 'request');
    expect(prisma.client.updateMany).toHaveBeenCalledWith({ where: { duplicateOf: 'c1' }, data: { duplicateOf: null } });
    const data = prisma.household.update.mock.calls[0][0].data;
    expect(data.houseLeaderName).toBe('[erased]');
    expect(data).not.toHaveProperty('address');
  });

  const eraseWithHouse = async (leader: string, others: { id: string }[]) => {
    const { svc, prisma } = make(true);
    prisma.client.findUnique.mockResolvedValue({ id: 'c1', name: 'K. Perera', householdId: 'h1', duplicateOf: 'c0' });
    prisma.household = {
      findMany: jest.fn().mockResolvedValue([{ id: 'h1', houseLeaderName: leader, clients: others, formAnswers: [] }]),
      update: jest.fn((a: any) => ({ op: 'house.update', a })),
    };
    await svc.eraseSubject('c1', 'admin-1', 'request');
    return prisma.household;
  };

  it('removes the address and matches the head despite honorifics and punctuation', async () => {
    const house = await eraseWithHouse('Mr. K.Perera', []);
    expect(house.update.mock.calls[0][0].data).toMatchObject({ houseLeaderName: '[erased]', address: null });
  });

  it('keeps the head name of a different person and leaves an occupied house alone', async () => {
    const house = await eraseWithHouse('S. Silva', [{ id: 'c2' }]);
    expect(house.update).not.toHaveBeenCalled();
  });

  it('does not count copies of the erased person as other residents', async () => {
    const house = await eraseWithHouse('S. Silva', []);
    expect(house.findMany.mock.calls[0][0].select.clients.where).toMatchObject({
      id: { notIn: ['c1', 'c0'] },
      OR: [{ duplicateOf: null }, { duplicateOf: { notIn: ['c1', 'c0'] } }],
    });
  });

  it('404s for unknown subjects without touching anything', async () => {
    const { svc, prisma } = make(false);
    await expect(svc.eraseSubject('nope', 'a', 'r')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('PrivacyService retention anonymisation', () => {
  const make = (matching: number, batches: Array<Array<{ id: string }>>) => {
    const prisma: any = {
      client: {
        count: jest.fn().mockResolvedValue(matching),
        findMany: jest.fn(),
        updateMany: jest.fn((a: any) => ({ op: 'client.updateMany', a })),
      },
      clientAudit: { updateMany: jest.fn((a: any) => ({ op: 'audit.updateMany', a })) },
      duplicateCandidate: { deleteMany: jest.fn((a: any) => ({ op: 'dup.delete', a })) },
      clientLocation: { findUnique: jest.fn().mockResolvedValue(null), deleteMany: jest.fn((a: any) => ({ op: 'loc.delete', a })) },
      backCheck: { updateMany: jest.fn((a: any) => ({ op: 'check.updateMany', a })) },
      formAnswer: { findMany: jest.fn().mockResolvedValue([]), update: jest.fn((a: any) => ({ op: 'answer.update', a })) },
      deletedRecord: { upsert: jest.fn((a: any) => ({ op: 'deleted.upsert', a })), createMany: jest.fn((a: any) => ({ op: 'deleted.createMany', a })) },
      household: { findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn((a: any) => ({ op: 'house.updateMany', a })) },
      $transaction: jest.fn(async (ops: any[]) => ops),
    };
    batches.forEach((b) => prisma.client.findMany.mockResolvedValueOnce(b));
    prisma.client.findMany.mockResolvedValue([]);
    const events = { record: jest.fn() };
    return { svc: new PrivacyService(prisma, events as any), prisma, events };
  };
  const cutoff = new Date('2024-01-01T00:00:00Z');

  it('is a dry run by default: counts and changes nothing', async () => {
    const { svc, prisma, events } = make(1200, []);
    const out = await svc.anonymiseCreatedBefore(cutoff, 'admin-1');
    expect(out).toEqual({ dryRun: true, matching: 1200, anonymised: 0, remaining: 1200 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(events.record).not.toHaveBeenCalled();
  });

  it('anonymises in batches, scrubs history, and reports what is left', async () => {
    const { svc, prisma, events } = make(3, [[{ id: 'a' }, { id: 'b' }], [{ id: 'c' }]]);
    const out = await svc.anonymiseCreatedBefore(cutoff, 'admin-1', { dryRun: false, batchSize: 2 });
    expect(out).toMatchObject({ dryRun: false, matching: 3, anonymised: 3, remaining: 0 });
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    expect(prisma.client.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: { in: ['a', 'b'] } },
      data: { name: '[erased]', phoneE164: null, phoneE164Bidx: null, phoneLast4: null },
    });
    expect(prisma.clientAudit.updateMany).toHaveBeenCalledWith({
      where: { clientId: { in: ['a', 'b'] } },
      data: { before: {}, after: {}, reason: 'erased' },
    });
    expect(events.record).toHaveBeenCalledWith(expect.objectContaining({ type: 'retention_anonymise', meta: expect.objectContaining({ anonymised: 3 }) }));
  });

  it('stops after maxBatches so one call cannot run forever', async () => {
    const { svc, prisma } = make(10_000, Array.from({ length: 5 }, (_, i) => [{ id: `x${i}` }]));
    const out = await svc.anonymiseCreatedBefore(cutoff, 'admin-1', { dryRun: false, maxBatches: 2 });
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    expect(out.remaining).toBe(9_998);
  });

  it('also blanks old houses that never had a person record', async () => {
    const { svc, prisma } = make(0, []);
    prisma.household.findMany.mockResolvedValueOnce([{ id: 'h9', formAnswers: [] }]);
    const out = await svc.anonymiseCreatedBefore(cutoff, 'admin-1', { dryRun: false });
    expect(out).toMatchObject({ housesAnonymised: 1 });
    expect(prisma.household.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: { in: ['h9'] } },
      data: { houseLeaderName: '[erased]', address: null },
    });
  });
});

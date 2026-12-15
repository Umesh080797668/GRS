import { NotFoundException } from '@nestjs/common';
import { PrivacyService } from './privacy.service';

describe('PrivacyService', () => {
  const make = (found: boolean) => {
    const prisma: any = {
      client: {
        findUnique: jest.fn().mockResolvedValue(found ? { id: 'c1', name: 'A B', phoneE164: '+94771234567' } : null),
        update: jest.fn((a: any) => ({ op: 'client.update', a })),
      },
      clientAudit: {
        findMany: jest.fn().mockResolvedValue([{ changedAt: new Date(0), changedBy: 'u', reason: null, before: {}, after: { name: 'A B' } }]),
        updateMany: jest.fn((a: any) => ({ op: 'audit.updateMany', a })),
      },
      duplicateCandidate: { deleteMany: jest.fn((a: any) => ({ op: 'dup.delete', a })) },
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
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(events.record).toHaveBeenCalledWith(expect.objectContaining({ type: 'dsar_erase' }));
  });

  it('404s for unknown subjects without touching anything', async () => {
    const { svc, prisma } = make(false);
    await expect(svc.eraseSubject('nope', 'a', 'r')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

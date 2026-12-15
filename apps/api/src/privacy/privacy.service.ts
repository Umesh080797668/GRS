import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SecurityEventsService } from '../common/security/security-events.service';

/**
 * Data-subject rights (Sri Lanka Personal Data Protection Act, No. 9 of 2022):
 * access/portability (export) and erasure.
 *
 * Erasure replaces personal identifiers with neutral values and scrubs the personal
 * content of the record's change history, but keeps non-identifying survey answers so
 * area statistics stay correct. The tamper-evident ledger only holds hashes, so it
 * contains no personal data and the erasure itself is logged as a security event.
 */
@Injectable()
export class PrivacyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: SecurityEventsService,
  ) { }

  async exportSubject(clientId: string, actorId: string, ctx?: { ip?: string; userAgent?: string }) {
    const client = await this.prisma.client.findUnique({ where: { id: clientId } });
    if (!client) throw new NotFoundException({ code: 'CLIENT_NOT_FOUND' });
    const history = await this.prisma.clientAudit.findMany({
      where: { clientId },
      orderBy: { changedAt: 'asc' },
    });
    await this.events.record({
      type: 'dsar_export',
      profileId: actorId,
      ip: ctx?.ip,
      userAgent: ctx?.userAgent,
      meta: { clientId },
    });
    return {
      generatedAt: new Date().toISOString(),
      format: 'grs-subject-export/1',
      record: client,
      changeHistory: history.map((h) => ({
        changedAt: h.changedAt,
        changedBy: h.changedBy,
        reason: h.reason,
        before: h.before,
        after: h.after,
      })),
    };
  }

  async eraseSubject(
    clientId: string,
    actorId: string,
    reason: string,
    ctx?: { ip?: string; userAgent?: string },
  ) {
    const client = await this.prisma.client.findUnique({ where: { id: clientId }, select: { id: true } });
    if (!client) throw new NotFoundException({ code: 'CLIENT_NOT_FOUND' });

    await this.prisma.$transaction([
      this.prisma.client.update({
        where: { id: clientId },
        data: {
          name: '[erased]',
          nameNorm: 'erased',
          address: null,
          phoneRaw: null,
          phoneE164: null,
          phoneE164Bidx: null,
          whatsappRaw: null,
          whatsappE164: null,
          infoProvidedByOther: null,
          deviceId: null,
          futureHopes: [],
          duplicateOf: null,
          deletedAt: new Date(),
          updatedBy: actorId,
        },
      }),
      // The change history snapshots hold the same personal data.
      this.prisma.clientAudit.updateMany({
        where: { clientId },
        data: { before: {}, after: {}, reason: 'erased' },
      }),
      this.prisma.duplicateCandidate.deleteMany({
        where: { OR: [{ clientA: clientId }, { clientB: clientId }] },
      }),
    ]);

    await this.events.record({
      type: 'dsar_erase',
      profileId: actorId,
      ip: ctx?.ip,
      userAgent: ctx?.userAgent,
      meta: { clientId, reason: reason.slice(0, 200) },
    });
    return { success: true, clientId, erasedAt: new Date().toISOString() };
  }
}

import { openAnswers, sealAnswers } from '../forms/form-answers';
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
/** Extra-answer values are stored encrypted in the audit rows. */
const openAudit = (snapshot: unknown) =>
  snapshot && typeof snapshot === 'object'
    ? Object.fromEntries(Object.entries(snapshot).map(([k, v]) =>
      [k, k.startsWith('extra.') && typeof v === 'string' ? openAnswers(v).v : v]))
    : snapshot;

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
    const extra = (await this.prisma.formAnswer?.findMany({ where: { clientId }, include: { form: true } })) ?? [];
    const location = await this.prisma.clientLocation.findUnique({ where: { clientId } });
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
      location,
      extraAnswers: extra.map((a) => ({
        version: a.form.version,
        questions: a.form.questions,
        answers: openAnswers(a.answers),
      })),
      changeHistory: history.map((h) => ({
        changedAt: h.changedAt,
        changedBy: h.changedBy,
        reason: h.reason,
        before: openAudit(h.before),
        after: openAudit(h.after),
      })),
    };
  }

  async eraseSubject(
    clientId: string,
    actorId: string,
    reason: string,
    ctx?: { ip?: string; userAgent?: string },
  ) {
    const client = await this.prisma.client.findUnique({
      where: { id: clientId },
      select: {
        id: true,
        districtId: true,
        dsId: true,
        gnId: true,
        teamId: true,
        collectedBy: true,
      },
    });
    if (!client) throw new NotFoundException({ code: 'CLIENT_NOT_FOUND' });

    const linked = await this.linkedDataWrites([clientId]);
    await this.prisma.$transaction([
      ...linked,
      this.prisma.client.update({
        where: { id: clientId },
        data: PrivacyService.erasedFields(actorId),
      }),
      this.prisma.deletedRecord.upsert({
        where: { id: client.id },
        create: {
          id: client.id,
          entity: 'client',
          districtId: client.districtId,
          dsId: client.dsId,
          gnId: client.gnId,
          teamId: client.teamId,
          collectedBy: client.collectedBy,
          deletedBy: actorId,
        },
        update: { deletedBy: actorId },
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

  /**
   * Programme-end / retention anonymisation: erases the personal identifiers of every
   * record created before `before` (same rules as a single erasure request). Defaults to a
   * dry run that only counts. Works in batches and returns how many are left, so a large
   * backlog is cleared by calling it repeatedly.
   */
  async anonymiseCreatedBefore(
    before: Date,
    actorId: string,
    options: { dryRun?: boolean; batchSize?: number; maxBatches?: number } = {},
    ctx?: { ip?: string; userAgent?: string },
  ) {
    const dryRun = options.dryRun !== false;
    const batchSize = Math.min(Math.max(options.batchSize ?? 500, 1), 1000);
    const maxBatches = Math.min(Math.max(options.maxBatches ?? 10, 1), 50);
    const where = { createdAt: { lt: before }, NOT: { name: '[erased]' } };

    const total = await this.prisma.client.count({ where });
    if (dryRun || total === 0) {
      return { dryRun: true, matching: total, anonymised: 0, remaining: total };
    }

    let anonymised = 0;
    for (let i = 0; i < maxBatches; i++) {
      const rows = await this.prisma.client.findMany({
        where,
        select: {
          id: true,
          districtId: true,
          dsId: true,
          gnId: true,
          teamId: true,
          collectedBy: true,
        },
        take: batchSize,
      });
      if (rows.length === 0) break;
      const ids = rows.map((r) => r.id);
      const linked = await this.linkedDataWrites(ids);
      await this.prisma.$transaction([
        ...linked,
        this.prisma.client.updateMany({ where: { id: { in: ids } }, data: PrivacyService.erasedFields(actorId) }),
        this.prisma.deletedRecord.createMany({
          data: rows.map((r) => ({
            id: r.id,
            entity: 'client',
            districtId: r.districtId,
            dsId: r.dsId,
            gnId: r.gnId,
            teamId: r.teamId,
            collectedBy: r.collectedBy,
            deletedBy: actorId,
          })),
          skipDuplicates: true,
        }),
        this.prisma.clientAudit.updateMany({
          where: { clientId: { in: ids } },
          data: { before: {}, after: {}, reason: 'erased' },
        }),
        this.prisma.duplicateCandidate.deleteMany({
          where: { OR: [{ clientA: { in: ids } }, { clientB: { in: ids } }] },
        }),
      ]);
      anonymised += ids.length;
    }

    await this.events.record({
      type: 'retention_anonymise',
      profileId: actorId,
      ip: ctx?.ip,
      userAgent: ctx?.userAgent,
      meta: { before: before.toISOString(), anonymised },
    });
    return { dryRun: false, matching: total, anonymised, remaining: Math.max(total - anonymised, 0) };
  }

  /**
   * Personal data held outside the client row: the GPS fix, back-check notes and
   * free-text extra answers. Fixed-choice answers are kept for statistics.
   */
  private async linkedDataWrites(ids: string[]) {
    const rows = await this.prisma.formAnswer.findMany({
      where: { clientId: { in: ids } },
      include: { form: true },
    });
    const answerWrites = rows.flatMap((row) => {
      const text = new Set(
        (row.form.questions as unknown as { key: string; type: string }[])
          .filter((q) => q.type === 'text')
          .map((q) => q.key),
      );
      const answers = Object.entries(openAnswers(row.answers));
      const kept = answers.filter(([key]) => !text.has(key));
      if (kept.length === answers.length) return [];
      return [
        this.prisma.formAnswer.update({
          where: { id: row.id },
          data: { answers: sealAnswers(Object.fromEntries(kept)) },
        }),
      ];
    });
    return [
      this.prisma.clientLocation.deleteMany({ where: { clientId: { in: ids } } }),
      this.prisma.backCheck.updateMany({ where: { clientId: { in: ids } }, data: { note: null } }),
      ...answerWrites,
    ];
  }

  /** The column values that replace a person's identifiers. */
  static erasedFields(actorId: string) {
    return {
      name: '[erased]',
      nameNorm: 'erased',
      address: null,
      phoneRaw: null,
      phoneE164: null,
      phoneE164Bidx: null,
      whatsappRaw: null,
      whatsappE164: null,
      whatsappE164Bidx: null,
      phoneLast4: null,
      infoProvidedByOther: null,
      deviceId: null,
      futureHopes: [],
      duplicateOf: null,
      deletedAt: new Date(),
      updatedBy: actorId,
    };
  }
}

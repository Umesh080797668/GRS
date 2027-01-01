import { openAnswers, sealAnswers } from '../forms/form-answers';
import { normalizeDuplicateName } from '../duplicates/duplicate-scoring';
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
    // The house holds the subject's address, and their name if they head it. Another
    // head's name is that person's data, so it is left out.
    const house = client.householdId
      ? await this.prisma.household.findUnique({
        where: { id: client.householdId },
        select: { houseNo: true, villageName: true, address: true, houseLeaderName: true },
      })
      : null;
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
      household: house && {
        houseNo: house.houseNo,
        villageName: house.villageName,
        address: house.address,
        ...(PrivacyService.sameName(client.name, house.houseLeaderName) ? { houseLeaderName: house.houseLeaderName } : {}),
      },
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
        name: true,
        householdId: true,
        duplicateOf: true,
      },
    });
    if (!client) throw new NotFoundException({ code: 'CLIENT_NOT_FOUND' });

    const linked = [
      ...(await this.linkedDataWrites([clientId])),
      ...(await this.householdWrites([client], actorId)),
    ];
    await this.prisma.$transaction([
      ...linked,
      ...this.markStatsDirty([client]),
      this.prisma.client.update({
        where: { id: clientId },
        data: PrivacyService.erasedFields(actorId),
      }),
      // People marked as duplicates of this record must be counted again.
      this.prisma.client.updateMany({
        where: { duplicateOf: clientId },
        data: { duplicateOf: null },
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
    if (dryRun) {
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
          name: true,
          householdId: true,
          duplicateOf: true,
        },
        take: batchSize,
      });
      if (rows.length === 0) break;
      const ids = rows.map((r) => r.id);
      const linked = [
        ...(await this.linkedDataWrites(ids)),
        ...(await this.householdWrites(rows, actorId)),
      ];
      await this.prisma.$transaction([
        ...linked,
        ...this.markStatsDirty(rows),
        this.prisma.client.updateMany({ where: { id: { in: ids } }, data: PrivacyService.erasedFields(actorId) }),
        this.prisma.client.updateMany({ where: { duplicateOf: { in: ids } }, data: { duplicateOf: null } }),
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

    // Refused and empty houses have no person record to lead the search to them.
    const housesAnonymised = await this.anonymiseEmptyHouses(before, actorId, batchSize, maxBatches);

    await this.events.record({
      type: 'retention_anonymise',
      profileId: actorId,
      ip: ctx?.ip,
      userAgent: ctx?.userAgent,
      meta: { before: before.toISOString(), anonymised, housesAnonymised },
    });
    return {
      dryRun: false,
      matching: total,
      anonymised,
      remaining: Math.max(total - anonymised, 0),
      housesAnonymised,
    };
  }

  private async anonymiseEmptyHouses(before: Date, actorId: string, batchSize: number, maxBatches: number) {
    let done = 0;
    for (let i = 0; i < maxBatches; i++) {
      const houses = await this.prisma.household.findMany({
        where: { createdAt: { lt: before }, clients: { none: {} }, NOT: { houseLeaderName: '[erased]' } },
        select: { id: true, formAnswers: { include: { form: true } } },
        take: batchSize,
      });
      if (houses.length === 0) break;
      await this.prisma.$transaction([
        this.prisma.household.updateMany({
          where: { id: { in: houses.map((h) => h.id) } },
          data: { houseLeaderName: '[erased]', address: null, updatedBy: actorId, version: { increment: 1 } },
        }),
        ...houses.flatMap((h) => this.textAnswerWrites(h.formAnswers)),
      ]);
      done += houses.length;
    }
    return done;
  }

  /** Erased people must drop out of the team totals at the next refresh. */
  private markStatsDirty(rows: { teamId?: string | null }[]) {
    const ids = [...new Set(rows.map((r) => r.teamId).filter((v): v is string => !!v))];
    if (ids.length === 0) return [];
    return [this.prisma.team.updateMany({ where: { id: { in: ids } }, data: { statsDirtyAt: new Date() } })];
  }

  /**
   * Names match regardless of case, spacing, punctuation, word order, honorifics and
   * invisible Unicode joiners ("Mr. K.Perera" is "perera k").
   */
  private static sameName(a?: string | null, b?: string | null) {
    const left = normalizeDuplicateName(a);
    return left !== '' && left === normalizeDuplicateName(b);
  }

  /**
   * Personal data on the house. The head's name becomes "[erased]" when an erased person
   * is the head (matched by name). The address and typed household answers are removed
   * only when nobody else is recorded in the house, so other residents' details stay.
   * A record confirmed as a duplicate of an erased one is the same person, not somebody else.
   */
  private async householdWrites(
    erased: { id: string; name?: string | null; householdId?: string | null; duplicateOf?: string | null }[],
    actorId: string,
  ) {
    const houseIds = [...new Set(erased.map((c) => c.householdId).filter((v): v is string => !!v))];
    if (houseIds.length === 0) return [];
    const ids = erased.map((c) => c.id);
    // Records the erased ones were marked as copies of.
    const originals = erased.map((c) => c.duplicateOf).filter((v): v is string => !!v);
    const houses = await this.prisma.household.findMany({
      where: { id: { in: houseIds } },
      select: {
        id: true,
        houseLeaderName: true,
        clients: {
          where: {
            deletedAt: null,
            id: { notIn: [...ids, ...originals] },
            OR: [{ duplicateOf: null }, { duplicateOf: { notIn: [...ids, ...originals] } }],
          },
          select: { id: true },
          take: 1,
        },
        formAnswers: { include: { form: true } },
      },
    });
    return houses.flatMap((house) => {
      const isHead = erased.some((c) => c.householdId === house.id && PrivacyService.sameName(c.name, house.houseLeaderName));
      const empty = house.clients.length === 0;
      if (!isHead && !empty) return [];
      return [
        this.prisma.household.update({
          where: { id: house.id },
          data: {
            ...(isHead ? { houseLeaderName: '[erased]' } : {}),
            ...(empty ? { address: null } : {}),
            updatedBy: actorId,
            version: { increment: 1 },
          },
        }),
        ...(empty ? this.textAnswerWrites(house.formAnswers) : []),
      ];
    });
  }

  private textAnswerWrites(
    rows: { id: string; answers: string; form: { questions: unknown } }[],
  ) {
    return rows.flatMap((row) => {
      const text = new Set(
        (row.form.questions as { key: string; type: string }[])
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
    const answerWrites = this.textAnswerWrites(rows);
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

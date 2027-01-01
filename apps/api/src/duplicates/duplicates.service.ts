import {
  Injectable,
  Optional,
  Logger,
  ForbiddenException,
  BadRequestException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { DuplicateStatus } from '@prisma/client';
import { PiiCodec } from '../common/crypto/pii-codec';
import { scopedRead } from '../prisma/rls-context';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeService } from '../common/scope/scope.service';
import { ScopeContext, UserRole } from '../common/scope/scope.types';
import {
  DUPLICATE_THRESHOLDS,
  DuplicateScoringInput,
  classifyDuplicateScore,
  scoreDuplicatePair,
} from './duplicate-scoring';
import { maskDuplicateClient } from './duplicate-privacy';
import {
  ConfirmDuplicateDto,
  DismissDuplicateDto,
  DuplicateClassificationFilter,
  DuplicateFilterStatus,
  ListDuplicatesDto,
} from './dto/duplicate.dto';

interface CandidateClientRow {
  id: string;
  household_id: string;
  gn_id: string;
  name: string;
  name_norm: string;
  age: number;
  gender: string;
  phone_e164: string | null;
  whatsapp_e164: string | null;
}

@Injectable()
export class DuplicatesService {
  private readonly logger = new Logger(DuplicatesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly scopeService: ScopeService,
    @Optional() private readonly pii?: PiiCodec,
  ) { }

  /**
   * Level 4 works at GN-division scope (a team is optional). A client is in a secretary's scope when it
   * belongs to their GN division, or - for secretaries who do have a team - to their team.
   * Previously confirm/dismiss required a team, so a team-less secretary could list duplicates but
   * never resolve them, and pairs from houses not yet claimed by a team were unresolvable.
   */
  private isInSecretaryScope(
    caller: ScopeContext,
    record: { gnId?: string | null; teamId?: string | null } | null | undefined,
  ): boolean {
    if (!record) return false;
    if (caller.gnId && record.gnId === caller.gnId) return true;
    if (caller.teamId && record.teamId === caller.teamId) return true;
    return false;
  }

  /** Whether the caller may see this side's personal details. */
  private isInCallerArea(caller: ScopeContext, record: any): boolean {
    switch (caller.role) {
      case UserRole.super_admin:
      case UserRole.admin:
      case UserRole.cg:
        return true;
      case UserRole.dc:
        return !!caller.districtId && record.districtId === caller.districtId;
      case UserRole.sda:
        return !!caller.dsId && record.dsId === caller.dsId;
      case UserRole.cdc_secretary:
        return this.isInSecretaryScope(caller, record);
      default:
        return false;
    }
  }

  /** A decided pair stays decided: dismissing a confirmed one would leave duplicate_of set. */
  private assertStillOpen(status?: DuplicateStatus) {
    if (status && status !== DuplicateStatus.open) {
      throw new ConflictException({
        code: 'DUPLICATE_ALREADY_RESOLVED',
        message: 'This duplicate pair has already been reviewed',
      });
    }
  }

  /**
   * Builds client-level scope predicate enforced against at least one side of the duplicate pair.
   * Level 5 (team_member) has zero access to duplicate review queues (§6.2 / Role Matrix).
   */
  private getClientScopeForDuplicates(
    caller: ScopeContext,
    query: ListDuplicatesDto,
  ): {
    scopeClientWhere: Record<string, any>;
    queryClientWhere: Record<string, any>;
  } {
    if (caller.role === UserRole.team_member) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_ROLE',
        message: 'Enumerators do not have access to duplicate review queues',
      });
    }

    if (caller.role === UserRole.cdc_secretary) {
      if (caller.teamId) {
        if (query.teamId && query.teamId !== caller.teamId) {
          throw new ForbiddenException({
            code: 'FORBIDDEN_SCOPE',
            message: 'Cannot inspect duplicates outside assigned team',
          });
        }
      } else if (caller.gnId) {
        if (query.gnId && query.gnId !== caller.gnId) {
          throw new ForbiddenException({
            code: 'FORBIDDEN_SCOPE',
            message: 'Cannot inspect duplicates outside assigned GN division',
          });
        }
      } else {
        throw new ForbiddenException({
          code: 'FORBIDDEN_SCOPE',
          message: 'CDC Secretary missing GN scope',
        });
      }
    } else if (caller.role === UserRole.sda) {
      if (query.dsId && query.dsId !== caller.dsId) {
        throw new ForbiddenException({
          code: 'FORBIDDEN_SCOPE',
          message: 'Cannot inspect duplicates outside assigned DS division',
        });
      }
    } else if (caller.role === UserRole.dc) {
      if (query.districtId && query.districtId !== caller.districtId) {
        throw new ForbiddenException({
          code: 'FORBIDDEN_SCOPE',
          message: 'Cannot inspect duplicates outside assigned district',
        });
      }
    }

    const baseScope = this.scopeService.getClientScopeFilter(caller);
    const scopeClientWhere =
      Object.keys(baseScope).length > 0 ? baseScope : { deletedAt: null };

    const queryClientWhere: Record<string, any> = {};
    if (query.districtId) queryClientWhere.districtId = query.districtId;
    if (query.dsId) queryClientWhere.dsId = query.dsId;
    if (query.gnId) queryClientWhere.gnId = query.gnId;
    if (query.teamId) queryClientWhere.teamId = query.teamId;

    return { scopeClientWhere, queryClientWhere };
  }

  /**
   * Lists duplicate candidates within caller scope using keyset cursor pagination (zero OFFSET).
   */
  async listDuplicates(caller: ScopeContext, query: ListDuplicatesDto) {
    const { scopeClientWhere, queryClientWhere } =
      this.getClientScopeForDuplicates(caller, query);

    const scopePairFilter: Record<string, any> = {
      OR: [
        { clientARecord: scopeClientWhere },
        { clientBRecord: scopeClientWhere },
      ],
    };

    const userAreaPairFilter: Record<string, any> | undefined =
      Object.keys(queryClientWhere).length > 0
        ? {
          OR: [
            { clientARecord: queryClientWhere },
            { clientBRecord: queryClientWhere },
          ],
        }
        : undefined;

    const statusFilter: Record<string, any> | undefined =
      query.status && query.status !== DuplicateFilterStatus.all
        ? { status: query.status as DuplicateStatus }
        : undefined;

    let scoreCondition: Record<string, any> | undefined;
    const minScore = query.minScore ?? 0;
    if (query.classification === DuplicateClassificationFilter.probable) {
      scoreCondition = {
        score: { gte: Math.max(minScore, DUPLICATE_THRESHOLDS.probable) },
      };
    } else if (
      query.classification === DuplicateClassificationFilter.possible
    ) {
      scoreCondition = {
        score: {
          gte: Math.max(minScore, DUPLICATE_THRESHOLDS.possible),
          lt: DUPLICATE_THRESHOLDS.probable,
        },
      };
    } else if (minScore > 0) {
      scoreCondition = { score: { gte: minScore } };
    }

    const where = this.scopeService.combineConditions(
      scopePairFilter,
      userAreaPairFilter,
      statusFilter,
      scoreCondition,
    );

    const openCountWhere = this.scopeService.combineConditions(
      scopePairFilter,
      userAreaPairFilter,
      { status: DuplicateStatus.open },
    );

    const limit = query.limit ?? 50;

    const [rows, openCount] = await scopedRead(this.prisma, caller.userId, (db) =>
      Promise.all([
        db.duplicateCandidate.findMany({
          where,
          take: limit + 1,
          orderBy: [{ score: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
          ...(query.cursor && query.cursor.trim().length > 0
            ? { cursor: { id: query.cursor.trim() }, skip: 1 }
            : {}),
          include: {
            clientARecord: {
              select: {
                id: true,
                name: true,
                nameNorm: true,
                age: true,
                gender: true,
                address: true,
                phoneRaw: true,
                phoneE164: true,
                whatsappRaw: true,
                whatsappE164: true,
                householdId: true,
                gnId: true,
                dsId: true,
                districtId: true,
                teamId: true,
                duplicateOf: true,
                createdAt: true,
                household: {
                  select: {
                    id: true,
                    houseNo: true,
                    serialNo: true,
                    gnId: true,
                  },
                },
              },
            },
            clientBRecord: {
              select: {
                id: true,
                name: true,
                nameNorm: true,
                age: true,
                gender: true,
                address: true,
                phoneRaw: true,
                phoneE164: true,
                whatsappRaw: true,
                whatsappE164: true,
                householdId: true,
                gnId: true,
                dsId: true,
                districtId: true,
                teamId: true,
                duplicateOf: true,
                createdAt: true,
                household: {
                  select: {
                    id: true,
                    houseNo: true,
                    serialNo: true,
                    gnId: true,
                  },
                },
              },
            },
          },
        }),
        db.duplicateCandidate.count({ where: openCountWhere }),
      ]));

    let nextCursor: string | undefined;
    if (rows.length > limit) {
      rows.pop();
      nextCursor = rows[rows.length - 1]?.id;
    }

    const visible = (record: any) =>
      record && !this.isInCallerArea(caller, record)
        ? maskDuplicateClient(record)
        : record;
    // Client has no GN or team relation, so look the display values up by id.
    const records = rows.flatMap((row: any) => [row.clientARecord, row.clientBRecord]).filter(Boolean);
    const idsOf = (key: string): string[] => [...new Set<string>(records.map((r: any) => r[key]).filter(Boolean))];
    const [gns, teams] = await Promise.all([
      this.prisma.gnDivision?.findMany({ where: { id: { in: idsOf('gnId') } }, select: { id: true, gnName: true } }),
      this.prisma.team?.findMany({ where: { id: { in: idsOf('teamId') } }, select: { id: true, teamNo: true } }),
    ]);
    const gnNames = new Map((gns ?? []).map((g) => [g.id, g.gnName]));
    const teamNos = new Map((teams ?? []).map((t) => [t.id, t.teamNo]));
    const named = (record: any) =>
      record && visible({ ...record, gnName: gnNames.get(record.gnId) ?? null, teamNo: teamNos.get(record.teamId) ?? null });

    const items = rows.map((row: any) => ({
      ...row,
      clientARecord: named(row.clientARecord),
      clientBRecord: named(row.clientBRecord),
      classification: classifyDuplicateScore(row.score),
    }));

    return {
      items,
      openCount,
      nextCursor,
    };
  }

  /**
   * Post-commit duplicate scoring job triggered after sync/push or client creation/update (§8.3 #6, M6.2).
   * Uses indexed lookups (phone_e164, whatsapp_e164, household_id, pg_trgm gn_id + name_norm).
   */
  async scoreCommittedClients(clientIds: string[]): Promise<number> {
    const uniqueIds = Array.from(new Set(clientIds.filter(Boolean)));
    if (uniqueIds.length === 0) return 0;

    const targets = await this.prisma.client.findMany({
      where: {
        id: { in: uniqueIds },
        deletedAt: null,
        duplicateOf: null,
      },
      select: {
        id: true,
        householdId: true,
        gnId: true,
        name: true,
        nameNorm: true,
        age: true,
        gender: true,
        phoneE164: true,
        whatsappE164: true,
      },
    });

    if (targets.length === 0) return 0;

    const phones = Array.from(
      new Set(
        targets
          .flatMap((t) => [t.phoneE164, t.whatsappE164])
          .filter((p): p is string => Boolean(p && p.trim().length > 0)),
      ),
    );
    const householdIds = Array.from(new Set(targets.map((t) => t.householdId)));

    // Unique (gnId, nameNorm) keys so batched records with identical names only issue 1 GIN query
    const gnNameKeys = new Map<string, { gnId: string; nameNorm: string }>();
    for (const t of targets) {
      if (t.gnId && t.nameNorm && t.nameNorm.trim().length >= 2) {
        gnNameKeys.set(`${t.gnId}::${t.nameNorm}`, {
          gnId: t.gnId,
          nameNorm: t.nameNorm,
        });
      }
    }

    const candidateQueries: Array<Promise<CandidateClientRow[]>> = [];

    if (phones.length > 0) {
      // Numbers may be stored encrypted, so match the keyed blind index as well as
      // legacy plaintext rows (both are correct before, during and after the backfill).
      const phoneIndexes = phones
        .map((p) => this.pii?.phoneIndex(p))
        .filter((v): v is string => typeof v === 'string');
      candidateQueries.push(
        this.prisma.$queryRawUnsafe<CandidateClientRow[]>(
          `SELECT id, household_id, gn_id, name, name_norm, age, gender, phone_e164, whatsapp_e164
           FROM "clients"
           WHERE "deleted_at" IS NULL AND "duplicate_of" IS NULL
             AND ("phone_e164" = ANY($1::text[]) OR "phone_e164_bidx" = ANY($2::text[]))
           UNION
           SELECT id, household_id, gn_id, name, name_norm, age, gender, phone_e164, whatsapp_e164
           FROM "clients"
           WHERE "deleted_at" IS NULL AND "duplicate_of" IS NULL
             AND ("whatsapp_e164" = ANY($1::text[]) OR "whatsapp_e164_bidx" = ANY($2::text[]))`,
          phones,
          phoneIndexes,
        ),
      );
    }

    if (householdIds.length > 0) {
      candidateQueries.push(
        this.prisma.$queryRawUnsafe<CandidateClientRow[]>(
          `SELECT id, household_id, gn_id, name, name_norm, age, gender, phone_e164, whatsapp_e164
           FROM "clients"
           WHERE "household_id" = ANY($1::uuid[])
             AND "deleted_at" IS NULL
             AND "duplicate_of" IS NULL`,
          householdIds,
        ),
      );
    }

    for (const { gnId, nameNorm } of gnNameKeys.values()) {
      candidateQueries.push(
        this.prisma.$queryRawUnsafe<CandidateClientRow[]>(
          `SELECT id, household_id, gn_id, name, name_norm, age, gender, phone_e164, whatsapp_e164
           FROM "clients"
           WHERE "gn_id" = $1::uuid
             AND "deleted_at" IS NULL
             AND "duplicate_of" IS NULL
             AND "name_norm" % $2::varchar
           LIMIT 50`,
          gnId,
          nameNorm,
        ),
      );
    }

    const candidateBatches = await Promise.all(candidateQueries);
    // Raw SQL bypasses the ORM extension: decrypt stored numbers for scoring.
    this.pii?.decryptDeep(candidateBatches);
    const pool = new Map<string, DuplicateScoringInput>();

    for (const t of targets) {
      pool.set(t.id, {
        id: t.id,
        householdId: t.householdId,
        gnId: t.gnId,
        name: t.name,
        nameNorm: t.nameNorm,
        age: t.age,
        gender: t.gender,
        phone: t.phoneE164,
        whatsapp: t.whatsappE164,
      });
    }

    for (const batch of candidateBatches) {
      if (!Array.isArray(batch)) continue;
      for (const row of batch) {
        if (!pool.has(row.id)) {
          pool.set(row.id, {
            id: row.id,
            householdId: row.household_id,
            gnId: row.gn_id,
            name: row.name,
            nameNorm: row.name_norm,
            age: row.age,
            gender: row.gender,
            phone: row.phone_e164,
            whatsapp: row.whatsapp_e164,
          });
        }
      }
    }

    const allCandidates = Array.from(pool.values());
    const pairsToUpsert = new Map<
      string,
      {
        clientA: string;
        clientB: string;
        score: number;
        reasonsJson: string;
      }
    >();

    for (const t of targets) {
      const targetInput = pool.get(t.id)!;
      for (const other of allCandidates) {
        if (!other.id || other.id === t.id) continue;
        // Narrow comparison window cleanly: only pair records that actually share
        // phone/whatsapp, household, or GN (cross-GN requires exact same phone)
        const scored = scoreDuplicatePair(targetInput, other);
        if (scored.score < DUPLICATE_THRESHOLDS.possible) continue;

        const [clientA, clientB] =
          t.id < other.id ? [t.id, other.id] : [other.id, t.id];
        const pairKey = `${clientA}:${clientB}`;
        if (!pairsToUpsert.has(pairKey)) {
          pairsToUpsert.set(pairKey, {
            clientA,
            clientB,
            score: scored.score,
            reasonsJson: JSON.stringify(scored.reasons),
          });
        }
      }
    }

    await this.closeStalePairs(targets.map((t) => t.id), pool);

    if (pairsToUpsert.size === 0) return 0;

    const pairs = Array.from(pairsToUpsert.values());
    const valuesClauses: string[] = [];
    const params: any[] = [];
    pairs.forEach((p, idx) => {
      const base = idx * 4;
      valuesClauses.push(
        `($${base + 1}::uuid, $${base + 2}::uuid, $${base + 3}::int, $${base + 4}::jsonb, 'open')`,
      );
      params.push(p.clientA, p.clientB, p.score, p.reasonsJson);
    });

    await this.prisma.$executeRawUnsafe(
      `INSERT INTO "duplicate_candidates" ("client_a", "client_b", "score", "reasons", "status")
       VALUES ${valuesClauses.join(', ')}
       ON CONFLICT ("client_a", "client_b") DO UPDATE SET
         "score" = EXCLUDED."score",
         "reasons" = EXCLUDED."reasons"
       WHERE "duplicate_candidates"."status" = 'open'`,
      ...params,
    );

    return pairs.length;
  }

  /**
   * Removes open pairs that no longer match after a correction. Each existing pair is
   * scored again directly, so a match outside the candidate search is not lost.
   */
  private async closeStalePairs(
    targetIds: string[],
    pool: Map<string, DuplicateScoringInput>,
  ): Promise<void> {
    const open = await this.prisma.duplicateCandidate?.findMany?.({
      where: {
        status: DuplicateStatus.open,
        OR: [{ clientA: { in: targetIds } }, { clientB: { in: targetIds } }],
      },
      select: { clientA: true, clientB: true },
    });
    if (!open?.length) return;

    const missing = [...new Set(open.flatMap((p) => [p.clientA, p.clientB]))].filter(
      (id) => !pool.has(id),
    );
    const others = missing.length
      ? await this.prisma.client.findMany({ where: { id: { in: missing } } })
      : [];
    const inputs = new Map(pool);
    for (const c of others) {
      inputs.set(c.id, {
        id: c.id,
        householdId: c.householdId,
        gnId: c.gnId,
        name: c.name,
        nameNorm: c.nameNorm,
        age: c.age,
        gender: c.gender,
        phone: c.phoneE164,
        whatsapp: c.whatsappE164,
      });
    }

    const stale = open.filter((p) => {
      const a = inputs.get(p.clientA);
      const b = inputs.get(p.clientB);
      return !!a && !!b && scoreDuplicatePair(a, b).score < DUPLICATE_THRESHOLDS.possible;
    });
    if (stale.length === 0) return;
    await this.prisma.duplicateCandidate.deleteMany({
      where: {
        status: DuplicateStatus.open,
        OR: stale.map((p) => ({ clientA: p.clientA, clientB: p.clientB })),
      },
    });
  }

  /**
   * Confirms a duplicate candidate pair (L4 CDC Secretary for own team, or L00 Super Admin).
   * Sets clients.duplicate_of without deleting records, writes audit trail, and marks team stats dirty.
   */
  async confirmDuplicate(
    caller: ScopeContext,
    candidateId: string,
    dto: ConfirmDuplicateDto,
  ) {
    if (
      caller.role !== UserRole.sda &&
      caller.role !== UserRole.cdc_secretary &&
      caller.role !== UserRole.super_admin
    ) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_ROLE',
        message:
          'Only SDAs, CDC Secretaries, and Super Admins can confirm duplicates',
      });
    }

    const candidate = await this.prisma.duplicateCandidate.findUnique({
      where: { id: candidateId },
      include: {
        clientARecord: true,
        clientBRecord: true,
      },
    });

    if (!candidate) {
      throw new NotFoundException({
        code: 'DUPLICATE_NOT_FOUND',
        message: 'Duplicate candidate not found',
      });
    }

    this.assertStillOpen(candidate.status);

    const recordA = candidate.clientARecord;
    const recordB = candidate.clientBRecord;
    if (!recordA || !recordB) {
      throw new NotFoundException({
        code: 'CLIENT_NOT_FOUND',
        message: 'Associated client record not found',
      });
    }

    if (caller.role === UserRole.sda) {
      if (
        !caller.dsId ||
        (recordA.dsId !== caller.dsId && recordB.dsId !== caller.dsId)
      ) {
        throw new ForbiddenException({
          code: 'OUT_OF_SCOPE_DS',
          message:
            'SDA can only resolve duplicate candidates within their assigned DS division',
        });
      }
    } else if (caller.role === UserRole.cdc_secretary) {
      if (
        !this.isInSecretaryScope(caller, recordA) &&
        !this.isInSecretaryScope(caller, recordB)
      ) {
        throw new ForbiddenException({
          code: 'OUT_OF_SCOPE_TEAM',
          message:
            'CDC Secretary can only resolve duplicate candidates within their assigned GN division or team',
        });
      }
    }

    let canonicalClientId = dto.canonicalClientId;
    if (canonicalClientId) {
      if (
        canonicalClientId !== candidate.clientA &&
        canonicalClientId !== candidate.clientB
      ) {
        throw new BadRequestException({
          code: 'INVALID_CANONICAL_CLIENT',
          message:
            'canonicalClientId must be either clientA or clientB of this candidate pair',
        });
      }
    } else {
      // Default to whichever record is not already marked duplicate, else earlier createdAt
      if (recordA.duplicateOf && !recordB.duplicateOf) {
        canonicalClientId = recordB.id;
      } else if (recordB.duplicateOf && !recordA.duplicateOf) {
        canonicalClientId = recordA.id;
      } else {
        canonicalClientId =
          recordA.createdAt <= recordB.createdAt ? recordA.id : recordB.id;
      }
    }

    const duplicateClientId =
      canonicalClientId === recordA.id ? recordB.id : recordA.id;
    const duplicateRecord =
      duplicateClientId === recordA.id ? recordA : recordB;

    if (caller.role === UserRole.sda && duplicateRecord.dsId !== caller.dsId) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_DS',
        message:
          'SDA cannot mark a client belonging to another DS division as duplicate',
      });
    }

    if (
      caller.role === UserRole.cdc_secretary &&
      !this.isInSecretaryScope(caller, duplicateRecord)
    ) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_TEAM',
        message:
          'CDC Secretary cannot mark a client belonging to another GN division or team as duplicate',
      });
    }

    const now = new Date();
    const auditReason =
      dto.reason?.trim() ||
      `Duplicate confirmed against canonical client ${canonicalClientId} (candidate ${candidate.id})`;

    return this.prisma.$transaction(async (tx) => {
      // One confirmation at a time: two opposite ones made together would otherwise
      // both pass the checks and leave the records pointing at each other.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('grs.duplicate_confirm'))`;
      const current = await tx.duplicateCandidate.findUnique({
        where: { id: candidateId },
        select: { status: true },
      });
      this.assertStillOpen(current?.status);

      // Follow the kept record's links: reaching the other one would make a circle,
      // and every record in a circle is left out of the counts.
      const seen = new Set<string>();
      let next: string | null = canonicalClientId!;
      while (next && !seen.has(next)) {
        seen.add(next);
        const linked: { duplicateOf: string | null } | null =
          await tx.client.findUnique({
            where: { id: next },
            select: { duplicateOf: true },
          });
        next = linked?.duplicateOf ?? null;
        if (next === duplicateClientId) {
          throw new ConflictException({
            code: 'DUPLICATE_CYCLE',
            message:
              'Cannot keep this record: it would link the duplicates in a circle. Keep the other record instead.',
          });
        }
      }

      // The history entry below carries the reason; the trigger must not add another.
      await tx.$executeRaw`SELECT set_config('grs.audit_by_service', '1', true)`;
      const updatedDuplicateClient = await tx.client.update({
        where: { id: duplicateClientId },
        data: {
          duplicateOf: canonicalClientId,
          updatedBy: caller.userId,
        },
      });

      await tx.clientAudit.create({
        data: {
          clientId: duplicateClientId,
          changedBy: caller.userId,
          before: duplicateRecord as any,
          after: updatedDuplicateClient as any,
          reason: auditReason.slice(0, 255),
        },
      });

      const updatedCandidate = await tx.duplicateCandidate.update({
        where: { id: candidateId },
        data: {
          status: DuplicateStatus.confirmed,
          reviewedBy: caller.userId,
          reviewedAt: now,
        },
      });

      const dirtyTeamIds = Array.from(
        new Set(
          [recordA.teamId, recordB.teamId].filter((id): id is string =>
            Boolean(id),
          ),
        ),
      );
      if (dirtyTeamIds.length > 0) {
        await tx.team.updateMany({
          where: { id: { in: dirtyTeamIds } },
          data: { statsDirtyAt: now },
        });
      }

      this.logger.log(
        `Duplicate candidate ${candidateId} confirmed (${duplicateClientId} -> ${canonicalClientId}) by ${caller.userId}`,
      );

      return {
        ...updatedCandidate,
        canonicalClientId,
        duplicateClientId,
      };
    });
  }

  /**
   * Dismisses a duplicate candidate pair (L4 CDC Secretary for own team, or L00 Super Admin).
   */
  async dismissDuplicate(
    caller: ScopeContext,
    candidateId: string,
    dto: DismissDuplicateDto,
  ) {
    if (
      caller.role !== UserRole.sda &&
      caller.role !== UserRole.cdc_secretary &&
      caller.role !== UserRole.super_admin
    ) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_ROLE',
        message:
          'Only SDAs, CDC Secretaries, and Super Admins can dismiss duplicates',
      });
    }

    const candidate = await this.prisma.duplicateCandidate.findUnique({
      where: { id: candidateId },
      include: {
        clientARecord: { select: { id: true, teamId: true, dsId: true, gnId: true } },
        clientBRecord: { select: { id: true, teamId: true, dsId: true, gnId: true } },
      },
    });

    if (!candidate) {
      throw new NotFoundException({
        code: 'DUPLICATE_NOT_FOUND',
        message: 'Duplicate candidate not found',
      });
    }

    if (caller.role === UserRole.sda) {
      if (
        !caller.dsId ||
        (candidate.clientARecord?.dsId !== caller.dsId &&
          candidate.clientBRecord?.dsId !== caller.dsId)
      ) {
        throw new ForbiddenException({
          code: 'OUT_OF_SCOPE_DS',
          message:
            'SDA can only dismiss duplicate candidates within their assigned DS division',
        });
      }
    } else if (caller.role === UserRole.cdc_secretary) {
      if (
        !this.isInSecretaryScope(caller, candidate.clientARecord) &&
        !this.isInSecretaryScope(caller, candidate.clientBRecord)
      ) {
        throw new ForbiddenException({
          code: 'OUT_OF_SCOPE_TEAM',
          message:
            'CDC Secretary can only dismiss duplicate candidates within their assigned GN division or team',
        });
      }
    }

    this.assertStillOpen(candidate.status);

    const now = new Date();
    const existingReasons =
      candidate.reasons && typeof candidate.reasons === 'object'
        ? (candidate.reasons as Record<string, any>)
        : {};

    // The status condition stops a dismiss overwriting a confirm made meanwhile.
    const updated = await this.prisma.duplicateCandidate.update({
      where: { id: candidateId, status: candidate.status },
      data: {
        status: DuplicateStatus.dismissed,
        reviewedBy: caller.userId,
        reviewedAt: now,
        ...(dto.reason?.trim()
          ? {
            reasons: {
              ...existingReasons,
              dismissReason: dto.reason.trim().slice(0, 255),
            },
          }
          : {}),
      },
    }).catch((err: { code?: string }) => {
      if (err?.code !== 'P2025') throw err;
      throw new ConflictException({
        code: 'DUPLICATE_ALREADY_REVIEWED',
        message: 'This duplicate was reviewed by someone else. Reload the list.',
      });
    });

    this.logger.log(
      `Duplicate candidate ${candidateId} dismissed by ${caller.userId}`,
    );

    return updated;
  }
}

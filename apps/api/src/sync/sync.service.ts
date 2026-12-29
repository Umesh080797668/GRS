import {
  Injectable,
  Logger,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { scopedRead } from '../prisma/rls-context';
import { PrismaService } from '../prisma/prisma.service';
import { LookupService } from '../lookups/lookup.service';
import { ScopeService } from '../common/scope/scope.service';
import { AppConfigService } from '../config/app-config.service';
import { DuplicatesService } from '../duplicates/duplicates.service';
import { PiiCodec } from '../common/crypto/pii-codec';
import { UserRole, type ScopeContext } from '../common/scope/scope.types';
import {
  SyncPushDto,
  SyncPushResponse,
  SyncRecordResultItem,
  SyncHouseholdResultItem,
} from './dto/sync-push.dto';
import { SyncChangesResponse } from './dto/sync-changes.dto';
import { normalizeDuplicateName } from '../duplicates/duplicate-scoring';
import {
  ClientContentHashInput,
  computeClientContentHash,
} from './sync-content-hash';
import { errorMessage, errorStack } from '../common/util/errors';
import {
  finishedHouseholdScopeRejection,
  clientWriteScopeRejection,
} from './sync-push-scope';
import {
  buildKeysetFilter,
  encodeSyncCursor,
  mergeDeletedHouseholds,
  parseSyncCursor,
  type KeysetPoint,
} from './sync-changes';
import { parseGpsFix } from '../back-checks/gps-fix';
import { buildBulkUpsertStatement } from './sync-push-sql';
import { sealClientPhones } from './sync-push-seal';
import { UUID_REGEX, validatePushRecord } from './sync-push-validation';
import type { UpsertCandidate, ValidPushRecord } from './sync-push.types';

export interface AreaSyncResult {
  items: any[];
  nextCursor: string | null;
  hasMore: boolean;
  total: number;
  lookups?: Record<string, any[]>;
}
import { tapTime } from '../households/tap-time';

@Injectable()
export class SyncService {
  private readonly logger = new Logger(SyncService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly lookupService: LookupService,
    private readonly scopeService: ScopeService,
    private readonly configService: AppConfigService,
    @Optional() private readonly duplicatesService?: DuplicatesService,
    @Optional() private readonly pii?: PiiCodec,
  ) { }

  /**
   * Normalizes a person name according to Build Plan §9:
   * NFC, lowercase, strip honorifics, remove punctuation and zero-width characters, sort name tokens.
   */
  static normalizeName(name: string): string {
    return normalizeDuplicateName(name);
  }

  /**
   * Deterministic SHA-256 hash of client core content for duplicate & retry idempotency.
   * Implementation lives in sync-content-hash.ts.
   */
  static computeContentHash(data: ClientContentHashInput): string {
    return computeClientContentHash(data);
  }

  /**
   * Paged, resumable area download endpoint per DD-Campaign_Agent_Build_Plan.md §6.2.
   */
  async getAreaData(
    user: ScopeContext,
    cursor?: string,
    limit: number = 500,
    targetGnId?: string,
  ): Promise<AreaSyncResult> {
    if (!user || !user.role) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_SCOPE',
        message_key: 'errors.scope.missing_role',
      });
    }

    const where = this.scopeService.getHouseholdScopeFilter(user);

    if (targetGnId && targetGnId.trim()) {
      const cleanGnId = targetGnId.trim();
      if (user.role === UserRole.cdc_secretary) {
        let isAssigned = user.gnId === cleanGnId;
        if (!isAssigned) {
          const assignment = await this.prisma.profileAssignment.findFirst({
            where: {
              profileId: user.userId,
              gnId: cleanGnId,
              validTo: null,
            },
          });
          if (assignment) {
            isAssigned = true;
          }
        }
        if (!isAssigned) {
          throw new ForbiddenException({
            code: 'OUT_OF_SCOPE_GN',
            message: 'GN division is outside your assigned scope',
          });
        }
        delete where.teamId;
        delete where.OR;
        where.gnId = cleanGnId;
      } else if (
        user.role === UserRole.super_admin ||
        user.role === UserRole.admin ||
        user.role === UserRole.cg
      ) {
        where.gnId = cleanGnId;
      } else if (user.role === UserRole.sda) {
        const gn = await this.prisma.gnDivision.findUnique({
          where: { id: cleanGnId },
        });
        if (!gn || gn.dsId !== user.dsId) {
          throw new ForbiddenException({
            code: 'OUT_OF_SCOPE_DS',
            message: 'GN division is outside your assigned DS division',
          });
        }
        where.gnId = cleanGnId;
      } else if (user.role === UserRole.dc) {
        const gn = await this.prisma.gnDivision.findUnique({
          where: { id: cleanGnId },
          include: { ds: true },
        });
        if (!gn || gn.ds.districtId !== user.districtId) {
          throw new ForbiddenException({
            code: 'OUT_OF_SCOPE_DISTRICT',
            message: 'GN division is outside your assigned district',
          });
        }
        where.gnId = cleanGnId;
      } else if (user.role === UserRole.team_member) {
        if (user.gnId && user.gnId !== cleanGnId) {
          throw new ForbiddenException({
            code: 'OUT_OF_SCOPE_GN',
            message: 'GN division is outside your assigned team scope',
          });
        }
      }
    }
    const take = Math.min(Math.max(1, limit), 500);

    const queryArgs: any = {
      where,
      orderBy: [{ serialNo: 'asc' }, { id: 'asc' }],
      take: take + 1,
    };

    if (cursor) {
      queryArgs.cursor = { id: cursor };
      queryArgs.skip = 1;
    }

    // Second layer: with RLS_SCOPE_ENABLED the database itself hides other areas' rows.
    const [households, totalCount] = await scopedRead(
      this.prisma,
      user.userId,
      (db) =>
        Promise.all([
          db.household.findMany(queryArgs),
          db.household.count({ where }),
        ]),
    );

    const hasMore = households.length > take;
    const items = hasMore ? households.slice(0, take) : households;
    const nextCursor = hasMore ? items[items.length - 1].id : null;

    let lookups: Record<string, any[]> | undefined;
    if (!cursor) {
      try {
        const catLookups = await this.lookupService.getCategorizedLookups();
        lookups = catLookups.categories;
      } catch (err: any) {
        this.logger.warn(
          `Failed to attach lookups to initial area sync: ${err.message}`,
        );
      }
    }

    return {
      items: items.map((h) => ({
        id: h.id,
        districtId: h.districtId,
        dsId: h.dsId,
        gnId: h.gnId,
        teamId: h.teamId,
        serialNo: h.serialNo,
        houseNo: h.houseNo,
        houseNoNorm: h.houseNoNorm,
        houseLeaderName: h.houseLeaderName,
        address: h.address,
        villageName: h.villageName,
        isEpf: h.isEpf,
        isEtf: h.isEtf,
        isAswesuma: h.isAswesuma,
        isSamurdhi: h.isSamurdhi,
        isNonBeneficiary: h.isNonBeneficiary,
        hasSpecialNeeds: h.hasSpecialNeeds,
        targetFemale: h.targetFemale,
        targetMale: h.targetMale,
        ageGroupMin: h.ageGroupMin,
        ageGroupMax: h.ageGroupMax,
        langSinhala: h.langSinhala,
        langTamil: h.langTamil,
        langEnglish: h.langEnglish,
        visitStatus: h.visitStatus ?? 'not_started',
        finishedAt: h.finishedAt ? h.finishedAt.toISOString() : null,
        finishedBy: h.finishedBy ?? null,
        version: h.version,
        createdAt: h.createdAt.toISOString(),
        updatedAt: h.updatedAt.toISOString(),
      })),
      nextCursor,
      hasMore,
      total: totalCount,
      lookups,
    };
  }

  /**
   * Incremental sync changes feed (delta) since cursor/timestamp per Build Plan §8.3 & Blueprint §6.2.
   * Returns household updates, soft-deletions, and server updates.
   */
  async getChanges(
    user: ScopeContext,
    since?: string,
    cursor?: string,
    limit: number = 500,
  ): Promise<SyncChangesResponse> {
    if (!user || !user.role) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_SCOPE',
        message_key: 'errors.scope.missing_role',
      });
    }

    // Take timestamp BEFORE running queries and subtract 5-second buffer (safe window)
    // to prevent concurrent transaction overlap or clock skew from skipping updates.
    // Client upserts are idempotent, so re-processing overlap is safe.
    const queryStartTime = new Date();
    const safeServerTime = new Date(
      queryStartTime.getTime() - 5000,
    ).toISOString();

    const whereScope = this.scopeService.getHouseholdScopeFilter(user);
    const sinceDate = since ? new Date(since) : new Date(0);

    // For Level 5 (team_member), active households must strictly match their teamId.
    // An unassigned house (teamId: null) or reassigned house must NOT be returned in updatedHouseholds.
    const householdFilter =
      user.role === UserRole.team_member && user.teamId
        ? { teamId: user.teamId, deletedAt: null }
        : { ...whereScope, deletedAt: null };

    const clientFilter = this.scopeService.getClientScopeFilter(user);

    const parsedCursor = parseSyncCursor(cursor);

    const take = limit && limit > 0 ? limit : 500;

    // Composite keyset (timestamp, id); see sync-changes.ts
    const keyset = (
      baseWhere: Record<string, unknown>,
      timestampField: string,
      cursorObj?: KeysetPoint,
    ) => buildKeysetFilter(baseWhere, timestampField, cursorObj, sinceDate);

    const householdQueryArgs: any = {
      where: parsedCursor.h
        ? keyset(householdFilter, 'updatedAt', parsedCursor.h)
        : {
          ...householdFilter,
          updatedAt: { gt: sinceDate },
        },
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      take: take + 1,
    };
    if (parsedCursor.isLegacy && cursor) {
      householdQueryArgs.cursor = { id: cursor };
      householdQueryArgs.skip = 1;
    }

    // Deleted rows are gone; the feed is served from the ID-only deleted_records.
    // Its columns match the scope filters, apart from deletedAt: null.
    const { deletedAt: _h, ...deletedHouseScope } = whereScope;
    const { deletedAt: _c, ...deletedClientScope } = clientFilter;
    const deletedArgs = (
      entity: 'household' | 'client',
      scope: Record<string, any>,
      cursorObj?: { t: string; id: string },
    ) => ({
      where: {
        AND: [{ entity }, keyset(scope, 'deletedAt', cursorObj)],
      },
      select: { id: true, deletedAt: true },
      orderBy: [{ deletedAt: 'asc' as const }, { id: 'asc' as const }],
      take: take + 1,
    });

    // Level 4 works at GN scope, so a house leaving a team must not vanish from their phone.
    const unassignedQueryArgs: any =
      user.teamId &&
        user.role !== UserRole.cdc_secretary &&
        this.prisma.householdUnassignment
        ? {
          where: keyset(
            { teamId: user.teamId },
            'unassignedAt',
            parsedCursor.u,
          ),
          select: {
            id: true,
            householdId: true,
            unassignedAt: true,
          },
          orderBy: [{ unassignedAt: 'asc' }, { id: 'asc' }],
          take: take + 1,
        }
        : null;

    const clientQueryArgs: any = {
      where: keyset(clientFilter, 'updatedAt', parsedCursor.c),
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      take: take + 1,
    };

    const [
      rawUpdatedHouseholds,
      rawDeletedHouseholds,
      rawUnassignedFromTeam,
      rawUpdatedClients,
      rawDeletedClients,
    ] = await Promise.all([
      scopedRead(this.prisma, user.userId, (db) =>
        db.household.findMany(householdQueryArgs),
      ),
      this.prisma.deletedRecord?.findMany(
        deletedArgs('household', deletedHouseScope, parsedCursor.d),
      ) ?? Promise.resolve([]),
      unassignedQueryArgs
        ? this.prisma.householdUnassignment.findMany(unassignedQueryArgs)
        : Promise.resolve([]),
      scopedRead(this.prisma, user.userId, (db) =>
        db.client.findMany(clientQueryArgs),
      ),
      this.prisma.deletedRecord?.findMany(
        deletedArgs('client', deletedClientScope, parsedCursor.x),
      ) ?? Promise.resolve([]),
    ]);

    const hasMoreDeletedClients = rawDeletedClients.length > take;
    const deletedClients = rawDeletedClients.slice(0, take);

    const hasMoreHouseholds = rawUpdatedHouseholds.length > take;
    const updatedHouseholds = hasMoreHouseholds
      ? rawUpdatedHouseholds.slice(0, take)
      : rawUpdatedHouseholds;

    const hasMoreDeleted = rawDeletedHouseholds.length > take;
    const deletedHouseholds = hasMoreDeleted
      ? rawDeletedHouseholds.slice(0, take)
      : rawDeletedHouseholds;

    const hasMoreUnassigned = rawUnassignedFromTeam.length > take;
    const unassignedFromTeam = hasMoreUnassigned
      ? rawUnassignedFromTeam.slice(0, take)
      : rawUnassignedFromTeam;

    const hasMoreClients = rawUpdatedClients.length > take;
    const updatedClients = hasMoreClients
      ? rawUpdatedClients.slice(0, take)
      : rawUpdatedClients;

    const hasMore =
      hasMoreHouseholds ||
      hasMoreDeleted ||
      hasMoreUnassigned ||
      hasMoreClients ||
      hasMoreDeletedClients;

    const nextCursor: string | null = hasMore
      ? encodeSyncCursor(parsedCursor, {
        h: updatedHouseholds[updatedHouseholds.length - 1],
        d: deletedHouseholds[deletedHouseholds.length - 1],
        u: unassignedFromTeam[unassignedFromTeam.length - 1],
        c: updatedClients[updatedClients.length - 1],
        x: deletedClients[deletedClients.length - 1],
      })
      : null;

    // Check which unassigned houses are currently assigned to the team (re-claimed)
    const currentlyOnTeamIds = new Set<string>();
    if (user.teamId && unassignedFromTeam.length > 0) {
      const activeOnTeam = await this.prisma.household.findMany({
        where: {
          id: { in: unassignedFromTeam.map((u) => u.householdId) },
          teamId: user.teamId,
          deletedAt: null,
        },
        select: { id: true },
      });
      for (const h of activeOnTeam) {
        currentlyOnTeamIds.add(h.id);
      }
    }

    const deletedMap = mergeDeletedHouseholds(
      deletedHouseholds,
      unassignedFromTeam,
      currentlyOnTeamIds,
      updatedHouseholds,
    );

    return {
      serverTime: safeServerTime,
      households: updatedHouseholds.map((h) => ({
        id: h.id,
        districtId: h.districtId,
        dsId: h.dsId,
        gnId: h.gnId,
        teamId: h.teamId,
        serialNo: h.serialNo,
        houseNo: h.houseNo,
        houseNoNorm: h.houseNoNorm,
        houseLeaderName: h.houseLeaderName,
        address: h.address,
        villageName: h.villageName,
        isEpf: h.isEpf,
        isEtf: h.isEtf,
        isAswesuma: h.isAswesuma,
        isSamurdhi: h.isSamurdhi,
        isNonBeneficiary: h.isNonBeneficiary,
        hasSpecialNeeds: h.hasSpecialNeeds,
        targetFemale: h.targetFemale,
        targetMale: h.targetMale,
        ageGroupMin: h.ageGroupMin,
        ageGroupMax: h.ageGroupMax,
        langSinhala: h.langSinhala,
        langTamil: h.langTamil,
        langEnglish: h.langEnglish,
        visitStatus: h.visitStatus ?? 'not_started',
        finishedAt: h.finishedAt ? h.finishedAt.toISOString() : null,
        finishedBy: h.finishedBy ?? null,
        version: h.version,
        createdAt: h.createdAt.toISOString(),
        updatedAt: h.updatedAt.toISOString(),
      })),
      deletedHouseholds: Array.from(deletedMap.values()),
      deletedClients: deletedClients.map((d) => d.id),
      clients: updatedClients.map((c) => ({
        id: c.id,
        householdId: c.householdId,
        name: c.name,
        nameNorm: c.nameNorm,
        age: c.age,
        gender: c.gender,
        address: c.address,
        phoneRaw: c.phoneRaw,
        phoneE164: c.phoneE164,
        whatsappRaw: c.whatsappRaw,
        whatsappE164: c.whatsappE164,
        highestEducation: c.highestEducation,
        highestVocational: c.highestVocational,
        interestedVocationalStream: c.interestedVocationalStream,
        interestedJob: c.interestedJob,
        isEpf: c.isEpf,
        isEtf: c.isEtf,
        isAswesuma: c.isAswesuma,
        isSamurdhi: c.isSamurdhi,
        hasSpecialNeeds: c.hasSpecialNeeds,
        futureHopes: c.futureHopes,
        infoProvidedBy: c.infoProvidedBy,
        infoProvidedByOther: c.infoProvidedByOther,
        consentGiven: c.consentGiven,
        consentAt: c.consentAt?.toISOString(),
        serverVersion: c.serverVersion,
        contentHash: c.contentHash,
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
      })),
      nextCursor,
      hasMore,
    };
  }

  /**
   * Bulk upsert client survey records (POST /sync/push) per Build Plan §8.3.
   * Invariants:
   * 1. Validate every record in code against shared rules (Appendix A vectors).
   * 2. Query 1: Load existing client rows.
   * 3. Query 2: Load households for scope & soft-deletion checks.
   * 4. Query 3: Execute single bulk SQL statement with ON CONFLICT DO UPDATE and RETURNING.
   * 5. Total database queries <= 3 for a 50-record batch.
   *
   * This method only orchestrates; each phase lives in a focused helper (see sync-push-*.ts for the pure parts).
   */
  async pushRecords(
    user: ScopeContext,
    dto: SyncPushDto,
  ): Promise<SyncPushResponse> {
    if (!user || !user.role || !user.userId) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_SCOPE',
        message_key: 'errors.scope.missing_role',
      });
    }

    const assignedGns = await this.resolveAssignedGns(user);
    const finishedHouseholds = await this.completeFinishedHouseholds(
      user,
      dto,
      assignedGns,
    );

    if (!dto.records || dto.records.length === 0) {
      return { results: [], finishedHouseholds };
    }

    const results: SyncRecordResultItem[] = new Array(dto.records.length);

    // STEP 1: code-level validation across all records
    const validRecords = await this.validatePushBatch(dto, results);
    if (validRecords.length === 0) {
      await this.logRejections(user, dto, results);
      return { results, finishedHouseholds };
    }

    // STEPS 2-3: database lookups, then per-record business decisions (§8.3 #3)
    const toUpsert = await this.decidePushRecords(
      user,
      validRecords,
      assignedGns,
      results,
    );

    // STEP 4: single bulk upsert
    if (toUpsert.length > 0) {
      await this.bulkUpsertClients(user, dto, toUpsert, results);
    }

    await this.saveLocations(validRecords, results);
    await this.logRejections(user, dto, results);

    return { results, finishedHouseholds };
  }

  /**
   * Stores the GPS fix of accepted records (first fix wins). Best-effort: a failure here never
   * changes a record's sync result.
   */
  /** Keeps area and error code only, so repeated sync mistakes can be corrected. */
  private async logRejections(user: ScopeContext, dto: SyncPushDto, results: SyncRecordResultItem[]) {
    try {
      const bad = dto.records
        .map((record: unknown, i) => ({ record: record as { householdId: string }, result: results[i] }))
        .filter((x) => x.result?.status === 'rejected');
      if (!bad.length) return;
      const households = await this.prisma.household.findMany({
        where: { id: { in: bad.map((x) => x.record.householdId).filter((id) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) } },
        select: { id: true, gnId: true },
      });
      const rejected = bad.flatMap(({ record, result }) => {
        const gnId = households.find((h) => h.id === record.householdId)?.gnId ?? user.gnId;
        return gnId ? [{ id: result.id, gnId, code: result.code ?? 'REJECTED' }] : [];
      });
      if (!rejected.length) return;
      await this.prisma.syncLog.create({
        data: { userId: user.userId, recordsSent: dto.records.length, status: 'rejected', details: { rejected } },
      });
    } catch {
      // Logging must never fail a sync.
    }
  }

  private async saveLocations(
    validRecords: ValidPushRecord[],
    results: SyncRecordResultItem[],
  ): Promise<void> {
    const rows = validRecords.flatMap((v) => {
      if (results[v.index]?.status !== 'ok') return [];
      const fix = parseGpsFix(
        (v.record.data as Record<string, unknown> | undefined)?.gps,
      );
      return fix
        ? [
          {
            clientId: v.record.id,
            householdId: v.normalized.householdId,
            ...fix,
          },
        ]
        : [];
    });
    if (rows.length === 0) return;
    try {
      await this.prisma.clientLocation.createMany({
        data: rows,
        skipDuplicates: true,
      });
    } catch (err: unknown) {
      this.logger.warn(
        `Location save skipped for ${rows.length} record(s): ${errorMessage(err) || 'unknown'}`,
      );
    }
  }

  /**
   * GN divisions the caller may write into. Only Level 4 (cdc_secretary) can hold several (Decision C23);
   * for every other role this is the single GN on the session (or empty).
   */
  private async resolveAssignedGns(user: ScopeContext): Promise<Set<string>> {
    const assignedGns = new Set<string>();
    if (user.gnId) assignedGns.add(user.gnId);

    if (user.role === UserRole.cdc_secretary) {
      try {
        const assignments = await this.prisma.profileAssignment.findMany({
          where: { profileId: user.userId, validTo: null },
          select: { gnId: true },
        });
        for (const a of assignments) {
          if (a.gnId) assignedGns.add(a.gnId);
        }
      } catch {
        // Assignment lookup is best-effort: the session GN above remains the fallback scope.
      }
    }
    return assignedGns;
  }

  /** Marks households as finished (visit completed) for `dto.finishedHouseholdIds`. */
  private async completeFinishedHouseholds(
    user: ScopeContext,
    dto: SyncPushDto,
    assignedGns: ReadonlySet<string>,
  ): Promise<SyncHouseholdResultItem[]> {
    const finishedHouseholdsResults: SyncHouseholdResultItem[] = [];

    if (dto.finishedHouseholdIds && dto.finishedHouseholdIds.length > 0) {
      const households = await this.prisma.household.findMany({
        where: {
          id: { in: dto.finishedHouseholdIds },
          deletedAt: null,
        },
      });

      const householdMap = new Map(households.map((h) => [h.id, h]));
      const toUpdateIds: string[] = [];
      const now = new Date();
      const tappedTimes = new Map<string, Date>();

      for (const hid of dto.finishedHouseholdIds) {
        const household = householdMap.get(hid);
        if (!household) {
          finishedHouseholdsResults.push({
            id: hid,
            status: 'not_found',
            code: 'HOUSEHOLD_NOT_FOUND',
            message: 'Household not found or deleted',
          });
          continue;
        }

        // Scope check (role rules live in sync-push-scope.ts)
        const rejection = finishedHouseholdScopeRejection(
          user,
          household,
          assignedGns,
        );
        if (rejection) {
          finishedHouseholdsResults.push({ id: hid, ...rejection });
          continue;
        }

        const tappedAt = tapTime(
          dto.finishedHouseholdAges?.[hid],
          now.getTime(),
        );

        // Idempotency safeguard: if already completed, don't re-dirty version, finishedAt, or stats!
        if (household.visitStatus === 'completed') {
          // Remember the latest finish, so a reopen tapped before it stays ignored.
          if (
            tappedAt &&
            household.finishedAt &&
            tappedAt > household.finishedAt
          ) {
            await this.prisma.household.updateMany({
              where: { id: hid },
              data: { finishedAt: tappedAt, finishedBy: user.userId },
            });
          }
          finishedHouseholdsResults.push({
            id: hid,
            status: 'already_finished',
          });
          continue;
        }

        // Tapped before the house was last reopened: the reopen wins.
        if (
          tappedAt &&
          household.reopenedAt &&
          tappedAt < household.reopenedAt
        ) {
          finishedHouseholdsResults.push({ id: hid, status: 'superseded' });
          continue;
        }

        if (tappedAt) tappedTimes.set(hid, tappedAt);
        toUpdateIds.push(hid);
      }

      if (toUpdateIds.length > 0) {
        // One update per distinct finish time (a single one when no ages are sent).
        const idsByTime = new Map<number, string[]>();
        for (const id of toUpdateIds) {
          const at = (tappedTimes.get(id) ?? now).getTime();
          idsByTime.set(at, [...(idsByTime.get(at) ?? []), id]);
        }
        for (const [at, ids] of idsByTime) {
          await this.prisma.household.updateMany({
            where: {
              id: { in: ids },
              visitStatus: { not: 'completed' },
            },
            data: {
              visitStatus: 'completed',
              finishedAt: new Date(at),
              finishedBy: user.userId,
              version: { increment: 1 },
              updatedAt: now,
            },
          });
        }

        // Dirty the team that owns each house: a secretary or SDA may have no team.
        const teamIds = new Set(
          toUpdateIds
            .map((id) => householdMap.get(id)?.teamId)
            .filter((id): id is string => Boolean(id)),
        );
        for (const teamId of teamIds) {
          await this.prisma.$executeRawUnsafe?.(
            `UPDATE teams SET stats_dirty_at = now() WHERE id = $1::uuid`,
            teamId,
          );
        }

        for (const hid of toUpdateIds) {
          finishedHouseholdsResults.push({
            id: hid,
            status: 'ok',
          });
        }
      }
    }

    return finishedHouseholdsResults;
  }

  /** STEP 1 — validates and normalises every record; rejections are written into `results`. */
  private async validatePushBatch(
    dto: SyncPushDto,
    results: SyncRecordResultItem[],
  ): Promise<ValidPushRecord[]> {
    const validRecords: ValidPushRecord[] = [];
    const ctx = {
      activeLookups: await this.lookupService.getActiveLookupCodesByCategory(),
      currentConsentVersion: await this.configService.getConsentVersion(),
    };

    const seenClientIds = new Set<string>();
    for (let i = 0; i < dto.records.length; i++) {
      const record = dto.records[i];
      if (!record.id || !UUID_REGEX.test(record.id)) {
        results[i] = {
          id: record.id || 'unknown',
          status: 'rejected',
          code: 'INVALID_CLIENT_ID',
          message: 'Client ID must be a valid UUID',
        };
        continue;
      }

      if (seenClientIds.has(record.id)) {
        results[i] = {
          id: record.id,
          status: 'rejected',
          code: 'DUPLICATE_IN_BATCH',
          message: 'Duplicate client ID in the same push batch',
        };
        continue;
      }
      seenClientIds.add(record.id);

      const outcome = validatePushRecord(record, ctx);
      if ('rejected' in outcome) {
        results[i] = outcome.rejected;
        continue;
      }
      validRecords.push({ index: i, record, normalized: outcome.normalized });
    }
    return validRecords;
  }

  /**
   * STEPS 2-3 — loads existing clients/households/tombstones in one parallel round, then decides per record whether
   * it is rejected (written into `results`) or becomes an upsert candidate.
   */
  private async decidePushRecords(
    user: ScopeContext,
    validRecords: ValidPushRecord[],
    assignedGns: ReadonlySet<string>,
    results: SyncRecordResultItem[],
  ): Promise<UpsertCandidate[]> {
    const clientIds = validRecords.map((v) => v.record.id);
    const householdIds = [
      ...new Set(validRecords.map((v) => v.normalized.householdId)),
    ];

    // Query 1 & Query 2 (dispatched together)
    const [existingClients, households, deletedRows, agentCanEditSetting] =
      await Promise.all([
        this.prisma.client.findMany({
          where: { id: { in: clientIds } },
          select: {
            id: true,
            collectedBy: true,
            householdId: true,
            serverVersion: true,
            contentHash: true,
            deletedAt: true,
          },
        }),
        this.prisma.household.findMany({
          where: { id: { in: householdIds } },
          select: {
            id: true,
            districtId: true,
            dsId: true,
            gnId: true,
            teamId: true,
            address: true,
            deletedAt: true,
          },
        }),
        this.prisma.deletedRecord?.findMany({
          where: { id: { in: clientIds } },
          select: { id: true },
        }) ?? Promise.resolve([]),
        this.prisma.systemSetting?.findUnique({
          where: { key: 'agent_can_edit_synced' },
          select: { value: true },
        }) ?? Promise.resolve(null),
      ]);
    const deletedIds = new Set(deletedRows.map((d) => d.id));
    const agentCanEditSynced = Boolean(agentCanEditSetting?.value);

    const existingMap = new Map<string, (typeof existingClients)[0]>(
      existingClients.map((c) => [c.id, c]),
    );
    const householdMap = new Map<string, (typeof households)[0]>(
      households.map((h) => [h.id, h]),
    );

    const toUpsert: UpsertCandidate[] = [];

    for (const item of validRecords) {
      const idx = item.index;
      const rec = item.record;
      const norm = item.normalized;
      const household = householdMap.get(norm.householdId);

      if (deletedIds.has(rec.id)) {
        results[idx] = {
          id: rec.id,
          status: 'forbidden',
          code: 'RECORD_DELETED',
          message: 'This record was deleted and cannot be uploaded again',
        };
        continue;
      }

      // Check household existence
      if (!household) {
        results[idx] = {
          id: rec.id,
          status: 'forbidden',
          code: 'HOUSEHOLD_NOT_FOUND',
          message: 'Target household not found',
        };
        continue;
      }

      // Check soft-deleted household (§8.3 forbidden)
      if (household.deletedAt) {
        results[idx] = {
          id: rec.id,
          status: 'forbidden',
          code: 'HOUSEHOLD_DELETED',
          message:
            'Target household has been deleted and cannot accept client records',
        };
        continue;
      }

      // Caller scope per role (§8.3, Blueprint §10.3, Decision C23) — rules in sync-push-scope.ts
      const scopeRejection = clientWriteScopeRejection(
        user,
        household,
        assignedGns,
      );
      if (scopeRejection) {
        results[idx] = {
          id: rec.id,
          status: 'forbidden',
          ...scopeRejection,
        };
        continue;
      }

      // Check existing client row
      const existing = existingMap.get(rec.id);
      if (existing) {
        // Never overwrite someone else's record (§8.3 #3)
        if (existing.collectedBy !== user.userId) {
          results[idx] = {
            id: rec.id,
            status: 'forbidden',
            code: 'RECORD_OWNED_BY_ANOTHER_USER',
            message: 'Client survey belongs to another agent',
          };
          continue;
        }

        if (existing.deletedAt != null || deletedIds.has(rec.id)) {
          results[idx] = {
            id: rec.id,
            status: 'rejected',
            code: 'RECORD_DELETED',
            message: 'Record has been deleted or erased',
          };
          continue;
        }

        // Retry after lost response (same content hash) -> return ok with existing server version
        if (existing.contentHash === norm.contentHash) {
          results[idx] = {
            id: rec.id,
            status: 'ok',
            server_version: existing.serverVersion,
          };
          continue;
        }

        // Different content: if caller is Level 5 -> locked unless agent_can_edit_synced is enabled (Decision C2)
        if (user.role === UserRole.team_member && !agentCanEditSynced) {
          results[idx] = {
            id: rec.id,
            status: 'locked',
            code: 'RECORD_LOCKED',
            message: 'Confirmed records cannot be modified by Level 5 agents',
          };
          continue;
        }

        // Optimistic concurrency check: reject stale edits so offline edits don't overwrite newer server corrections
        if (
          rec.base_version !== undefined &&
          rec.base_version !== null &&
          rec.base_version !== existing.serverVersion
        ) {
          results[idx] = {
            id: rec.id,
            status: 'stale',
            code: 'STALE_VERSION',
            message: 'Record has been updated on the server',
            server_version: existing.serverVersion,
          };
          continue;
        }
      }

      toUpsert.push({
        index: idx,
        id: rec.id,
        householdId: household.id,
        districtId: household.districtId,
        dsId: household.dsId,
        gnId: household.gnId,
        teamId: household.teamId ?? null,
        norm,
        isUpdate: !!existing,
        currentServerVersion: existing ? existing.serverVersion : 0,
      });
    }

    return toUpsert;
  }

  /** STEP 4 — one bulk INSERT ... ON CONFLICT statement, then maps RETURNING rows back to per-record results. */
  private async bulkUpsertClients(
    user: ScopeContext,
    dto: SyncPushDto,
    toUpsert: UpsertCandidate[],
    results: SyncRecordResultItem[],
  ): Promise<void> {
    const { sql, params } = buildBulkUpsertStatement(toUpsert, {
      userId: user.userId,
      deviceId: dto.device_id,
      appVersion: dto.app_version,
      schemaVersion: dto.schema_version,
      now: new Date(),
      sealPhones: (norm) => sealClientPhones(this.pii, norm),
    });

    try {
      const returnedRows = await this.prisma.$queryRawUnsafe<
        Array<{ id: string; server_version: number }>
      >(sql, ...params);

      const returnedMap = new Map<string, number>(
        returnedRows.map((r) => [r.id, r.server_version]),
      );

      for (const item of toUpsert) {
        const version = returnedMap.get(item.id);
        if (version !== undefined) {
          results[item.index] = {
            id: item.id,
            status: 'ok',
            server_version: version,
          };
        } else {
          // Missing from RETURNING means lost race against another collector (transient race conflict)
          results[item.index] = {
            id: item.id,
            status: 'stale',
            code: 'RACE_CONFLICT',
            message: 'Record updated by another user concurrently',
          };
        }
      }

      const updatedItems = toUpsert.filter(
        (item) => item.isUpdate && returnedMap.has(item.id),
      );
      if (updatedItems.length > 0 && this.prisma.clientAudit?.createMany) {
        await this.prisma.clientAudit.createMany({
          data: updatedItems.map((item) => ({
            clientId: item.id,
            actorId: user.userId,
            action: 'sync_update',
            reason: 'sync_push',
            before: { serverVersion: item.currentServerVersion },
            after: { serverVersion: returnedMap.get(item.id) },
          })),
        });
      }

      if (this.duplicatesService && returnedRows.length > 0) {
        const committedIds = returnedRows.map((r) => r.id);
        try {
          await this.duplicatesService.scoreCommittedClients(committedIds);
        } catch (dupErr: unknown) {
          this.logger.warn(
            `Post-commit duplicate scoring skipped for ${committedIds.length} record(s): ${errorMessage(dupErr) || 'unknown'}`,
          );
        }
      }
    } catch (err: unknown) {
      this.logger.error(
        `Bulk upsert query failed: ${errorMessage(err)}`,
        errorStack(err),
      );
      throw err;
    }
  }
}

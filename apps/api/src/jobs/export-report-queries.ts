/**
 * Database queries behind the report previews and exports: caller-scope resolution, live fallback statistics, and
 * the progress / beneficiary / interests report builders. Depends only on Prisma. Extracted from ExportJobService
 * (which keeps the job lifecycle, streaming and file writing) and used through `ExportJobService.queries`.
 */
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ForbiddenException } from '@nestjs/common';
import { ScopeContext, UserRole } from '../common/scope/scope.types';
import {
  ExportKind,
  LookupTranslationMap,
  ReportLanguage,
  formatColomboTimestamp,
  formatInterestCategoryLabel,
  formatScopeLevelLabel,
  parseColomboDateBoundary,
  pickTrilingual,
} from './export-formatters';
import {
  computeRate,
  pickLocalizedGeo,
  translateOrRaw,
} from './export-job.utils';
import type {
  ExportFilterParams,
  InterestRow,
  ProgressBreakdownRow,
} from './export-job.types';

export class ExportReportQueries {
  constructor(private readonly prisma: PrismaService) { }

  async buildProgressAndBeneficiaryData(
    filters: ExportFilterParams,
    lang: ReportLanguage,
  ): Promise<{
    summary: ProgressBreakdownRow;
    summaryRow: ProgressBreakdownRow;
    rows: ProgressBreakdownRow[];
  }> {
    let targetType: 'national' | 'district' | 'ds' | 'gn' | 'team' = 'national';
    let targetId = 'national';
    if (filters.teamId) {
      targetType = 'team';
      targetId = filters.teamId;
    } else if (filters.gnId) {
      targetType = 'gn';
      targetId = filters.gnId;
    } else if (filters.dsId) {
      targetType = 'ds';
      targetId = filters.dsId;
    } else if (filters.districtId) {
      targetType = 'district';
      targetId = filters.districtId;
    }

    // Gender and date narrow the people counted. The cached totals cannot do that,
    // so filtered reports are counted live. House counts describe houses, not people.
    const people: Prisma.ClientWhereInput | undefined =
      filters.gender || filters.dateFrom || filters.dateTo
        ? this.buildClientWhere({ gender: filters.gender, dateFrom: filters.dateFrom, dateTo: filters.dateTo } as ExportFilterParams)
        : undefined;

    let summaryStat: any = null;
    if (targetType === 'team') {
      summaryStat = await this.prisma.teamStat.findUnique({
        where: { teamId: targetId },
      });
    } else {
      summaryStat = await this.prisma.areaStat.findUnique({
        where: { areaType_areaId: { areaType: targetType, areaId: targetId } },
      });
    }

    if (people) {
      summaryStat = await this.fetchLiveSummaryStat(targetType, targetId, people);
    } else if (
      !summaryStat ||
      (summaryStat.housesAssigned === 0 && summaryStat.clientsCount === 0)
    ) {
      const liveSummary = await this.fetchLiveSummaryStat(targetType, targetId);
      if (liveSummary) {
        summaryStat = liveSummary;
      }
    }

    const gnRecord =
      targetType === 'gn' && this.prisma.gnDivision?.findUnique
        ? await this.prisma.gnDivision.findUnique({ where: { id: targetId } })
        : null;
    const summaryAreaName = gnRecord
      ? `${gnRecord.gnNumber} - ${gnRecord.gnName}`
      : await this.resolveAreaLabel(targetType, targetId, lang);
    const summaryRow: ProgressBreakdownRow = {
      scopeLevel: formatScopeLevelLabel(targetType, lang),
      areaId: targetId,
      areaCode:
        gnRecord?.gnNumber ||
        (targetType === 'national' ? 'LK' : targetId.slice(0, 8)),
      areaName: summaryAreaName,
      gnNumber: gnRecord?.gnNumber || '',
      teamNo: targetType === 'team' ? await this.lookupTeamNo(targetId) : null,
      housesAssigned: summaryStat?.housesAssigned ?? 0,
      housesStarted: summaryStat?.housesStarted ?? 0,
      housesDone: summaryStat?.housesDone ?? 0,
      completionRate: computeRate(
        summaryStat?.housesDone ?? 0,
        summaryStat?.housesAssigned ?? 0,
      ),
      clientsCount: summaryStat?.clientsCount ?? 0,
      epfCount: summaryStat?.epfCount ?? 0,
      etfCount: summaryStat?.etfCount ?? 0,
      aswesumaCount: summaryStat?.aswesumaCount ?? 0,
      samurdhiCount: summaryStat?.samurdhiCount ?? 0,
      specialNeedsCount: summaryStat?.specialNeedsCount ?? 0,
      refreshedAt: formatColomboTimestamp(summaryStat?.refreshedAt),
    };

    const rows: ProgressBreakdownRow[] = [];

    if (targetType === 'national') {
      const [districts, stats] = await Promise.all([
        this.prisma.district.findMany({ orderBy: { nameEn: 'asc' } }),
        this.prisma.areaStat.findMany({ where: { areaType: 'district' } }),
      ]);
      const statMap = new Map(stats.map((s) => [s.areaId, s]));
      const liveMap =
        people || !stats.length ||
          stats.every((s) => s.housesAssigned === 0 && s.clientsCount === 0)
          ? await this.fetchLiveBreakdownMaps('districtId', {}, people)
          : new Map<string, any>();

      for (const d of districts) {
        const s = liveMap.get(d.id) ?? (people ? undefined : statMap.get(d.id));
        rows.push({
          scopeLevel: formatScopeLevelLabel('district', lang),
          areaId: d.id,
          areaCode: d.id.slice(0, 8),
          areaName: pickLocalizedGeo(d, lang),
          gnNumber: '',
          teamNo: null,
          housesAssigned: s?.housesAssigned ?? 0,
          housesStarted: s?.housesStarted ?? 0,
          housesDone: s?.housesDone ?? 0,
          completionRate: computeRate(
            s?.housesDone ?? 0,
            s?.housesAssigned ?? 0,
          ),
          clientsCount: s?.clientsCount ?? 0,
          epfCount: s?.epfCount ?? 0,
          etfCount: s?.etfCount ?? 0,
          aswesumaCount: s?.aswesumaCount ?? 0,
          samurdhiCount: s?.samurdhiCount ?? 0,
          specialNeedsCount: s?.specialNeedsCount ?? 0,
          refreshedAt: formatColomboTimestamp(s?.refreshedAt),
        });
      }
    } else if (targetType === 'district') {
      const dsList = await this.prisma.divisionalSecretariat.findMany({
        where: { districtId: targetId },
        orderBy: { nameEn: 'asc' },
      });
      const stats = await this.prisma.areaStat.findMany({
        where: { areaType: 'ds', areaId: { in: dsList.map((d) => d.id) } },
      });
      const statMap = new Map(stats.map((s) => [s.areaId, s]));
      const liveMap =
        people || !stats.length ||
          stats.every((s) => s.housesAssigned === 0 && s.clientsCount === 0)
          ? await this.fetchLiveBreakdownMaps('dsId', { districtId: targetId }, people)
          : new Map<string, any>();

      for (const ds of dsList) {
        const s = liveMap.get(ds.id) ?? (people ? undefined : statMap.get(ds.id));
        rows.push({
          scopeLevel: formatScopeLevelLabel('ds', lang),
          areaId: ds.id,
          areaCode: ds.id.slice(0, 8),
          areaName: pickLocalizedGeo(ds, lang),
          gnNumber: '',
          teamNo: null,
          housesAssigned: s?.housesAssigned ?? 0,
          housesStarted: s?.housesStarted ?? 0,
          housesDone: s?.housesDone ?? 0,
          completionRate: computeRate(
            s?.housesDone ?? 0,
            s?.housesAssigned ?? 0,
          ),
          clientsCount: s?.clientsCount ?? 0,
          epfCount: s?.epfCount ?? 0,
          etfCount: s?.etfCount ?? 0,
          aswesumaCount: s?.aswesumaCount ?? 0,
          samurdhiCount: s?.samurdhiCount ?? 0,
          specialNeedsCount: s?.specialNeedsCount ?? 0,
          refreshedAt: formatColomboTimestamp(s?.refreshedAt),
        });
      }
    } else if (targetType === 'ds') {
      const gnList = await this.prisma.gnDivision.findMany({
        where: { dsId: targetId },
        orderBy: { gnNumber: 'asc' },
      });
      const stats = await this.prisma.areaStat.findMany({
        where: { areaType: 'gn', areaId: { in: gnList.map((g) => g.id) } },
      });
      const statMap = new Map(stats.map((s) => [s.areaId, s]));
      const liveMap =
        people || !stats.length ||
          stats.every((s) => s.housesAssigned === 0 && s.clientsCount === 0)
          ? await this.fetchLiveBreakdownMaps('gnId', { dsId: targetId }, people)
          : new Map<string, any>();

      for (const gn of gnList) {
        const s = liveMap.get(gn.id) ?? (people ? undefined : statMap.get(gn.id));
        rows.push({
          scopeLevel: formatScopeLevelLabel('gn', lang),
          areaId: gn.id,
          areaCode: gn.gnNumber,
          areaName: `${gn.gnNumber} - ${gn.gnName}`,
          gnNumber: gn.gnNumber,
          teamNo: null,
          housesAssigned: s?.housesAssigned ?? 0,
          housesStarted: s?.housesStarted ?? 0,
          housesDone: s?.housesDone ?? 0,
          completionRate: computeRate(
            s?.housesDone ?? 0,
            s?.housesAssigned ?? 0,
          ),
          clientsCount: s?.clientsCount ?? 0,
          epfCount: s?.epfCount ?? 0,
          etfCount: s?.etfCount ?? 0,
          aswesumaCount: s?.aswesumaCount ?? 0,
          samurdhiCount: s?.samurdhiCount ?? 0,
          specialNeedsCount: s?.specialNeedsCount ?? 0,
          refreshedAt: formatColomboTimestamp(s?.refreshedAt),
        });
      }
    } else if (targetType === 'gn') {
      const [teams, teamStats] = await Promise.all([
        this.prisma.team.findMany({
          where: { gnId: targetId },
          orderBy: { teamNo: 'asc' },
        }),
        this.prisma.teamStat.findMany({ where: { gnId: targetId } }),
      ]);
      const statMap = new Map(teamStats.map((s) => [s.teamId, s]));
      const liveMap =
        people || !teamStats.length ||
          teamStats.every((s) => s.housesAssigned === 0 && s.clientsCount === 0)
          ? await this.fetchLiveBreakdownMaps('teamId', { gnId: targetId }, people)
          : new Map<string, any>();
      const teamWord = formatScopeLevelLabel('team', lang);
      for (const t of teams) {
        const s = liveMap.get(t.id) ?? (people ? undefined : statMap.get(t.id));
        rows.push({
          scopeLevel: teamWord,
          areaId: t.id,
          areaCode: String(t.teamNo),
          areaName: `${teamWord} ${t.teamNo}`,
          gnNumber: summaryRow.gnNumber,
          teamNo: t.teamNo,
          housesAssigned: s?.housesAssigned ?? 0,
          housesStarted: s?.housesStarted ?? 0,
          housesDone: s?.housesDone ?? 0,
          completionRate: computeRate(
            s?.housesDone ?? 0,
            s?.housesAssigned ?? 0,
          ),
          clientsCount: s?.clientsCount ?? 0,
          epfCount: s?.epfCount ?? 0,
          etfCount: s?.etfCount ?? 0,
          aswesumaCount: s?.aswesumaCount ?? 0,
          samurdhiCount: s?.samurdhiCount ?? 0,
          specialNeedsCount: s?.specialNeedsCount ?? 0,
          refreshedAt: formatColomboTimestamp(s?.refreshedAt),
        });
      }
    }

    return { summary: summaryRow, summaryRow, rows };
  }

  async fetchLiveSummaryStat(
    targetType: 'national' | 'district' | 'ds' | 'gn' | 'team',
    targetId: string,
    people?: Prisma.ClientWhereInput,
  ): Promise<Record<string, any> | null> {
    if (!this.prisma.household?.count) return null;

    const whereHouseholds: Record<string, any> = { deletedAt: null };
    const whereClients: Record<string, any> = {
      deletedAt: null,
      duplicateOf: null,
      ...people,
    };

    if (targetType === 'team') {
      whereHouseholds.teamId = targetId;
      whereClients.teamId = targetId;
    } else if (targetType === 'gn') {
      whereHouseholds.gnId = targetId;
      whereClients.gnId = targetId;
    } else if (targetType === 'ds') {
      whereHouseholds.dsId = targetId;
      whereClients.dsId = targetId;
    } else if (targetType === 'district') {
      whereHouseholds.districtId = targetId;
      whereClients.districtId = targetId;
    }

    try {
      const [liveHouses, liveClients] = await Promise.all([
        this.prisma.household.count({ where: whereHouseholds }),
        this.prisma.client?.count
          ? this.prisma.client.count({ where: whereClients })
          : Promise.resolve(0),
      ]);

      if (liveHouses === 0 && liveClients === 0) {
        return null;
      }

      const [
        liveDone,
        liveStarted,
        epfCount,
        etfCount,
        aswesumaCount,
        samurdhiCount,
        specialNeedsCount,
      ] = await Promise.all([
        this.prisma.household.count({
          where: {
            ...whereHouseholds,
            OR: [{ visitStatus: 'completed' }, { finishedAt: { not: null } }],
          },
        }),
        this.prisma.household.count({
          where: {
            ...whereHouseholds,
            OR: [
              { visitStatus: { in: ['in_progress', 'completed'] } },
              { finishedAt: { not: null } },
              { clients: { some: { deletedAt: null, duplicateOf: null } } },
            ],
          },
        }),
        this.prisma.client?.count
          ? this.prisma.client.count({
            where: { ...whereClients, isEpf: true },
          })
          : Promise.resolve(0),
        this.prisma.client?.count
          ? this.prisma.client.count({
            where: { ...whereClients, isEtf: true },
          })
          : Promise.resolve(0),
        this.prisma.client?.count
          ? this.prisma.client.count({
            where: { ...whereClients, isAswesuma: true },
          })
          : Promise.resolve(0),
        this.prisma.client?.count
          ? this.prisma.client.count({
            where: { ...whereClients, isSamurdhi: true },
          })
          : Promise.resolve(0),
        this.prisma.client?.count
          ? this.prisma.client.count({
            where: { ...whereClients, hasSpecialNeeds: true },
          })
          : Promise.resolve(0),
      ]);

      return {
        housesAssigned: liveHouses,
        housesStarted: liveStarted,
        housesDone: liveDone,
        clientsCount: liveClients,
        epfCount,
        etfCount,
        aswesumaCount,
        samurdhiCount,
        specialNeedsCount,
        refreshedAt: new Date(),
      };
    } catch (err) {
      if (people) throw err;
      return null;
    }
  }

  async fetchLiveBreakdownMaps(
    groupField: 'districtId' | 'dsId' | 'gnId' | 'teamId',
    scopeWhere: Record<string, any>,
    people?: Prisma.ClientWhereInput,
  ): Promise<Map<string, Record<string, any>>> {
    const result = new Map<string, Record<string, any>>();
    if (!this.prisma.household?.groupBy) return result;

    const ensure = (id: string) => {
      let entry = result.get(id);
      if (!entry) {
        entry = {
          housesAssigned: 0,
          housesStarted: 0,
          housesDone: 0,
          clientsCount: 0,
          epfCount: 0,
          etfCount: 0,
          aswesumaCount: 0,
          samurdhiCount: 0,
          specialNeedsCount: 0,
          refreshedAt: new Date(),
        };
        result.set(id, entry);
      }
      return entry;
    };

    try {
      const hhBase = { ...scopeWhere, deletedAt: null };
      const clBase = { ...scopeWhere, deletedAt: null, duplicateOf: null, ...people };

      const [
        assignedGroups,
        doneGroups,
        startedGroups,
        clientGroups,
        epfGroups,
        etfGroups,
        aswesumaGroups,
        samurdhiGroups,
        specialNeedsGroups,
      ] = await Promise.all([
        this.prisma.household.groupBy({
          by: [groupField],
          where: hhBase,
          _count: { id: true },
        }),
        this.prisma.household.groupBy({
          by: [groupField],
          where: {
            ...hhBase,
            OR: [{ visitStatus: 'completed' }, { finishedAt: { not: null } }],
          },
          _count: { id: true },
        }),
        this.prisma.household.groupBy({
          by: [groupField],
          where: {
            ...hhBase,
            OR: [
              { visitStatus: { in: ['in_progress', 'completed'] } },
              { finishedAt: { not: null } },
              { clients: { some: { deletedAt: null, duplicateOf: null } } },
            ],
          },
          _count: { id: true },
        }),
        this.prisma.client?.groupBy
          ? this.prisma.client.groupBy({
            by: [groupField],
            where: clBase,
            _count: { id: true },
          })
          : Promise.resolve([]),
        this.prisma.client?.groupBy
          ? this.prisma.client.groupBy({
            by: [groupField],
            where: { ...clBase, isEpf: true },
            _count: { id: true },
          })
          : Promise.resolve([]),
        this.prisma.client?.groupBy
          ? this.prisma.client.groupBy({
            by: [groupField],
            where: { ...clBase, isEtf: true },
            _count: { id: true },
          })
          : Promise.resolve([]),
        this.prisma.client?.groupBy
          ? this.prisma.client.groupBy({
            by: [groupField],
            where: { ...clBase, isAswesuma: true },
            _count: { id: true },
          })
          : Promise.resolve([]),
        this.prisma.client?.groupBy
          ? this.prisma.client.groupBy({
            by: [groupField],
            where: { ...clBase, isSamurdhi: true },
            _count: { id: true },
          })
          : Promise.resolve([]),
        this.prisma.client?.groupBy
          ? this.prisma.client.groupBy({
            by: [groupField],
            where: { ...clBase, hasSpecialNeeds: true },
            _count: { id: true },
          })
          : Promise.resolve([]),
      ]);

      for (const g of assignedGroups as any[]) {
        if (g[groupField]) ensure(g[groupField]).housesAssigned = g._count.id;
      }
      for (const g of doneGroups as any[]) {
        if (g[groupField]) ensure(g[groupField]).housesDone = g._count.id;
      }
      for (const g of startedGroups as any[]) {
        if (g[groupField]) ensure(g[groupField]).housesStarted = g._count.id;
      }
      for (const g of clientGroups as any[]) {
        if (g[groupField]) ensure(g[groupField]).clientsCount = g._count.id;
      }
      for (const g of epfGroups as any[]) {
        if (g[groupField]) ensure(g[groupField]).epfCount = g._count.id;
      }
      for (const g of etfGroups as any[]) {
        if (g[groupField]) ensure(g[groupField]).etfCount = g._count.id;
      }
      for (const g of aswesumaGroups as any[]) {
        if (g[groupField]) ensure(g[groupField]).aswesumaCount = g._count.id;
      }
      for (const g of samurdhiGroups as any[]) {
        if (g[groupField]) ensure(g[groupField]).samurdhiCount = g._count.id;
      }
      for (const g of specialNeedsGroups as any[]) {
        if (g[groupField])
          ensure(g[groupField]).specialNeedsCount = g._count.id;
      }
    } catch (err) {
      if (people) throw err;
      // Otherwise the cached figures are used.
    }

    return result;
  }

  async buildInterestsData(
    filters: ExportFilterParams,
    lang: ReportLanguage,
    lookupMap: LookupTranslationMap,
  ): Promise<{ totalClients: number; rows: InterestRow[] }> {
    const baseWhere = this.buildClientWhere({
      ...filters,
      includeDuplicates: false,
    });

    // Count live, like the groups below: a cached total can lag and give shares above 100%.
    const totalClients =
      typeof this.prisma.client?.count === 'function'
        ? await this.prisma.client.count({ where: baseWhere })
        : await this.getScopedActiveClientTotal(filters, baseWhere);
    const rows: InterestRow[] = [];

    const appendGroupRows = (
      fieldCategory: string,
      lookupCategory: string,
      items: Array<{ code: string | null; count: number }>,
    ) => {
      const sorted = [...items]
        .filter((i) => i.code && i.code.trim().length > 0 && i.count > 0)
        .sort((a, b) => b.count - a.count);

      for (const item of sorted) {
        const code = item.code!;
        rows.push({
          category: fieldCategory,
          categoryLabel: formatInterestCategoryLabel(fieldCategory, lang),
          code,
          label: translateOrRaw(lookupMap, lookupCategory, code, lang),
          clientsCount: item.count,
          sharePercent:
            totalClients > 0
              ? Math.round((item.count / totalClients) * 1000) / 10
              : 0,
        });
      }
    };

    if (typeof this.prisma.client?.groupBy === 'function') {
      const [streams, jobs, edu, voc] = await Promise.all([
        this.prisma.client.groupBy({
          by: ['interestedVocationalStream'],
          where: { ...baseWhere, interestedVocationalStream: { not: null } },
          _count: { _all: true },
        }),
        this.prisma.client.groupBy({
          by: ['interestedJob'],
          where: { ...baseWhere, interestedJob: { not: null } },
          _count: { _all: true },
        }),
        this.prisma.client.groupBy({
          by: ['highestEducation'],
          where: { ...baseWhere, highestEducation: { not: null } },
          _count: { _all: true },
        }),
        this.prisma.client.groupBy({
          by: ['highestVocational'],
          where: { ...baseWhere, highestVocational: { not: null } },
          _count: { _all: true },
        }),
      ]);

      appendGroupRows(
        'interested_vocational_stream',
        'vocational_stream',
        streams.map((s) => ({
          code: s.interestedVocationalStream,
          count: s._count._all,
        })),
      );
      appendGroupRows(
        'interested_job',
        'job',
        jobs.map((j) => ({ code: j.interestedJob, count: j._count._all })),
      );
      appendGroupRows(
        'highest_education',
        'education',
        edu.map((e) => ({ code: e.highestEducation, count: e._count._all })),
      );
      appendGroupRows(
        'highest_vocational',
        'vocational_qualification',
        voc.map((v) => ({
          code: v.highestVocational,
          count: v._count._all,
        })),
      );
    }

    // Aggregate PostgreSQL string[] `future_hopes` cleanly using UNNEST
    if (typeof this.prisma.$queryRaw === 'function') {
      const conditions: Prisma.Sql[] = [
        Prisma.sql`deleted_at IS NULL`,
        Prisma.sql`duplicate_of IS NULL`,
      ];
      if (filters.districtId) {
        conditions.push(Prisma.sql`district_id = ${filters.districtId}::uuid`);
      }
      if (filters.dsId) {
        conditions.push(Prisma.sql`ds_id = ${filters.dsId}::uuid`);
      }
      if (filters.gnId) {
        conditions.push(Prisma.sql`gn_id = ${filters.gnId}::uuid`);
      }
      if (filters.teamId) {
        conditions.push(Prisma.sql`team_id = ${filters.teamId}::uuid`);
      }
      if (filters.gender) {
        conditions.push(Prisma.sql`gender::text = ${filters.gender}`);
      }
      if (filters.dateFrom) {
        conditions.push(
          Prisma.sql`created_at >= ${parseColomboDateBoundary(filters.dateFrom, false)}`,
        );
      }
      if (filters.dateTo) {
        conditions.push(
          Prisma.sql`created_at <= ${parseColomboDateBoundary(filters.dateTo, true)}`,
        );
      }

      const whereSql = Prisma.join(conditions, ' AND ');
      const futureRows = await this.prisma.$queryRaw<
        Array<{ code: string; cnt: bigint | number }>
      >(
        Prisma.sql`
          SELECT hop AS code, COUNT(*)::bigint AS cnt
          FROM clients, UNNEST(future_hopes) AS hop
          WHERE ${whereSql}
          GROUP BY hop
          ORDER BY cnt DESC
        `,
      );

      if (Array.isArray(futureRows)) {
        appendGroupRows(
          'future_hopes',
          'future_hope',
          futureRows.map((r) => ({ code: r.code, count: Number(r.cnt) })),
        );
      }
    }

    return { totalClients, rows };
  }

  async resolveAuthorizedScope(
    caller: ScopeContext,
    kind: ExportKind,
    filters: ExportFilterParams,
  ): Promise<ExportFilterParams> {
    if (caller.role === UserRole.team_member) {
      throw new ForbiddenException({
        code: 'EXPORT_FORBIDDEN',
        message: 'Level 5 team members do not have export rights',
      });
    }

    // R5 Duplicates export restricted strictly to L4 (CDC Secretary) and L00 (Super Admin) per Plan §10
    if (
      kind === 'duplicates' &&
      caller.role !== UserRole.cdc_secretary &&
      caller.role !== UserRole.super_admin
    ) {
      throw new ForbiddenException({
        code: 'ROLE_NOT_ALLOWED_FOR_REPORT',
        message:
          'Duplicate review report is restricted to CDC Secretary (Level 4) and Super Admin',
      });
    }

    const effective: ExportFilterParams = {
      gender: filters.gender,
      status: filters.status,
      classification: filters.classification,
      includeDuplicates: Boolean(filters.includeDuplicates),
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
    };

    if (caller.role === UserRole.cdc_secretary) {
      if (!caller.gnId) {
        throw new ForbiddenException({
          code: 'OUT_OF_SCOPE',
          message: 'Caller does not have an assigned GN division',
        });
      }
      if (filters.districtId || filters.dsId) {
        throw new ForbiddenException({
          code: 'OUT_OF_SCOPE',
          message: 'CDC Secretary cannot export at District or DS level',
        });
      }
      if (filters.gnId && filters.gnId !== caller.gnId) {
        throw new ForbiddenException({
          code: 'OUT_OF_SCOPE',
          message: 'Cannot export data for another GN division',
        });
      }
      if (filters.teamId) {
        const team = await this.prisma.team.findUnique({
          where: { id: filters.teamId },
          select: { gnId: true },
        });
        if (!team || team.gnId !== caller.gnId) {
          throw new ForbiddenException({
            code: 'OUT_OF_SCOPE',
            message: 'Team is outside your assigned GN division',
          });
        }
        effective.teamId = filters.teamId;
      }
      effective.gnId = caller.gnId;
      return effective;
    }

    if (caller.role === UserRole.sda) {
      if (!caller.dsId) {
        throw new ForbiddenException({
          code: 'OUT_OF_SCOPE',
          message: 'Caller does not have an assigned DS division',
        });
      }
      if (filters.districtId) {
        throw new ForbiddenException({
          code: 'OUT_OF_SCOPE',
          message: 'SDA cannot export outside their Divisional Secretariat',
        });
      }
      if (filters.dsId && filters.dsId !== caller.dsId) {
        throw new ForbiddenException({
          code: 'OUT_OF_SCOPE',
          message: 'Cannot export data for another Divisional Secretariat',
        });
      }
      if (filters.gnId) {
        const gn = await this.prisma.gnDivision.findUnique({
          where: { id: filters.gnId },
          select: { dsId: true },
        });
        if (!gn || gn.dsId !== caller.dsId) {
          throw new ForbiddenException({
            code: 'OUT_OF_SCOPE',
            message: 'GN division is outside your Divisional Secretariat',
          });
        }
        effective.gnId = filters.gnId;
      }
      if (filters.teamId) {
        const team = await this.prisma.team.findUnique({
          where: { id: filters.teamId },
          select: { gn: { select: { dsId: true } } },
        });
        if (!team || team.gn?.dsId !== caller.dsId) {
          throw new ForbiddenException({
            code: 'OUT_OF_SCOPE',
            message: 'Team is outside your Divisional Secretariat',
          });
        }
        effective.teamId = filters.teamId;
      }
      effective.dsId = caller.dsId;
      return effective;
    }

    if (caller.role === UserRole.dc) {
      if (!caller.districtId) {
        throw new ForbiddenException({
          code: 'OUT_OF_SCOPE',
          message: 'Caller does not have an assigned District',
        });
      }
      if (filters.districtId && filters.districtId !== caller.districtId) {
        throw new ForbiddenException({
          code: 'OUT_OF_SCOPE',
          message: 'Cannot export data for another District',
        });
      }
      if (filters.dsId) {
        const ds = await this.prisma.divisionalSecretariat.findUnique({
          where: { id: filters.dsId },
          select: { districtId: true },
        });
        if (!ds || ds.districtId !== caller.districtId) {
          throw new ForbiddenException({
            code: 'OUT_OF_SCOPE',
            message: 'DS division is outside your District',
          });
        }
        effective.dsId = filters.dsId;
      }
      if (filters.gnId) {
        const gn = await this.prisma.gnDivision.findUnique({
          where: { id: filters.gnId },
          select: { ds: { select: { districtId: true } } },
        });
        if (!gn || gn.ds?.districtId !== caller.districtId) {
          throw new ForbiddenException({
            code: 'OUT_OF_SCOPE',
            message: 'GN division is outside your District',
          });
        }
        effective.gnId = filters.gnId;
      }
      if (filters.teamId) {
        const team = await this.prisma.team.findUnique({
          where: { id: filters.teamId },
          select: {
            gn: { select: { ds: { select: { districtId: true } } } },
          },
        });
        if (!team || team.gn?.ds?.districtId !== caller.districtId) {
          throw new ForbiddenException({
            code: 'OUT_OF_SCOPE',
            message: 'Team is outside your District',
          });
        }
        effective.teamId = filters.teamId;
      }
      effective.districtId = caller.districtId;
      return effective;
    }

    // L1 (cg), L0 (admin), L00 (super_admin) have national read scope
    if (filters.districtId) effective.districtId = filters.districtId;
    if (filters.dsId) effective.dsId = filters.dsId;
    if (filters.gnId) effective.gnId = filters.gnId;
    if (filters.teamId) effective.teamId = filters.teamId;
    return effective;
  }

  async getScopedActiveClientTotal(
    filters: ExportFilterParams,
    baseWhere: Prisma.ClientWhereInput,
  ): Promise<number> {
    // Prefer precomputed summary tables (Invariant 16) when no extra attribute filters exist
    const hasExtraFilters = Boolean(
      filters.gender || filters.dateFrom || filters.dateTo,
    );
    if (!hasExtraFilters) {
      if (filters.teamId && this.prisma.teamStat?.findUnique) {
        const ts = await this.prisma.teamStat.findUnique({
          where: { teamId: filters.teamId },
          select: { clientsCount: true },
        });
        if (ts) return ts.clientsCount;
      } else if (this.prisma.areaStat?.findUnique) {
        const areaType = filters.gnId
          ? 'gn'
          : filters.dsId
            ? 'ds'
            : filters.districtId
              ? 'district'
              : 'national';
        const areaId =
          filters.gnId || filters.dsId || filters.districtId || 'national';
        const stat = await this.prisma.areaStat.findUnique({
          where: { areaType_areaId: { areaType, areaId } },
          select: { clientsCount: true },
        });
        if (stat) return stat.clientsCount;
      }
    }

    // Fallback when secondary attribute filters are applied or summary hasn't run yet
    const probe = await this.prisma.client.findMany({
      where: baseWhere,
      select: { id: true },
    });
    return probe.length;
  }

  buildClientWhere(filters: ExportFilterParams): Prisma.ClientWhereInput {
    const where: Prisma.ClientWhereInput = {
      deletedAt: null,
    };
    if (!filters.includeDuplicates) {
      where.duplicateOf = null;
    }
    if (filters.districtId) where.districtId = filters.districtId;
    if (filters.dsId) where.dsId = filters.dsId;
    if (filters.gnId) where.gnId = filters.gnId;
    if (filters.teamId) where.teamId = filters.teamId;
    if (filters.gender) where.gender = filters.gender;

    if (filters.dateFrom || filters.dateTo) {
      // By when the data was collected, not when an offline phone uploaded it.
      where.collectedAt = {
        ...(filters.dateFrom
          ? { gte: parseColomboDateBoundary(filters.dateFrom, false) }
          : {}),
        ...(filters.dateTo
          ? { lte: parseColomboDateBoundary(filters.dateTo, true) }
          : {}),
      };
    }

    return where;
  }

  async resolveAreaLabel(
    areaType: 'national' | 'district' | 'ds' | 'gn' | 'team',
    areaId: string,
    lang: ReportLanguage,
  ): Promise<string> {
    if (areaType === 'national') {
      return pickTrilingual(
        {
          en: 'Sri Lanka (National)',
          si: 'ශ්‍රී ලංකාව (ජාතික)',
          ta: 'இலங்கை (தேசியம்)',
        },
        lang,
      );
    }
    if (areaType === 'district') {
      const d = await this.prisma.district.findUnique({
        where: { id: areaId },
      });
      return d ? pickLocalizedGeo(d, lang) : areaId;
    }
    if (areaType === 'ds') {
      const ds = await this.prisma.divisionalSecretariat.findUnique({
        where: { id: areaId },
      });
      return ds ? pickLocalizedGeo(ds, lang) : areaId;
    }
    if (areaType === 'gn') {
      const gn = await this.prisma.gnDivision.findUnique({
        where: { id: areaId },
      });
      return gn ? `${gn.gnNumber} - ${gn.gnName}` : areaId;
    }
    const team = await this.prisma.team.findUnique({ where: { id: areaId } });
    const teamWord = formatScopeLevelLabel('team', lang);
    return team ? `${teamWord} ${team.teamNo}` : areaId;
  }

  async lookupTeamNo(teamId: string): Promise<number | null> {
    const team = await this.prisma.team.findUnique({
      where: { id: teamId },
      select: { teamNo: true },
    });
    return team?.teamNo ?? null;
  }
}

import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeContext, UserRole } from '../common/scope/scope.types';
import { SDA_PROGRAMMES, SDA_PROGRAMME_GROUPS } from './sda-programmes.data';
import {
  EntryRow,
  InstituteRow,
  PlanRow,
  ProfileRow,
  SchoolRow,
  aggregateActivities,
  aggregatePethikada,
  aggregatePlan,
  aggregateUpcoming,
  buildAchievement,
} from './sda-report.aggregate';
import { badRequest, fmtDate, todayColombo } from './sda-scope';

export interface SdaReportFilters {
  year?: number;
  month?: number;
  districtId?: string;
  dsId?: string;
}

/**
 * Report across the four SDA forms.
 *  - SDA: always their own DS division.
 *  - Super admin: one DS, one district, or the whole country.
 */
@Injectable()
export class SdaReportService {
  constructor(private readonly prisma: PrismaService) { }

  private async resolveScope(user: ScopeContext, f: SdaReportFilters) {
    if (user.role === UserRole.sda) {
      if (!user.dsId) {
        throw new ForbiddenException({ code: 'OUT_OF_SCOPE_DS', message: 'SDA is not assigned to a DS division' });
      }
      const ds = await this.prisma.divisionalSecretariat.findMany({
        where: { id: user.dsId },
        include: { district: true },
      });
      return { level: 'ds' as const, ds };
    }
    if (user.role !== UserRole.super_admin) {
      throw new ForbiddenException({ code: 'SDA_REPORT_FORBIDDEN', message: 'Not allowed to view the SDA report' });
    }
    if (f.dsId) {
      const ds = await this.prisma.divisionalSecretariat.findMany({
        where: { id: f.dsId },
        include: { district: true },
      });
      if (ds.length === 0) throw new NotFoundException({ code: 'DS_NOT_FOUND', message: 'DS division not found' });
      return { level: 'ds' as const, ds };
    }
    const ds = await this.prisma.divisionalSecretariat.findMany({
      where: f.districtId ? { districtId: f.districtId } : {},
      include: { district: true },
      orderBy: { nameEn: 'asc' },
    });
    if (f.districtId && ds.length === 0) {
      throw new NotFoundException({ code: 'DISTRICT_NOT_FOUND', message: 'District not found or has no DS divisions' });
    }
    return { level: f.districtId ? ('district' as const) : ('national' as const), ds };
  }

  async build(user: ScopeContext, filters: SdaReportFilters) {
    const year = filters.year ?? Number(todayColombo().slice(0, 4));
    const month = filters.month ?? null;
    if (month !== null && (month < 1 || month > 12)) badRequest('INVALID_MONTH', 'month must be 1-12');

    const scope = await this.resolveScope(user, filters);
    const dsIds = scope.ds.map((d) => d.id);
    const dsWhere = { dsId: { in: dsIds } };

    const from = new Date(Date.UTC(year, month ? month - 1 : 0, 1));
    const to = new Date(Date.UTC(month ? year : year + 1, month ? month : 0, 1));
    const dateWhere = { entryDate: { gte: from, lt: to } };

    const [profiles, schools, institutes, planRows, entries, gnCount] = await Promise.all([
      this.prisma.sdaDsProfile.findMany({ where: dsWhere }),
      this.prisma.sdaSchool.findMany({ where: dsWhere, orderBy: { name: 'asc' } }),
      this.prisma.sdaVocationalInstitute.findMany({
        where: dsWhere,
        orderBy: { name: 'asc' },
        include: { courses: { orderBy: { createdAt: 'asc' } } },
      }),
      this.prisma.sdaPlanEntry.findMany({
        where: { ...dsWhere, year, ...(month ? { month } : {}) },
      }),
      this.prisma.sdaProgrammeEntry.findMany({
        where: { ...dsWhere, ...dateWhere },
        include: { gn: { select: { gnName: true, gnNumber: true } }, school: { select: { name: true } } },
        orderBy: [{ entryDate: 'asc' }, { entryTime: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.gnDivision.count({ where: dsWhere }),
    ]);

    const profileRows: ProfileRow[] = profiles.map((p) => ({
      dsId: p.dsId,
      dataUpdatedOn: fmtDate(p.dataUpdatedOn),
      noVocationalInstitute: p.noVocationalInstitute,
      industriesLt50: p.industriesLt50,
      industries50100: p.industries50100,
      industries100500: p.industries100500,
      industriesGt500: p.industriesGt500,
      noIndustries: p.noIndustries,
      selfEmploymentOpportunities: p.selfEmploymentOpportunities,
      totalPopulation: p.totalPopulation,
      gnDivisionCount: p.gnDivisionCount,
    }));
    const schoolRows: SchoolRow[] = schools.map((s) => ({
      id: s.id, dsId: s.dsId, schoolType: s.schoolType, name: s.name, medium: s.medium,
      upToOl: s.upToOl, upToAl: s.upToAl, alStreams: s.alStreams,
      alArtSubjects: s.alArtSubjects, alVocationalSubjects: s.alVocationalSubjects,
      studentsGrade9: s.studentsGrade9, studentsGrade10: s.studentsGrade10, studentsGrade11: s.studentsGrade11,
      studentsGrade12: s.studentsGrade12, studentsGrade13: s.studentsGrade13,
    }));
    const instituteRows: InstituteRow[] = institutes.map((i) => ({
      id: i.id, dsId: i.dsId, instituteType: i.instituteType, name: i.name, tvecRegNo: i.tvecRegNo,
      medium: i.medium, dropoutsLastYear: i.dropoutsLastYear,
      courses: i.courses.map((c) => ({
        name: c.name, qualification: c.qualification, language: c.language, duration: c.duration,
        startDate: fmtDate(c.startDate), endDate: fmtDate(c.endDate),
      })),
    }));
    const plan: PlanRow[] = planRows.map((p) => ({
      month: p.month, programmeCode: p.programmeCode, programmesCount: p.programmesCount, beneficiaries: p.beneficiaries,
    }));
    const toEntry = (e: (typeof entries)[number]): EntryRow => ({
      id: e.id, dsId: e.dsId, entryDate: fmtDate(e.entryDate)!, entryTime: e.entryTime,
      programmeCode: e.programmeCode, beneficiariesCount: e.beneficiariesCount,
      gnName: e.gn?.gnName ?? null, gnNumber: e.gn?.gnNumber ?? null, schoolName: e.school?.name ?? null,
      placeText: e.placeText, activityText: e.activityText, remarks: e.remarks,
      status: e.status, cancellationReason: e.cancellationReason,
    });
    const activityRows = entries.filter((e) => e.kind === 'activity').map(toEntry);
    const upcomingRows = entries.filter((e) => e.kind === 'upcoming').map(toEntry);

    const planAgg = aggregatePlan(plan, SDA_PROGRAMMES);
    return {
      generatedAt: new Date().toISOString(),
      period: { year, month },
      scope: {
        level: scope.level,
        districtName: scope.level === 'district' ? scope.ds[0]?.district.nameEn ?? null : null,
        dsDivisions: scope.ds.map((d) => ({
          id: d.id,
          nameEn: d.nameEn,
          nameSi: d.nameSi,
          nameTa: d.nameTa,
          district: { nameEn: d.district.nameEn, nameSi: d.district.nameSi, nameTa: d.district.nameTa },
        })),
      },
      programmes: { groups: SDA_PROGRAMME_GROUPS, items: SDA_PROGRAMMES },
      pethikada: aggregatePethikada({
        dsIds,
        profiles: profileRows,
        schools: schoolRows,
        institutes: instituteRows,
        gnDivisionsInSystem: gnCount,
      }),
      plan: planAgg,
      activities: aggregateActivities(activityRows, SDA_PROGRAMMES),
      upcoming: aggregateUpcoming(upcomingRows, SDA_PROGRAMMES),
      achievement: buildAchievement(planAgg, activityRows, SDA_PROGRAMMES),
    };
  }
}

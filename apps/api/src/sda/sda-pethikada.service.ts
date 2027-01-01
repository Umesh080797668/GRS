import { Injectable, NotFoundException } from '@nestjs/common';
import { scopedRead } from '../prisma/rls-context';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeContext } from '../common/scope/scope.types';
import {
  CreateInstituteDto,
  CreateSchoolDto,
  UpdateInstituteDto,
  UpdateSchoolDto,
  UpsertDsProfileDto,
  VocationalCourseDto,
} from './dto/sda.dto';
import { SdaExtraService } from './sda-extra.service';
import { badRequest, fmtDate, requireSdaDs, toDate } from './sda-scope';

const INDUSTRY_FIELDS = [
  'industriesLt50',
  'industries50100',
  'industries100500',
  'industriesGt500',
] as const;

@Injectable()
export class SdaPethikadaService {
  constructor(private readonly prisma: PrismaService, private readonly extra: SdaExtraService) { }

  /** Everything the Sampath Pethikada form shows, in one call. */
  async getAll(user: ScopeContext) {
    return this.getAllForDs(requireSdaDs(user), user.userId);
  }

  /** Same data for an explicit DS (used by the read-only super admin view). */
  async getAllForDs(dsId: string, userId?: string) {
    const query = (db: Pick<PrismaService, 'sdaDsProfile' | 'sdaSchool' | 'sdaVocationalInstitute' | 'gnDivision'>) =>
      Promise.all([
        db.sdaDsProfile.findUnique({ where: { dsId } }),
        db.sdaSchool.findMany({ where: { dsId }, orderBy: { name: 'asc' } }),
        db.sdaVocationalInstitute.findMany({
          where: { dsId },
          orderBy: { name: 'asc' },
          include: { courses: { orderBy: { createdAt: 'asc' } } },
        }),
        db.gnDivision.count({ where: { dsId } }),
      ]);
    const [profile, schools, institutes, gnCount] = await (userId
      ? scopedRead(this.prisma, userId, query)
      : query(this.prisma));

    const [profileRow] = await this.extra.attach('sda_profile', profile ? [profile] : [], () => dsId);
    return {
      profile: profileRow
        ? { ...profileRow, dataUpdatedOn: fmtDate(profileRow.dataUpdatedOn) }
        : null,
      suggestedGnDivisionCount: gnCount,
      schools: await this.extra.attach('sda_school', schools, (s) => s.id),
      institutes: (await this.extra.attach('sda_institute', institutes, (i) => i.id)).map((i) => ({
        ...i,
        courses: i.courses.map((c) => ({
          ...c,
          startDate: fmtDate(c.startDate),
          endDate: fmtDate(c.endDate),
        })),
      })),
    };
  }

  async upsertProfile(user: ScopeContext, dto: UpsertDsProfileDto) {
    const dsId = requireSdaDs(user);
    const existing = await this.prisma.sdaDsProfile.findUnique({ where: { dsId } });

    const noIndustries = dto.noIndustries ?? existing?.noIndustries ?? false;
    const data: Record<string, any> = { updatedBy: user.userId };

    if (noIndustries) {
      // Option 3.5 excludes the four size buckets
      const anyCount = INDUSTRY_FIELDS.some((f) => (dto[f] ?? 0) > 0);
      if (anyCount) {
        badRequest(
          'NO_INDUSTRIES_CONFLICT',
          'Industry counts cannot be entered when "no industries" is selected',
        );
      }
      for (const f of INDUSTRY_FIELDS) data[f] = null;
      data.noIndustries = true;
    } else {
      if (dto.noIndustries === false) data.noIndustries = false;
      for (const f of INDUSTRY_FIELDS) {
        if (dto[f] !== undefined) data[f] = dto[f];
      }
    }

    if (dto.noVocationalInstitute !== undefined) {
      if (dto.noVocationalInstitute) {
        const count = await this.prisma.sdaVocationalInstitute.count({ where: { dsId } });
        if (count > 0) {
          badRequest(
            'INSTITUTES_EXIST',
            'Remove the listed vocational institutes before marking "no vocational institute in the division"',
          );
        }
      }
      data.noVocationalInstitute = dto.noVocationalInstitute;
    }
    if (dto.dataUpdatedOn !== undefined) data.dataUpdatedOn = toDate(dto.dataUpdatedOn);
    if (dto.selfEmploymentOpportunities !== undefined) {
      data.selfEmploymentOpportunities = dto.selfEmploymentOpportunities?.trim() || null;
    }
    if (dto.totalPopulation !== undefined) data.totalPopulation = dto.totalPopulation;
    if (dto.gnDivisionCount !== undefined) data.gnDivisionCount = dto.gnDivisionCount;

    const writeExtra = await this.extra.prepare(dsId, user.userId, 'sda_profile', dto.extra);
    const saved = await this.prisma.$transaction(async (tx) => {
      const profile = await tx.sdaDsProfile.upsert({
        where: { dsId },
        create: { dsId, ...data },
        update: data,
      });
      await writeExtra(dsId, tx);
      return profile;
    });
    return { ...saved, dataUpdatedOn: fmtDate(saved.dataUpdatedOn) };
  }

  // ---------------------------------------------------------------------------
  // Schools
  // ---------------------------------------------------------------------------

  private normalizeSchool(input: Partial<CreateSchoolDto>, existing?: any) {
    const merged = { ...(existing ?? {}), ...input } as any;
    const upToAl = !!merged.upToAl;
    let alStreams: string[] = Array.isArray(merged.alStreams) ? [...new Set<string>(merged.alStreams)] : [];
    let alArtSubjects = merged.alArtSubjects?.trim?.() || null;
    let alVocationalSubjects = merged.alVocationalSubjects?.trim?.() || null;
    let g12 = merged.studentsGrade12 ?? null;
    let g13 = merged.studentsGrade13 ?? null;

    if (!upToAl) {
      // A/L only fields do not apply
      alStreams = [];
      alArtSubjects = null;
      alVocationalSubjects = null;
      g12 = null;
      g13 = null;
    } else {
      if (!alStreams.includes('art')) alArtSubjects = null;
      if (!alStreams.includes('vocational')) alVocationalSubjects = null;
    }
    return {
      schoolType: merged.schoolType,
      name: String(merged.name).trim(),
      medium: merged.medium,
      upToOl: !!merged.upToOl,
      upToAl,
      alStreams,
      alArtSubjects,
      alVocationalSubjects,
      studentsGrade9: merged.studentsGrade9 ?? null,
      studentsGrade10: merged.studentsGrade10 ?? null,
      studentsGrade11: merged.studentsGrade11 ?? null,
      studentsGrade12: g12,
      studentsGrade13: g13,
    };
  }

  async createSchool(user: ScopeContext, dto: CreateSchoolDto) {
    const dsId = requireSdaDs(user);
    const writeExtra = await this.extra.prepare(dsId, user.userId, 'sda_school', dto.extra);
    const data = { dsId, createdBy: user.userId, ...this.normalizeSchool(dto) };
    return this.prisma.$transaction(async (tx) => {
      const school = await tx.sdaSchool.create({ data });
      await writeExtra(school.id, tx);
      return school;
    });
  }

  async updateSchool(user: ScopeContext, id: string, dto: UpdateSchoolDto) {
    const dsId = requireSdaDs(user);
    const existing = await this.prisma.sdaSchool.findFirst({ where: { id, dsId } });
    if (!existing) {
      throw new NotFoundException({ code: 'SCHOOL_NOT_FOUND', message: 'School not found' });
    }
    const writeExtra = await this.extra.prepare(dsId, user.userId, 'sda_school', dto.extra);
    return this.prisma.$transaction(async (tx) => {
      const school = await tx.sdaSchool.update({
        where: { id },
        data: this.normalizeSchool(dto, existing),
      });
      await writeExtra(id, tx);
      return school;
    });
  }

  async deleteSchool(user: ScopeContext, id: string) {
    const dsId = requireSdaDs(user);
    const existing = await this.prisma.sdaSchool.findFirst({ where: { id, dsId } });
    if (!existing) {
      throw new NotFoundException({ code: 'SCHOOL_NOT_FOUND', message: 'School not found' });
    }
    // Programme entries keep their history (school_id is set null by the FK)
    await this.prisma.sdaSchool.delete({ where: { id } });
    await this.extra.remove('sda_school', id);
    return { success: true, id };
  }

  // ---------------------------------------------------------------------------
  // Vocational institutes
  // ---------------------------------------------------------------------------

  private courseRows(courses: VocationalCourseDto[]) {
    return courses.map((c) => {
      const start = toDate(c.startDate);
      const end = toDate(c.endDate);
      if (start && end && end < start) {
        badRequest('COURSE_DATES_INVALID', `Course "${c.name}": end date is before start date`);
      }
      return {
        name: c.name.trim(),
        vocationalStream: c.vocationalStream || null,
        qualification: c.qualification,
        language: c.language,
        duration: c.duration?.trim() || null,
        startDate: start,
        endDate: end,
      };
    });
  }

  private async assertInstitutesAllowed(dsId: string) {
    const profile = await this.prisma.sdaDsProfile.findUnique({
      where: { dsId },
      select: { noVocationalInstitute: true },
    });
    if (profile?.noVocationalInstitute) {
      badRequest(
        'NO_VOCATIONAL_INSTITUTE',
        'The division is marked as having no vocational institute. Clear that option first.',
      );
    }
  }

  async createInstitute(user: ScopeContext, dto: CreateInstituteDto) {
    const dsId = requireSdaDs(user);
    await this.assertInstitutesAllowed(dsId);
    const writeExtra = await this.extra.prepare(dsId, user.userId, 'sda_institute', dto.extra);
    return this.prisma.$transaction(async (tx) => {
      const institute = await tx.sdaVocationalInstitute.create({
        data: {
          dsId,
          createdBy: user.userId,
          instituteType: dto.instituteType,
          name: dto.name.trim(),
          tvecRegNo: dto.tvecRegNo?.trim() || null,
          medium: dto.medium,
          dropoutsLastYear: dto.dropoutsLastYear ?? null,
          courses: { create: this.courseRows(dto.courses ?? []) },
        },
        include: { courses: true },
      });
      await writeExtra(institute.id, tx);
      return institute;
    });
  }

  async updateInstitute(user: ScopeContext, id: string, dto: UpdateInstituteDto) {
    const dsId = requireSdaDs(user);
    const existing = await this.prisma.sdaVocationalInstitute.findFirst({ where: { id, dsId } });
    if (!existing) {
      throw new NotFoundException({ code: 'INSTITUTE_NOT_FOUND', message: 'Institute not found' });
    }
    const data: Record<string, any> = {};
    if (dto.instituteType !== undefined) data.instituteType = dto.instituteType;
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.tvecRegNo !== undefined) data.tvecRegNo = dto.tvecRegNo?.trim() || null;
    if (dto.medium !== undefined) data.medium = dto.medium;
    if (dto.dropoutsLastYear !== undefined) data.dropoutsLastYear = dto.dropoutsLastYear;

    const writeExtra = await this.extra.prepare(dsId, user.userId, 'sda_institute', dto.extra);
    const institute = await this.prisma.$transaction(async (tx) => {
      if (dto.courses !== undefined) {
        const rows = this.courseRows(dto.courses);
        await tx.sdaVocationalCourse.deleteMany({ where: { instituteId: id } });
        data.courses = { create: rows };
      }
      const updated = await tx.sdaVocationalInstitute.update({
        where: { id },
        data,
        include: { courses: true },
      });
      await writeExtra(id, tx);
      return updated;
    });
    return institute;
  }

  async deleteInstitute(user: ScopeContext, id: string) {
    const dsId = requireSdaDs(user);
    const existing = await this.prisma.sdaVocationalInstitute.findFirst({ where: { id, dsId } });
    if (!existing) {
      throw new NotFoundException({ code: 'INSTITUTE_NOT_FOUND', message: 'Institute not found' });
    }
    await this.prisma.sdaVocationalInstitute.delete({ where: { id } });
    await this.extra.remove('sda_institute', id);
    return { success: true, id };
  }
}
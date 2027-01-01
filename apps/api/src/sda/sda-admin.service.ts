import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SdaPethikadaService } from './sda-pethikada.service';
import { SdaPlanService } from './sda-plan.service';
import { SdaEntriesService } from './sda-entries.service';
import { todayColombo } from './sda-scope';
import { SDA_PROGRAMMES, SDA_PROGRAMME_GROUPS } from './sda-programmes.data';

/** Read-only access for super admins to the SDA records of any DS division. */
@Injectable()
export class SdaAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pethikadaService: SdaPethikadaService,
    private readonly plan: SdaPlanService,
    private readonly entries: SdaEntriesService,
  ) { }

  private async assertDs(dsId: string) {
    const ds = await this.prisma.divisionalSecretariat.findUnique({
      where: { id: dsId },
      include: { district: true },
    });
    if (!ds) throw new NotFoundException({ code: 'DS_NOT_FOUND', message: 'DS division not found' });
    return ds;
  }

  /** One row per DS division: how much SDA data has been entered (navigation + completeness). */
  async overview(districtId?: string, year?: number) {
    const y = year ?? Number(todayColombo().slice(0, 4));
    const dsList = await this.prisma.divisionalSecretariat.findMany({
      where: districtId ? { districtId } : {},
      include: { district: true },
      orderBy: [{ districtId: 'asc' }, { nameEn: 'asc' }],
    });
    const ids = dsList.map((d) => d.id);
    const inIds = { dsId: { in: ids } };
    const [profiles, schools, institutes, plans, activities, upcoming, sdas] = await Promise.all([
      this.prisma.sdaDsProfile.findMany({ where: inIds, select: { dsId: true, dataUpdatedOn: true } }),
      this.prisma.sdaSchool.groupBy({ by: ['dsId'], where: inIds, _count: { _all: true } }),
      this.prisma.sdaVocationalInstitute.groupBy({ by: ['dsId'], where: inIds, _count: { _all: true } }),
      this.prisma.sdaPlanEntry.groupBy({ by: ['dsId'], where: { ...inIds, year: y }, _count: { _all: true } }),
      this.prisma.sdaProgrammeEntry.groupBy({ by: ['dsId'], where: { ...inIds, kind: 'activity' }, _count: { _all: true } }),
      this.prisma.sdaProgrammeEntry.groupBy({ by: ['dsId'], where: { ...inIds, kind: 'upcoming' }, _count: { _all: true } }),
      this.prisma.profile.findMany({
        where: { role: 'sda', isActive: true, dsId: { in: ids } },
        select: { dsId: true, fullName: true },
      }),
    ]);
    const count = (rows: Array<{ dsId: string; _count: { _all: number } }>) =>
      new Map(rows.map((r) => [r.dsId, r._count._all]));
    const sc = count(schools as any);
    const ic = count(institutes as any);
    const pc = count(plans as any);
    const ac = count(activities as any);
    const uc = count(upcoming as any);
    const prof = new Map(profiles.map((p) => [p.dsId, p.dataUpdatedOn ? p.dataUpdatedOn.toISOString().slice(0, 10) : null]));
    const officers = new Map<string, string[]>();
    for (const s of sdas) {
      if (!s.dsId) continue;
      officers.set(s.dsId, [...(officers.get(s.dsId) ?? []), s.fullName]);
    }

    return {
      year: y,
      programmes: { groups: SDA_PROGRAMME_GROUPS, items: SDA_PROGRAMMES },
      items: dsList.map((d) => ({
        dsId: d.id,
        dsNameEn: d.nameEn,
        dsNameSi: d.nameSi,
        dsNameTa: d.nameTa,
        districtId: d.districtId,
        districtNameEn: d.district.nameEn,
        districtNameSi: d.district.nameSi,
        districtNameTa: d.district.nameTa,
        officers: officers.get(d.id) ?? [],
        hasPethikadaProfile: prof.has(d.id),
        pethikadaUpdatedOn: prof.get(d.id) ?? null,
        schools: sc.get(d.id) ?? 0,
        institutes: ic.get(d.id) ?? 0,
        planCells: pc.get(d.id) ?? 0,
        activities: ac.get(d.id) ?? 0,
        upcoming: uc.get(d.id) ?? 0,
      })),
    };
  }

  async pethikada(dsId: string) {
    await this.assertDs(dsId);
    return this.pethikadaService.getAllForDs(dsId);
  }

  async planFor(dsId: string, year?: number) {
    await this.assertDs(dsId);
    return this.plan.getPlanForDs(dsId, year);
  }

  async entriesFor(dsId: string, kind: 'activity' | 'upcoming', month?: string) {
    await this.assertDs(dsId);
    return this.entries.listForDs(dsId, kind, month);
  }
}

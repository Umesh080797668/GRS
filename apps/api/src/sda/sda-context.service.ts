import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeContext } from '../common/scope/scope.types';
import { requireSdaDs } from './sda-scope';
import { SDA_PROGRAMME_GROUPS, SDA_PROGRAMMES } from './sda-programmes.data';

@Injectable()
export class SdaContextService {
  constructor(private readonly prisma: PrismaService) { }

  getProgrammes() {
    return { groups: SDA_PROGRAMME_GROUPS, programmes: SDA_PROGRAMMES };
  }

  getDsDivisions(user: ScopeContext) {
    const id = user.role === 'dc' ? user.districtId : null;
    const where = id ? { districtId: id } : { id: user.dsId ?? '00000000-0000-0000-0000-000000000000' };
    return this.prisma.divisionalSecretariat.findMany({ where, select: { id: true, nameEn: true, nameSi: true, nameTa: true }, orderBy: { nameEn: 'asc' } });
  }

  /** Header data for the forms: officer, DS, district + the lists the place selectors need. */
  async getContext(user: ScopeContext) {
    const dsId = requireSdaDs(user);
    const [ds, officer, gnDivisions, schools] = await Promise.all([
      this.prisma.divisionalSecretariat.findUnique({
        where: { id: dsId },
        include: { district: true },
      }),
      this.prisma.profile.findUnique({
        where: { id: user.userId },
        select: { fullName: true, userCode: true },
      }),
      this.prisma.gnDivision.findMany({
        where: { dsId },
        select: { id: true, gnNumber: true, gnName: true },
        orderBy: [{ gnNumber: 'asc' }, { gnName: 'asc' }],
      }),
      this.prisma.sdaSchool.findMany({
        where: { dsId },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
    ]);
    if (!ds) {
      throw new NotFoundException({ code: 'DS_NOT_FOUND', message: 'DS division not found' });
    }
    return {
      officer,
      ds: {
        id: ds.id,
        nameEn: ds.nameEn,
        nameSi: ds.nameSi,
        nameTa: ds.nameTa,
      },
      district: {
        id: ds.district.id,
        nameEn: ds.district.nameEn,
        nameSi: ds.district.nameSi,
        nameTa: ds.district.nameTa,
      },
      gnDivisions,
      schools,
    };
  }
}

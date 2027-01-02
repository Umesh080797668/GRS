import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeContext, UserRole } from '../common/scope/scope.types';
import { todayColombo } from '../sda/sda-scope';

/**
 * GIS coverage map (roadmap 8). Counts per GN division only: no record, household or map
 * coordinate is read or returned (D19).
 *
 * A household counts as done when nobody needs to call again (interviewed, refused or vacant),
 * the same rule the redeployment view uses.
 */
export interface CoverageMapDistrict {
  id: string;
  en: string;
  si: string;
  ta: string;
  gnTotal: number;
  households: number;
  done: number;
}

export interface CoverageMapGn {
  gnId: string;
  gnName: string;
  gnNumber: string;
  gnCode: string | null;
  dsId: string;
  dsEn: string;
  dsSi: string;
  dsTa: string;
  households: number;
  done: number;
  deadline: string | null;
  overdue: boolean;
}

export interface CoverageMap {
  /** Set for the national level. */
  districts: CoverageMapDistrict[];
  /** Set once a district is opened. */
  district: { id: string; en: string; si: string; ta: string } | null;
  areas: CoverageMapGn[];
}

const NATIONAL: string[] = [UserRole.super_admin, UserRole.admin, UserRole.cg];
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const COUNTS = Prisma.sql`
  SELECT gn_id, sum(households)::int AS households,
    sum(interviewed + refused + vacant)::int AS done
  FROM household_coverage_rows WHERE deleted_at IS NULL`;

export async function coverageMap(
  prisma: PrismaService,
  caller: ScopeContext,
  districtId?: string,
): Promise<CoverageMap> {
  if (districtId && !UUID.test(districtId)) {
    throw new BadRequestException({ code: 'INVALID_AREA', message: 'Unknown area id' });
  }
  const deny = () => new ForbiddenException({ code: 'FORBIDDEN_SCOPE' });

  let district = districtId;
  let ds: string | undefined;
  let gn: string | undefined;

  if (caller.role === UserRole.dc) {
    if (!caller.districtId) throw deny();
    district = caller.districtId;
  } else if (caller.role === UserRole.sda) {
    if (!caller.dsId) throw deny();
    ds = caller.dsId;
    const own = await prisma.divisionalSecretariat.findUnique({ where: { id: ds } });
    if (!own) throw deny();
    district = own.districtId;
  } else if (caller.role === UserRole.cdc_secretary) {
    gn =
      caller.gnId ??
      (caller.teamId
        ? (await prisma.team.findUnique({ where: { id: caller.teamId } }))?.gnId
        : undefined);
    const own = gn
      ? await prisma.gnDivision.findUnique({ where: { id: gn }, include: { ds: true } })
      : null;
    if (!own) throw deny();
    district = own.ds.districtId;
  } else if (!NATIONAL.includes(caller.role)) {
    throw deny();
  }

  if (!district) {
    const districts = await prisma.$queryRaw<CoverageMapDistrict[]>(
      Prisma.sql`SELECT d.id, d.name_en AS en, d.name_si AS si, d.name_ta AS ta,
          count(g.id)::int AS "gnTotal",
          coalesce(sum(c.households), 0)::int AS households,
          coalesce(sum(c.done), 0)::int AS done
        FROM districts d
          LEFT JOIN divisional_secretariats s ON s.district_id = d.id
          LEFT JOIN gn_divisions g ON g.ds_id = s.id
          LEFT JOIN (${COUNTS} GROUP BY gn_id) c ON c.gn_id = g.id
        GROUP BY d.id, d.name_en, d.name_si, d.name_ta
        ORDER BY d.name_en`,
    );
    return { districts, district: null, areas: [] };
  }

  const row = await prisma.district.findUnique({ where: { id: district } });
  if (!row) throw deny();

  const scope = gn
    ? Prisma.sql`g.id = ${gn}::uuid`
    : ds
      ? Prisma.sql`s.id = ${ds}::uuid`
      : Prisma.sql`s.district_id = ${district}::uuid`;
  // LEFT JOIN from gn_divisions: a division with no houses must still appear, as unsurveyed.
  const rows = await prisma.$queryRaw<Omit<CoverageMapGn, 'overdue'>[]>(
    Prisma.sql`SELECT g.id AS "gnId", g.gn_name AS "gnName", g.gn_number AS "gnNumber",
        g.gn_code AS "gnCode", s.id AS "dsId",
        s.name_en AS "dsEn", s.name_si AS "dsSi", s.name_ta AS "dsTa",
        coalesce(c.households, 0)::int AS households,
        coalesce(c.done, 0)::int AS done,
        to_char(t.deadline, 'YYYY-MM-DD') AS deadline
      FROM gn_divisions g
        JOIN divisional_secretariats s ON s.id = g.ds_id
        LEFT JOIN (${COUNTS} AND district_id = ${district}::uuid GROUP BY gn_id) c ON c.gn_id = g.id
        LEFT JOIN gn_targets t ON t.gn_id = g.id
      WHERE ${scope}
      ORDER BY s.name_en, g.gn_name`,
  );
  const today = todayColombo();
  return {
    districts: [],
    district: { id: row.id, en: row.nameEn, si: row.nameSi, ta: row.nameTa },
    areas: rows.map((a) => ({
      ...a,
      overdue: !!a.deadline && a.deadline < today && (a.households === 0 || a.done < a.households),
    })),
  };
}

import { ConflictException, Injectable } from '@nestjs/common';
import { scopedRead } from '../prisma/rls-context';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeContext } from '../common/scope/scope.types';
import { SavePlanDto } from './dto/sda.dto';
import { SdaExtraService } from './sda-extra.service';
import { SDA_PROGRAMME_BY_CODE } from './sda-programmes.data';
import { badRequest, requireSdaDs, todayColombo } from './sda-scope';

@Injectable()
export class SdaPlanService {
  constructor(private readonly prisma: PrismaService, private readonly extra: SdaExtraService) { }

  async getPlan(user: ScopeContext, year?: number) {
    return this.getPlanForDs(requireSdaDs(user), year, user.userId);
  }

  async getPlanForDs(dsId: string, year?: number, userId?: string) {
    const y = year ?? Number(todayColombo().slice(0, 4));
    const query = (db: Pick<PrismaService, 'sdaPlanEntry'>) =>
      db.sdaPlanEntry.findMany({
        where: { dsId, year: y },
        orderBy: [{ programmeCode: 'asc' }, { month: 'asc' }],
      });
    const rows = await (userId ? scopedRead(this.prisma, userId, query) : query(this.prisma));
    const cells = rows.map((r) => ({
      programmeCode: r.programmeCode,
      month: r.month,
      programmesCount: r.programmesCount,
      beneficiaries: r.beneficiaries,
    }));

    // Row totals (the "total" column of the paper form)
    const totals: Record<string, { programmesCount: number; beneficiaries: number }> = {};
    for (const c of cells) {
      const t = (totals[c.programmeCode] ??= { programmesCount: 0, beneficiaries: 0 });
      t.programmesCount += c.programmesCount;
      t.beneficiaries += c.beneficiaries ?? 0;
    }
    const [saved] = await this.extra.attach('sda_plan', [{ subject: `${dsId}:${y}` }], (r) => r.subject);
    return { year: y, cells, totals, extra: (saved as { extra?: unknown }).extra };
  }

  async savePlan(user: ScopeContext, dto: SavePlanDto) {
    const dsId = requireSdaDs(user);

    const seen = new Set<string>();
    for (const cell of dto.cells) {
      const programme = SDA_PROGRAMME_BY_CODE[cell.programmeCode];
      if (!programme) {
        badRequest('UNKNOWN_PROGRAMME', `Unknown programme code "${cell.programmeCode}"`);
      }
      if (!programme.inPlan) {
        badRequest('NOT_IN_PLAN', `Programme ${cell.programmeCode} is not part of the monthly plan`);
      }
      if (!programme.hasTarget && cell.beneficiaries != null) {
        badRequest(
          'NO_TARGET_FOR_PROGRAMME',
          `Programme ${cell.programmeCode} records only the number of programmes`,
        );
      }
      const key = `${cell.programmeCode}:${cell.month}`;
      if (seen.has(key)) {
        badRequest('DUPLICATE_CELL', `Duplicate cell for programme ${cell.programmeCode}, month ${cell.month}`);
      }
      seen.add(key);
    }

    const writeExtra = await this.extra.prepare(dsId, user.userId, 'sda_plan', dto.extra);
    await this.prisma.$transaction(async (tx) => {
      // One save at a time per plan, so the check below cannot race another save.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`sda_plan:${dsId}:${dto.year}`}))`;

      const current = await tx.sdaPlanEntry.findMany({ where: { dsId, year: dto.year } });
      const stored = new Map(current.map((r) => [`${r.programmeCode}:${r.month}`, r]));
      const conflicts = dto.cells.filter((cell) => {
        if (cell.previousCount === undefined) return false;
        const row = stored.get(`${cell.programmeCode}:${cell.month}`);
        const count = row?.programmesCount ?? 0;
        const target = row?.beneficiaries ?? 0;
        const unchanged =
          count === cell.previousCount && target === (cell.previousBeneficiaries ?? 0);
        const alreadySame =
          count === cell.programmesCount && target === (cell.beneficiaries ?? 0);
        return !unchanged && !alreadySame;
      });
      if (conflicts.length > 0) {
        const list = conflicts.map((c) => `${c.programmeCode} (month ${c.month})`).join(', ');
        throw new ConflictException({
          code: 'PLAN_CONFLICT',
          message: `Someone else changed these cells: ${list}`,
        });
      }

      for (const cell of dto.cells) {
        const where = {
          dsId_year_month_programmeCode: {
            dsId,
            year: dto.year,
            month: cell.month,
            programmeCode: cell.programmeCode,
          },
        };
        const empty = cell.programmesCount === 0 && !cell.beneficiaries;
        if (empty) {
          await tx.sdaPlanEntry.deleteMany({
            where: { dsId, year: dto.year, month: cell.month, programmeCode: cell.programmeCode },
          });
          continue;
        }
        await tx.sdaPlanEntry.upsert({
          where,
          create: {
            dsId,
            year: dto.year,
            month: cell.month,
            programmeCode: cell.programmeCode,
            programmesCount: cell.programmesCount,
            beneficiaries: cell.beneficiaries ?? null,
            updatedBy: user.userId,
          },
          update: {
            programmesCount: cell.programmesCount,
            beneficiaries: cell.beneficiaries ?? null,
            updatedBy: user.userId,
          },
        });
      }
    });

    await writeExtra(`${dsId}:${dto.year}`);
    return this.getPlan(user, dto.year);
  }
}
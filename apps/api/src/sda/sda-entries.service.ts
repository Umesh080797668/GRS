import { Injectable, NotFoundException } from '@nestjs/common';
import { scopedRead } from '../prisma/rls-context';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeContext } from '../common/scope/scope.types';
import {
  CreateEntryDto,
  UpdateEntryDto,
  UpdateUpcomingDto,
} from './dto/sda.dto';
import {
  SDA_PROGRAMME_BY_CODE,
  SdaProgramme,
  requiresExactPlace,
} from './sda-programmes.data';
import { SdaExtraService } from './sda-extra.service';
import {
  badRequest,
  fmtDate,
  requireSdaDs,
  toDate,
  toDateOnly,
  todayColombo,
} from './sda-scope';

export type EntryKind = 'activity' | 'upcoming';

interface PlaceInput {
  gnId?: string | null;
  schoolId?: string | null;
  placeText?: string | null;
}

@Injectable()
export class SdaEntriesService {
  constructor(private readonly prisma: PrismaService, private readonly extra: SdaExtraService) { }

  private programmeOrThrow(code: string): SdaProgramme {
    const p = SDA_PROGRAMME_BY_CODE[code];
    if (!p) badRequest('UNKNOWN_PROGRAMME', `Unknown programme code "${code}"`);
    return p;
  }

  /**
   * Applies the per-programme place rules and verifies referenced GN divisions /
   * schools belong to the SDA's DS. Unused place fields are cleared.
   */
  private async resolvePlace(
    dsId: string,
    programme: SdaProgramme,
    input: PlaceInput,
    schoolDeleted = false,
  ) {
    const text = input.placeText?.trim() || null;
    let gnId = input.gnId ?? null;
    let schoolId = input.schoolId ?? null;
    let placeText: string | null = text;

    switch (programme.placeType) {
      case 'gn':
        schoolId = null;
        if (!gnId) badRequest('GN_REQUIRED', `Programme ${programme.code} needs a GN division`);
        break;
      case 'school_gn':
        if (!gnId && !schoolId && !schoolDeleted) {
          badRequest('PLACE_REQUIRED', `Programme ${programme.code} needs a school and/or a GN division`);
        }
        break;
      case 'school':
        gnId = null;
        placeText = null;
        if (!schoolId && !schoolDeleted) badRequest('SCHOOL_REQUIRED', `Programme ${programme.code} needs a school`);
        break;
      case 'ds_office':
      case 'district_secretariat':
      case 'none':
        gnId = null;
        schoolId = null;
        placeText = null;
        break;
      case 'free_text':
        // optional typed place only
        gnId = null;
        schoolId = null;
        break;
    }
    if (requiresExactPlace(programme.placeType) && !placeText) {
      badRequest('EXACT_PLACE_REQUIRED', 'Please type the exact place name');
    }

    if (gnId) {
      const gn = await this.prisma.gnDivision.findFirst({ where: { id: gnId, dsId }, select: { id: true } });
      if (!gn) badRequest('GN_OUT_OF_SCOPE', 'GN division is not in your DS division');
    }
    if (schoolId) {
      const school = await this.prisma.sdaSchool.findFirst({ where: { id: schoolId, dsId }, select: { id: true } });
      if (!school) badRequest('SCHOOL_OUT_OF_SCOPE', 'School is not in your DS division');
    }
    return { gnId, schoolId, placeText };
  }

  /** "Special Program" / "Other" need a typed description; other programmes store none. */
  private resolveText(programme: SdaProgramme, text?: string | null): string | null {
    const value = text?.trim() || null;
    if (programme.requiresText && !value) {
      badRequest('ACTIVITY_TEXT_REQUIRED', `Programme ${programme.code} needs a typed description`);
    }
    return programme.requiresText ? value : null;
  }

  /** Leave / holidays carry no beneficiary count. */
  private resolveBeneficiaries(programme: SdaProgramme, count?: number | null): number | null {
    return programme.hasBeneficiaries ? count ?? null : null;
  }

  private monthRange(month?: string) {
    const m = month ?? todayColombo().slice(0, 7);
    const [y, mm] = m.split('-').map(Number);
    const from = new Date(Date.UTC(y, mm - 1, 1));
    const to = new Date(Date.UTC(y, mm, 1));
    return { month: m, from, to };
  }

  private shape(row: any) {
    return {
      id: row.id,
      kind: row.kind,
      entryDate: fmtDate(row.entryDate),
      programmeCode: row.programmeCode,
      beneficiariesCount: row.beneficiariesCount,
      gnId: row.gnId,
      gn: row.gn ? { id: row.gn.id, gnNumber: row.gn.gnNumber, gnName: row.gn.gnName } : null,
      schoolId: row.schoolId,
      school: row.school ? { id: row.school.id, name: row.school.name } : null,
      placeText: row.placeText,
      activityText: row.activityText,
      remarks: row.remarks,
      status: row.status,
      cancellationReason: row.cancellationReason,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private include = {
    gn: { select: { id: true, gnNumber: true, gnName: true } },
    school: { select: { id: true, name: true } },
  };

  async list(user: ScopeContext, kind: EntryKind, month?: string) {
    return this.listForDs(requireSdaDs(user), kind, month, user.userId);
  }

  /** `userId` (the signed-in SDA/DC) turns on the database-level scope check when RLS_SCOPE_ENABLED. */
  async listForDs(dsId: string, kind: EntryKind, month?: string, userId?: string) {
    const range = this.monthRange(month);
    const query = (db: Pick<PrismaService, 'sdaProgrammeEntry'>) =>
      db.sdaProgrammeEntry.findMany({
        where: { dsId, kind, entryDate: { gte: range.from, lt: range.to } },
        include: this.include,
        orderBy: [{ entryDate: 'asc' }, { createdAt: 'asc' }],
      });
    const rows = await (userId ? scopedRead(this.prisma, userId, query) : query(this.prisma));
    const target = kind === 'activity' ? 'sda_activity' : 'sda_upcoming';
    return { month: range.month, items: await this.extra.attach(target, rows.map((r) => this.shape(r)), (r) => r.id) };
  }

  async create(user: ScopeContext, kind: EntryKind, dto: CreateEntryDto) {
    const dsId = requireSdaDs(user);
    const programme = this.programmeOrThrow(dto.programmeCode);
    const date = toDateOnly(dto.entryDate);
    if (kind === 'activity' && date > todayColombo()) {
      badRequest('FUTURE_ACTIVITY', 'An activity cannot be dated in the future. Use Upcoming Programmes instead.');
    }
    const place = await this.resolvePlace(dsId, programme, dto);

    const writeExtra = await this.extra.prepare(dsId, user.userId, kind === 'activity' ? 'sda_activity' : 'sda_upcoming', dto.extra);
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.sdaProgrammeEntry.create({
        data: {
          dsId,
          kind,
          entryDate: toDate(date)!,
          programmeCode: programme.code,
          beneficiariesCount: this.resolveBeneficiaries(programme, dto.beneficiariesCount),
          ...place,
          activityText: this.resolveText(programme, dto.activityText),
          remarks: dto.remarks?.trim() || null,
          status: kind === 'activity' ? 'done' : 'planned',
          createdBy: user.userId,
        },
        include: this.include,
      });
      await writeExtra(created.id, tx);
      return created;
    });
    return this.shape(row);
  }

  async update(
    user: ScopeContext,
    kind: EntryKind,
    id: string,
    dto: UpdateEntryDto & Partial<Pick<UpdateUpcomingDto, 'status' | 'cancellationReason'>>,
  ) {
    const dsId = requireSdaDs(user);
    const existing = await this.prisma.sdaProgrammeEntry.findFirst({ where: { id, dsId, kind } });
    if (!existing) {
      throw new NotFoundException({ code: 'ENTRY_NOT_FOUND', message: 'Entry not found' });
    }

    const programme = this.programmeOrThrow(dto.programmeCode ?? existing.programmeCode);
    const date = dto.entryDate ? toDateOnly(dto.entryDate) : fmtDate(existing.entryDate)!;
    if (kind === 'activity' && date > todayColombo()) {
      badRequest('FUTURE_ACTIVITY', 'An activity cannot be dated in the future.');
    }

    const place = await this.resolvePlace(dsId, programme, {
      gnId: dto.gnId !== undefined ? dto.gnId : existing.gnId,
      schoolId: dto.schoolId !== undefined ? dto.schoolId : existing.schoolId,
      placeText: dto.placeText !== undefined ? dto.placeText : existing.placeText,
    },
      // No school and no GN on the same programme means the school was deleted later.
      // A GN with no school may have been saved that way, so the place stays required.
      programme.code === existing.programmeCode && !existing.schoolId && !existing.gnId,
    );

    // Upcoming programmes: cancellation requires a reason
    let status = existing.status;
    let cancellationReason = existing.cancellationReason;
    if (kind === 'upcoming') {
      if (dto.status) status = dto.status;
      if (status === 'cancelled') {
        const reason =
          dto.cancellationReason !== undefined ? dto.cancellationReason : existing.cancellationReason;
        if (!reason || !reason.trim()) {
          badRequest('CANCELLATION_REASON_REQUIRED', 'Please give the reason for cancelling this programme');
        }
        cancellationReason = reason.trim();
      } else {
        cancellationReason = null;
      }
    }

    const writeExtra = await this.extra.prepare(dsId, user.userId, kind === 'activity' ? 'sda_activity' : 'sda_upcoming', dto.extra);
    const row = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.sdaProgrammeEntry.update({
        where: { id },
        data: {
          entryDate: toDate(date)!,
          programmeCode: programme.code,
          beneficiariesCount: this.resolveBeneficiaries(
            programme,
            dto.beneficiariesCount !== undefined ? dto.beneficiariesCount : existing.beneficiariesCount,
          ),
          ...place,
          activityText: this.resolveText(
            programme,
            dto.activityText !== undefined ? dto.activityText : existing.activityText,
          ),
          remarks: dto.remarks !== undefined ? dto.remarks?.trim() || null : existing.remarks,
          status,
          cancellationReason,
        },
        include: this.include,
      });
      await writeExtra(id, tx);
      return changed;
    });
    return this.shape(row);
  }

  async remove(user: ScopeContext, kind: EntryKind, id: string) {
    const dsId = requireSdaDs(user);
    const existing = await this.prisma.sdaProgrammeEntry.findFirst({ where: { id, dsId, kind } });
    if (!existing) {
      throw new NotFoundException({ code: 'ENTRY_NOT_FOUND', message: 'Entry not found' });
    }
    await this.prisma.sdaProgrammeEntry.delete({ where: { id } });
    await this.extra.remove(kind === 'activity' ? 'sda_activity' : 'sda_upcoming', id);
    return { success: true, id };
  }
}
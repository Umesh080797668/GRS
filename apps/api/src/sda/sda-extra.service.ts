import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { openAnswers, sealAnswers } from '../forms/form-answers';
import { cleanAnswers, SDA_TARGETS, type Question, type SdaTarget } from '../forms/form-rules';
import type { ExtraDto } from './dto/sda.dto';
import { badRequest } from './sda-scope';

/** Extra questions of the SDA forms. Answers travel with their record, so the phone's offline queue covers them. */
@Injectable()
export class SdaExtraService {
  constructor(private readonly prisma: PrismaService) { }

  /** The version each SDA form uses in this DS: its pilot, otherwise the national one. */
  async activeForms(dsId: string) {
    const live = await this.prisma.formVersion.findMany({
      where: { status: { in: ['pilot', 'national'] }, target: { in: [...SDA_TARGETS] } },
    });
    return Object.fromEntries(SDA_TARGETS.map((target) => [target,
      live.find((f) => f.target === target && f.status === 'pilot' && f.pilotGnIds.includes(dsId))
      ?? live.find((f) => f.target === target && f.status === 'national') ?? null,
    ]));
  }

  /**
   * Validates and encrypts before the record is written, so a bad request creates nothing.
   * Returns the write to run once the record id is known.
   */
  async prepare(dsId: string, userId: string, target: SdaTarget, extra?: ExtraDto) {
    if (!extra) return async (_subject: string, _db?: Pick<PrismaService, 'sdaFormAnswer'>) => { };
    const form = await this.prisma.formVersion.findUnique({ where: { id: extra.formVersionId } });
    if (!form || form.target !== target || form.status === 'draft') badRequest('INVALID_FORM', 'Unknown form version');
    const answers = sealAnswers(cleanAnswers(form.questions as unknown as Question[], extra.answers));
    // Pass the transaction that creates the record, so neither is saved without the other.
    return async (subject: string, db: Pick<PrismaService, 'sdaFormAnswer'> = this.prisma) => {
      const data = { answers, answeredBy: userId, dsId };
      await db.sdaFormAnswer.upsert({
        where: { target_subject_formVersionId: { target, subject, formVersionId: form.id } },
        create: { target, subject, formVersionId: form.id, ...data },
        update: data,
      });
    };
  }

  /** Drops the answers of a deleted record, so results and exports stop counting them. */
  async remove(target: SdaTarget, subject: string) {
    await this.prisma.sdaFormAnswer.deleteMany({ where: { target, subject } });
  }

  /** Adds `extra` (latest saved answers with their version) to each row that has one. */
  async attach<T>(target: SdaTarget, rows: T[], subjectOf: (row: T) => string) {
    if (!rows.length) return rows;
    const saved = await this.prisma.sdaFormAnswer.findMany({
      where: { target, subject: { in: rows.map(subjectOf) } },
      include: { form: true },
      orderBy: { updatedAt: 'asc' },
    });
    const latest = new Map(saved.map((a) => [a.subject, a]));
    return rows.map((row) => {
      const a = latest.get(subjectOf(row));
      return a ? { ...row, extra: { formVersionId: a.formVersionId, form: a.form, answers: openAnswers(a.answers) } } : row;
    });
  }
}

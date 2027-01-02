import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeService } from '../common/scope/scope.service';
import type { ScopeContext } from '../common/scope/scope.types';
import { changedKeys, cleanAnswers, comparabilityError, questionError, type Question } from './form-rules';
import { openAnswers, readable, sealAnswers, type Lang } from './form-answers';
import { UserRole } from '../common/scope/scope.types';
import type { AnswersDto, DraftFormDto } from './form.dto';

@Injectable()
export class FormService {
  constructor(private readonly prisma: PrismaService, private readonly scope: ScopeService) { }

  list() {
    return this.prisma.formVersion.findMany({ orderBy: { version: 'desc' } });
  }

  /** What phones cache: the live national and pilot versions. */
  async active() {
    // Paused forms are only hidden from entry screens; saveAnswers still accepts answers already captured.
    const off = (await this.prisma.appSetting?.findMany({ where: { key: { startsWith: 'flag:form:' } } })) ?? [];
    const paused = new Set(off.filter((r) => r.value === false).map((r) => r.key.slice('flag:form:'.length)));
    const versions = await this.prisma.formVersion.findMany({ where: { status: { in: ['pilot', 'national'] } } });
    return { versions: versions.filter((v) => !paused.has(v.id)) };
  }

  private async check(questions: Question[]) {
    const invalid = questionError(questions);
    if (invalid) throw new BadRequestException({ code: 'INVALID_FORM', message: invalid });
    const published = await this.prisma.formVersion.findMany({ where: { status: { not: 'draft' } } });
    const clash = comparabilityError(questions, published.map((p) => p.questions as unknown as Question[]));
    if (clash) throw new BadRequestException({ code: 'FORM_NOT_COMPARABLE', message: clash });
  }

  async createDraft(user: ScopeContext, dto: DraftFormDto) {
    await this.check(dto.questions);
    return this.prisma.formVersion.create({
      data: { title: dto.title, target: dto.target, questions: dto.questions as unknown as Prisma.InputJsonValue, createdBy: user.userId },
    });
  }

  private async get(id: string, status: string) {
    const form = await this.prisma.formVersion.findUnique({ where: { id } });
    if (!form) throw new NotFoundException();
    if (form.status !== status) throw new ConflictException({ code: 'FORM_STATE', message: `Version is ${form.status}, not ${status}` });
    return form;
  }

  async pilot(id: string, gnIds: string[]) {
    const form = await this.get(id, 'draft');
    await this.check(form.questions as unknown as Question[]);
    if (await this.prisma.formVersion.count({ where: { status: 'pilot', target: form.target } }))
      throw new ConflictException({ code: 'PILOT_RUNNING', message: 'Release or stop the current pilot first' });
    return this.prisma.formVersion.update({ where: { id }, data: { status: 'pilot', pilotGnIds: gnIds, publishedAt: new Date() } });
  }

  async release(id: string) {
    const form = await this.get(id, 'pilot');
    const [, released] = await this.prisma.$transaction([
      this.prisma.formVersion.updateMany({ where: { status: 'national', target: form.target }, data: { status: 'retired' } }),
      this.prisma.formVersion.update({ where: { id }, data: { status: 'national' } }),
    ]);
    return released;
  }

  async stop(id: string) {
    await this.get(id, 'pilot');
    return this.prisma.formVersion.update({ where: { id }, data: { status: 'retired' } });
  }

  /** True when the only people recorded in the house have been erased. */
  private async emptiedByErasure(householdId: string) {
    const count = await this.prisma.household.count({
      where: { id: householdId, clients: { some: { name: '[erased]' }, none: { deletedAt: null } } },
    });
    return count > 0;
  }

  /** Which of these ids the caller may see and that are not deleted or erased. */
  private async visible(user: ScopeContext, target: 'client' | 'household', ids: string[]) {
    const id = { in: ids };
    const rows = target === 'client'
      ? await this.prisma.client.findMany({
        where: { AND: [this.scope.getClientScopeFilter(user), { id, deletedAt: null, NOT: { name: '[erased]' } }] },
        select: { id: true },
      })
      : await this.prisma.household.findMany({
        where: { AND: [this.scope.getHouseholdScopeFilter(user), { id }] },
        select: { id: true },
      });
    return new Set(rows.map((r) => r.id));
  }

  /** Retired versions are accepted too: a phone may have collected offline before the switch. */
  private async gnOf(target: 'client' | 'household', id: string): Promise<string> {
    if (target === 'household') {
      return (await this.prisma.household.findUnique({ where: { id }, select: { gnId: true } }))?.gnId ?? '';
    }
    const row = await this.prisma.client.findUnique({ where: { id }, select: { household: { select: { gnId: true } } } });
    return row?.household.gnId ?? '';
  }

  async saveAnswers(user: ScopeContext, dto: AnswersDto) {
    const ids = (t: string) => dto.items.filter((i) => i.target === t).map((i) => i.subjectId);
    const allowed = {
      client: await this.visible(user, 'client', ids('client')),
      household: await this.visible(user, 'household', ids('household')),
    };
    const forms = await this.prisma.formVersion.findMany({ where: { status: { not: 'draft' } } });
    const results: { subjectId: string; formVersionId: string; status: 'ok' | 'retry' | 'rejected' | 'conflict' }[] = [];
    for (const { target, subjectId, formVersionId, answers, reason, base } of dto.items) {
      // SDA answers are saved together with their record, by the SDA endpoints.
      if (target !== 'client' && target !== 'household') {
        results.push({ subjectId, formVersionId, status: 'rejected' });
        continue;
      }
      const form = forms.find((f) => f.id === formVersionId && f.target === target);
      if (!form || !allowed[target].has(subjectId)) {
        // A first upload may arrive before its record; a correction of a missing record never will succeed.
        results.push({ subjectId, formVersionId, status: form && !reason ? 'retry' : 'rejected' });
        continue;
      }
      // A pilot collects answers only from its own GN divisions.
      if (form.status === 'pilot' && !form.pilotGnIds.includes(await this.gnOf(target, subjectId))) {
        results.push({ subjectId, formVersionId, status: 'rejected' });
        continue;
      }
      const questions = form.questions as unknown as Question[];
      const next = cleanAnswers(questions, answers);
      // cleanAnswers drops invalid values, so this covers missing and invalid ones.
      if (questions.some((q) => q.required && next[q.key] === undefined)) {
        results.push({ subjectId, formVersionId, status: 'rejected' });
        continue;
      }
      // A phone may still hold typed answers about a house that has since been emptied
      // by erasure. They must not be written back.
      if (target === 'household' && await this.emptiedByErasure(subjectId)) {
        for (const q of questions) if (q.type === 'text') delete next[q.key];
      }
      const data = { answers: sealAnswers(next), answeredBy: user.userId };
      const subject = target === 'client' ? { clientId: subjectId } : { householdId: subjectId };
      const where: Prisma.FormAnswerWhereUniqueInput = target === 'client'
        ? { clientId_formVersionId: { clientId: subjectId, formVersionId } }
        : { householdId_formVersionId: { householdId: subjectId, formVersionId } };
      const status = await this.prisma.$transaction(async (tx) => {
        if (target === 'client') {
          const row = await tx.formAnswer.findUnique({ where });
          const before = row ? openAnswers(row.answers) : {};
          const changed = changedKeys(before, next);
          if (base && changed.length && changedKeys(before, cleanAnswers(questions, base)).length) return 'conflict' as const;
          // No reason and no base means a phone's first upload of a record. If someone else has saved answers since,
          // this is a resend after a lost response, and it must not replace theirs.
          if (row?.answeredBy && row.answeredBy !== user.userId && !reason && !base && changed.length) return 'rejected' as const;
          // Field agents cannot edit after sync (Decision C2). Re-sending the same answers is fine.
          if (user.role === UserRole.team_member && (row || reason) && changed.length) return 'rejected' as const;
          // The first upload of a new record is not a change. A reason marks a correction.
          if ((row || reason) && changed.length) {
            // Field names stay readable for the audit feed; the values stay encrypted.
            const seal = (from: Record<string, unknown>) => Object.fromEntries(
              changed.map((k) => [`extra.v${form.version}.${k}`, from[k] === undefined ? null : sealAnswers({ v: from[k] })]),
            );
            await tx.clientAudit.create({
              data: {
                clientId: subjectId,
                changedBy: user.userId,
                reason: reason?.trim() || 'Extra answers changed',
                before: seal(before) as Prisma.InputJsonValue,
                after: seal(next) as Prisma.InputJsonValue,
              },
            });
          }
        }
        if (target === 'household' && (base || user.role === UserRole.team_member)) {
          const row = await tx.formAnswer.findUnique({ where });
          const before = row ? openAnswers(row.answers) : {};
          const changed = changedKeys(before, next);
          if (base && changed.length && changedKeys(before, cleanAnswers(questions, base)).length) return 'conflict' as const;
          if (user.role === UserRole.team_member && row && changed.length) return 'rejected' as const;
        }
        await tx.formAnswer.upsert({ where, create: { ...subject, formVersionId, ...data }, update: data });
        return 'ok' as const;
      });
      results.push({ subjectId, formVersionId, status });
    }
    return { results };
  }

  /** Saved answers of many clients, so a phone can keep them for offline correction. */
  async lookup(user: ScopeContext, clientIds: string[]) {
    const ids = [...(await this.visible(user, 'client', clientIds))];
    const rows = await this.prisma.formAnswer.findMany({
      where: { clientId: { in: ids } }, include: { form: true }, orderBy: { updatedAt: 'asc' },
    });
    // Later rows win, so each client gets its latest version.
    const latest = new Map(rows.map((r) => [r.clientId!, r]));
    return { items: [...latest].map(([subjectId, r]) => ({ subjectId, form: r.form, answers: openAnswers(r.answers) })) };
  }

  /** The latest answers of one record, for edit screens. */
  async answersFor(user: ScopeContext, target: 'client' | 'household', subjectId: string) {
    if (!(await this.visible(user, target, [subjectId])).has(subjectId)) throw new NotFoundException();
    const row = await this.prisma.formAnswer.findFirst({
      where: target === 'client' ? { clientId: subjectId } : { householdId: subjectId },
      include: { form: true },
      orderBy: { updatedAt: 'desc' },
    });
    return { saved: row && { form: row.form, answers: openAnswers(row.answers) } };
  }

  /** Every answered record in the caller's area, decrypted in batches. */
  private async scopedAnswers(user: ScopeContext, lang: Lang) {
    const where = this.answerWhere(user);
    const out: { target: string; id: string; version: number; type: Map<string, string>; pairs: ReturnType<typeof readable> }[] = [];
    let cursor: string | undefined;
    for (; ;) {
      const rows = await this.prisma.formAnswer.findMany({
        where, include: { form: true }, orderBy: { id: 'asc' }, take: 1000,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      for (const r of rows) {
        const questions = r.form.questions as unknown as Question[];
        out.push({
          target: r.form.target,
          id: (r.clientId ?? r.householdId)!,
          version: r.form.version,
          type: new Map(questions.map((q) => [q.key, q.type])),
          pairs: readable(questions, openAnswers(r.answers), lang),
        });
      }
      if (rows.length < 1000) break;
      cursor = rows[rows.length - 1].id;
    }
    return [...out, ...(await this.sdaAnswers(user, lang))];
  }

  /** SDA and DC see their DS or district; national roles see all; others see none. */
  private async sdaAnswers(user: ScopeContext, lang: Lang) {
    let where: Prisma.SdaFormAnswerWhereInput;
    if (user.role === UserRole.sda && user.dsId) where = { dsId: user.dsId };
    else if (user.role === UserRole.dc && user.districtId) where = { ds: { districtId: user.districtId } };
    else if (([UserRole.super_admin, UserRole.admin, UserRole.cg] as string[]).includes(user.role)) where = {};
    else return [];
    const rows = await this.prisma.sdaFormAnswer.findMany({ where, include: { form: true } });
    return rows.map((r) => {
      const questions = r.form.questions as unknown as Question[];
      return {
        target: r.target,
        id: r.subject,
        version: r.form.version,
        type: new Map<string, string>(questions.map((q) => [q.key, q.type])),
        pairs: readable(questions, openAnswers(r.answers), lang),
      };
    });
  }

  /** Counts per question per version, so a key can be compared across versions. Free text is not grouped. */
  async results(user: ScopeContext, lang: Lang = 'en') {
    const counts = new Map<string, { target: string; version: number; key: string; question: string; value: string; count: number }>();
    for (const r of await this.scopedAnswers(user, lang)) {
      for (const p of r.pairs) {
        const type = r.type.get(p.key);
        if (type === 'text') continue;
        for (const value of p.values) {
          const k = JSON.stringify([r.target, r.version, p.key, value]);
          const row = counts.get(k) ?? { target: r.target, version: r.version, key: p.key, question: p.question, value, count: 0 };
          row.count += 1;
          counts.set(k, row);
        }
      }
    }
    return [...counts.values()].sort((a, b) => a.key.localeCompare(b.key) || a.version - b.version);
  }

  /** Upper bound on the rows exportRows would return, used to decide where an export runs. */
  async countAnswerRecords(user: ScopeContext): Promise<number> {
    return this.prisma.formAnswer.count({ where: this.answerWhere(user) });
  }

  private answerWhere(user: ScopeContext): Prisma.FormAnswerWhereInput {
    return {
      OR: [
        { client: { is: { AND: [this.scope.getClientScopeFilter(user), { deletedAt: null }] } } },
        { household: { is: this.scope.getHouseholdScopeFilter(user) } },
      ],
    };
  }

  /** One row per record and question, free text included. Only reachable through an approved export job. */
  async exportRows(user: ScopeContext, lang: Lang = 'en') {
    return (await this.scopedAnswers(user, lang)).flatMap((r) =>
      r.pairs.map(({ key, question, answer }) => ({ target: r.target, recordId: r.id, version: r.version, key, question, answer })),
    );
  }
}

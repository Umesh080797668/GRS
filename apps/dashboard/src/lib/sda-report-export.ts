/**
 * Builds the Excel workbook sheets for the SDA report (pure — no DOM / xlsx import,
 * so it can be unit-tested). The page turns these sheets into a file with SheetJS.
 */
import { dsLabel, entryPlaceText } from './sda.ts';
import type { Lang, SdaProgramme, SdaReport } from './sda.ts';

export type Cell = string | number;
export interface SheetData {
  name: string;
  rows: Cell[][];
}
type T = (key: string) => string;

const FORMULA_LEADING = /^[=+\-@\t\r]/;

/** Same spreadsheet-injection guard the server-side exports use. */
export function safeCell(value: unknown): Cell {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? value : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  const s = String(value).normalize('NFC');
  return FORMULA_LEADING.test(s) ? `'${s}` : s;
}

const progName = (p: SdaProgramme | undefined, code: string, lang: Lang) =>
  p ? `${p.code}. ${lang === 'si' ? p.nameSi : p.nameEn}` : code;

export function buildSdaSheets(report: SdaReport, t: T, lang: Lang): SheetData[] {
  const L = lang;
  const byCode = Object.fromEntries(report.programmes.items.map((p) => [p.code, p]));
  const dsById = Object.fromEntries(report.scope.dsDivisions.map((d) => [d.id, d]));
  const ds = (id: string) => dsLabel(dsById[id], L);
  const labels = { dsOffice: t('sda.entry.ds_office'), districtSecretariat: t('sda.entry.district_secretariat') };
  const months = Array.from({ length: 12 }, (_, i) => t(`sda.m.${i + 1}`));
  const p = report.pethikada;
  const sheets: SheetData[] = [];

  // 1. Summary
  const periodText = report.period.month ? `${report.period.year} / ${t(`sda.m.${report.period.month}`)}` : String(report.period.year);
  sheets.push({
    name: 'Summary',
    rows: [
      [t('sda.rep.title')],
      [t('sda.rep.period'), periodText],
      [t('sda.rep.scope'), report.scope.dsDivisions.map((d) => dsLabel(d, L)).join(', ')],
      [t('sda.rep.generated'), report.generatedAt],
      [],
      [t('sda.rep.sec_pethikada')],
      [t('sda.rep.kpi_schools'), p.schools.total],
      [t('sda.rep.kpi_students'), p.schools.totalStudents],
      [t('sda.rep.kpi_institutes'), p.institutes.total],
      [t('sda.rep.kpi_courses'), p.institutes.courses.total],
      [t('sda.pk.dropouts'), p.institutes.dropoutsTotal],
      [t('sda.pk.ind_lt50'), p.industries.lt50],
      [t('sda.pk.ind_50_100'), p.industries.b50100],
      [t('sda.pk.ind_100_500'), p.industries.b100500],
      [t('sda.pk.ind_gt500'), p.industries.gt500],
      [t('sda.pk.ind_none'), p.industries.divisionsWithNoIndustries],
      [t('sda.pk.no_institute'), p.coverage.noVocationalInstitute],
      [t('sda.pk.sec_population'), p.population.total],
      [t('sda.pk.sec_gn'), p.gnDivisions.declared],
      [],
      [t('sda.rep.sec_plan')],
      [t('sda.rep.kpi_planned_programmes'), report.plan.totals.programmes],
      [t('sda.rep.kpi_planned_beneficiaries'), report.plan.totals.beneficiaries],
      [],
      [t('sda.rep.sec_activities')],
      [t('sda.rep.kpi_activities'), report.activities.total],
      [t('sda.rep.kpi_beneficiaries'), report.activities.beneficiaries],
      [],
      [t('sda.rep.sec_upcoming')],
      [t('sda.rep.kpi_upcoming'), report.upcoming.planned],
      [t('sda.rep.kpi_cancelled'), report.upcoming.cancelled],
      [t('sda.rep.kpi_cancel_rate') + ' (%)', report.upcoming.cancellationRate],
    ].map((r) => r.map(safeCell)),
  });

  // 2. Division information (one row per DS profile)
  sheets.push({
    name: 'DS information',
    rows: [
      [t('sda.ds_division'), t('sda.pk.date_of_update'), t('sda.pk.no_institute'), t('sda.pk.ind_lt50'), t('sda.pk.ind_50_100'), t('sda.pk.ind_100_500'), t('sda.pk.ind_gt500'), t('sda.pk.ind_none'), t('sda.pk.sec_population'), t('sda.pk.sec_gn'), t('sda.pk.sec_self')],
      ...p.profileRows.map((r) => [
        ds(r.dsId), r.dataUpdatedOn ?? '', r.noVocationalInstitute ? t('sda.yes') : t('sda.no'),
        r.industriesLt50 ?? '', r.industries50100 ?? '', r.industries100500 ?? '', r.industriesGt500 ?? '',
        r.noIndustries ? t('sda.yes') : t('sda.no'), r.totalPopulation ?? '', r.gnDivisionCount ?? '',
        p.selfEmployment.find((x) => x.dsId === r.dsId)?.text ?? '',
      ]),
    ].map((r) => r.map(safeCell)),
  });

  // 3. Schools
  sheets.push({
    name: 'Schools',
    rows: [
      [t('sda.ds_division'), t('sda.pk.school_name'), t('sda.pk.school_type'), t('sda.pk.medium'), t('sda.pk.up_to_ol'), t('sda.pk.up_to_al'), t('sda.pk.al_streams'), t('sda.pk.art_subjects'), t('sda.pk.vocational_subjects'), ...[9, 10, 11, 12, 13].map((g) => `${t('sda.pk.grade')} ${g}`)],
      ...p.schoolRows.map((s: any) => [
        ds(s.dsId), s.name, t(`sda.type.${s.schoolType}`), t(`sda.medium.${s.medium}`),
        s.upToOl ? t('sda.yes') : t('sda.no'), s.upToAl ? t('sda.yes') : t('sda.no'),
        (s.alStreams || []).map((x: string) => t(`sda.stream.${x}`)).join(', '),
        s.alArtSubjects ?? '', s.alVocationalSubjects ?? '',
        s.studentsGrade9 ?? '', s.studentsGrade10 ?? '', s.studentsGrade11 ?? '', s.studentsGrade12 ?? '', s.studentsGrade13 ?? '',
      ]),
    ].map((r) => r.map(safeCell)),
  });

  // 4. Vocational institutes — one row per course (institute row repeated; one row if no courses)
  const instRows: Cell[][] = [];
  for (const i of p.instituteRows as any[]) {
    const base = [ds(i.dsId), i.name, t(`sda.type.${i.instituteType}`), i.tvecRegNo ?? '', t(`sda.medium.${i.medium}`), i.dropoutsLastYear ?? ''];
    if (!i.courses?.length) instRows.push([...base, '', '', '', '', '', '']);
    for (const c of i.courses || []) {
      instRows.push([
        ...base, c.name, c.qualification === 'nvq' ? t('sda.pk.nvq') : t('sda.pk.non_nvq'),
        t(`sda.medium.${c.language}`), c.duration ?? '', c.startDate ?? '', c.endDate ?? '',
      ]);
    }
  }
  sheets.push({
    name: 'Vocational institutes',
    rows: [
      [t('sda.ds_division'), t('sda.pk.institute_name'), t('sda.pk.school_type'), t('sda.pk.tvec_reg_no'), t('sda.pk.medium'), t('sda.pk.dropouts'), t('sda.pk.course_name'), t('sda.pk.qualification'), t('sda.pk.language'), t('sda.pk.duration'), t('sda.pk.start_date'), t('sda.pk.end_date')],
      ...instRows,
    ].map((r) => r.map(safeCell)),
  });

  // 5. Plan (programme × month: programmes / beneficiaries)
  const planProgs = report.programmes.items.filter((x) => x.inPlan);
  const planHeader: Cell[] = [t('sda.plan.programme')];
  months.forEach((m) => planHeader.push(`${m} — ${t('sda.plan.programmes')}`, `${m} — ${t('sda.plan.beneficiaries')}`));
  planHeader.push(`${t('sda.total')} — ${t('sda.plan.programmes')}`, `${t('sda.total')} — ${t('sda.plan.beneficiaries')}`);
  sheets.push({
    name: 'Monthly plan',
    rows: [
      planHeader,
      ...planProgs.map((prog) => {
        const row: Cell[] = [progName(prog, prog.code, L)];
        for (let m = 1; m <= 12; m++) {
          const c = report.plan.matrix[prog.code]?.[m];
          row.push(c?.programmes ?? 0, prog.hasTarget ? c?.beneficiaries ?? 0 : '');
        }
        const tot = report.plan.byProgramme[prog.code];
        row.push(tot?.programmes ?? 0, prog.hasTarget ? tot?.beneficiaries ?? 0 : '');
        return row;
      }),
    ].map((r) => r.map(safeCell)),
  });

  // 6. Activities
  const entryHeader = [t('sda.ds_division'), t('sda.date'), t('sda.time'), t('sda.entry.programme'), t('sda.entry.activity_text'), t('sda.entry.beneficiaries'), t('sda.entry.place'), t('sda.entry.remarks')];
  sheets.push({
    name: 'Activities',
    rows: [
      entryHeader,
      ...report.activities.rows.map((e) => [
        ds(e.dsId), e.entryDate, e.entryTime ?? '', progName(byCode[e.programmeCode], e.programmeCode, L),
        e.activityText ?? '', e.beneficiariesCount ?? '', entryPlaceText(e, byCode[e.programmeCode], labels), e.remarks ?? '',
      ]),
    ].map((r) => r.map(safeCell)),
  });

  // 7. Upcoming
  sheets.push({
    name: 'Upcoming programmes',
    rows: [
      [...entryHeader.slice(0, 5), t('sda.entry.target_beneficiaries'), t('sda.entry.place'), t('sda.up.status'), t('sda.up.cancel_reason'), t('sda.entry.remarks')],
      ...report.upcoming.rows.map((e) => [
        ds(e.dsId), e.entryDate, e.entryTime ?? '', progName(byCode[e.programmeCode], e.programmeCode, L), e.activityText ?? '',
        e.beneficiariesCount ?? '', entryPlaceText(e, byCode[e.programmeCode], labels),
        e.status === 'cancelled' ? t('sda.up.cancelled') : t('sda.up.planned'), e.cancellationReason ?? '', e.remarks ?? '',
      ]),
    ].map((r) => r.map(safeCell)),
  });

  // 8. Planned vs actual
  sheets.push({
    name: 'Plan vs actual',
    rows: [
      [t('sda.month'), t('sda.rep.planned_programmes'), t('sda.rep.actual_programmes'), t('sda.rep.planned_beneficiaries'), t('sda.rep.actual_beneficiaries')],
      ...report.achievement.map((a) => [months[a.month - 1], a.plannedProgrammes, a.actualProgrammes, a.plannedBeneficiaries, a.actualBeneficiaries]),
    ].map((r) => r.map(safeCell)),
  });

  return sheets;
}

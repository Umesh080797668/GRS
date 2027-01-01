/**
 * Pure aggregation helpers for the SDA report (no database access, unit-testable).
 * The service loads rows with Prisma and passes plain objects in here.
 */
import { SdaProgramme } from './sda-programmes.data';

export const MEDIUM_KEYS = [
  'sinhala',
  'tamil',
  'english',
  'sinhala_tamil',
  'tamil_english',
  'sinhala_english',
  'trilingual',
] as const;
export const SCHOOL_TYPE_KEYS = ['government', 'private', 'semi_government'] as const;
export const INSTITUTE_TYPE_KEYS = ['government', 'private', 'semi_government', 'ngo'] as const;
export const AL_STREAM_KEYS = ['art', 'mathematics', 'bio_science', 'commerce', 'et', 'bst', 'vocational'] as const;
export const LEAVE_CODES = ['11', '12', '13', '14'] as const;

export const ROW_CAP = 5000;

const zeroMap = (keys: readonly string[]): Record<string, number> =>
  Object.fromEntries(keys.map((k) => [k, 0]));

const n = (v: number | null | undefined) => v ?? 0;

// -----------------------------------------------------------------------------
// Inputs
// -----------------------------------------------------------------------------

export interface ProfileRow {
  dsId: string;
  dataUpdatedOn: string | null;
  noVocationalInstitute: boolean;
  industriesLt50: number | null;
  industries50100: number | null;
  industries100500: number | null;
  industriesGt500: number | null;
  noIndustries: boolean;
  selfEmploymentOpportunities: string | null;
  totalPopulation: number | null;
  gnDivisionCount: number | null;
}

export interface SchoolRow {
  id: string;
  dsId: string;
  schoolType: string;
  name: string;
  medium: string;
  upToOl: boolean;
  upToAl: boolean;
  alStreams: string[];
  alArtSubjects: string | null;
  alVocationalSubjects: string | null;
  studentsGrade9: number | null;
  studentsGrade10: number | null;
  studentsGrade11: number | null;
  studentsGrade12: number | null;
  studentsGrade13: number | null;
}

export interface CourseRow {
  name: string;
  qualification: string;
  language: string;
  duration: string | null;
  startDate: string | null;
  endDate: string | null;
}

export interface InstituteRow {
  id: string;
  dsId: string;
  instituteType: string;
  name: string;
  tvecRegNo: string | null;
  medium: string;
  dropoutsLastYear: number | null;
  courses: CourseRow[];
}

export interface PlanRow {
  month: number;
  programmeCode: string;
  programmesCount: number;
  beneficiaries: number | null;
}

export interface EntryRow {
  id: string;
  dsId: string;
  entryDate: string; // YYYY-MM-DD
  programmeCode: string;
  beneficiariesCount: number | null;
  gnName: string | null;
  gnNumber: string | null;
  schoolName: string | null;
  placeText: string | null;
  activityText: string | null;
  remarks: string | null;
  status: string;
  cancellationReason: string | null;
}

const monthOf = (isoDate: string) => Number(isoDate.slice(5, 7));

// -----------------------------------------------------------------------------
// Sampath Pethikada
// -----------------------------------------------------------------------------

export function aggregatePethikada(input: {
  dsIds: string[];
  profiles: ProfileRow[];
  schools: SchoolRow[];
  institutes: InstituteRow[];
  gnDivisionsInSystem: number;
}) {
  const { profiles, schools, institutes } = input;

  const schoolsByType = zeroMap(SCHOOL_TYPE_KEYS);
  const schoolsByMedium = zeroMap(MEDIUM_KEYS);
  const alStreams = zeroMap(AL_STREAM_KEYS);
  const studentsByGrade: Record<string, number> = { '9': 0, '10': 0, '11': 0, '12': 0, '13': 0 };
  let upToOl = 0;
  let upToAl = 0;
  for (const s of schools) {
    if (s.schoolType in schoolsByType) schoolsByType[s.schoolType] += 1;
    if (s.medium in schoolsByMedium) schoolsByMedium[s.medium] += 1;
    if (s.upToOl) upToOl += 1;
    if (s.upToAl) upToAl += 1;
    for (const st of s.alStreams) if (st in alStreams) alStreams[st] += 1;
    studentsByGrade['9'] += n(s.studentsGrade9);
    studentsByGrade['10'] += n(s.studentsGrade10);
    studentsByGrade['11'] += n(s.studentsGrade11);
    studentsByGrade['12'] += n(s.studentsGrade12);
    studentsByGrade['13'] += n(s.studentsGrade13);
  }
  const totalStudents = Object.values(studentsByGrade).reduce((a, b) => a + b, 0);

  const instByType = zeroMap(INSTITUTE_TYPE_KEYS);
  const instByMedium = zeroMap(MEDIUM_KEYS);
  const coursesByLanguage = zeroMap(['sinhala', 'tamil', 'english']);
  let nvq = 0;
  let nonNvq = 0;
  let courseTotal = 0;
  let dropouts = 0;
  for (const i of institutes) {
    if (i.instituteType in instByType) instByType[i.instituteType] += 1;
    if (i.medium in instByMedium) instByMedium[i.medium] += 1;
    dropouts += n(i.dropoutsLastYear);
    for (const c of i.courses) {
      courseTotal += 1;
      if (c.qualification === 'nvq') nvq += 1;
      else nonNvq += 1;
      if (c.language in coursesByLanguage) coursesByLanguage[c.language] += 1;
    }
  }

  const industries = { lt50: 0, b50100: 0, b100500: 0, gt500: 0 };
  let divisionsWithNoIndustries = 0;
  let divisionsWithNoInstitute = 0;
  let population = 0;
  let declaredGn = 0;
  const selfEmployment: Array<{ dsId: string; text: string }> = [];
  for (const p of profiles) {
    industries.lt50 += n(p.industriesLt50);
    industries.b50100 += n(p.industries50100);
    industries.b100500 += n(p.industries100500);
    industries.gt500 += n(p.industriesGt500);
    if (p.noIndustries) divisionsWithNoIndustries += 1;
    if (p.noVocationalInstitute) divisionsWithNoInstitute += 1;
    population += n(p.totalPopulation);
    declaredGn += n(p.gnDivisionCount);
    if (p.selfEmploymentOpportunities?.trim()) {
      selfEmployment.push({ dsId: p.dsId, text: p.selfEmploymentOpportunities.trim() });
    }
  }

  return {
    coverage: {
      dsTotal: input.dsIds.length,
      withProfile: profiles.length,
      noIndustries: divisionsWithNoIndustries,
      noVocationalInstitute: divisionsWithNoInstitute,
    },
    schools: {
      total: schools.length,
      byType: schoolsByType,
      byMedium: schoolsByMedium,
      upToOl,
      upToAl,
      alStreams,
      studentsByGrade,
      totalStudents,
    },
    institutes: {
      total: institutes.length,
      byType: instByType,
      byMedium: instByMedium,
      dropoutsTotal: dropouts,
      courses: { total: courseTotal, nvq, nonNvq, byLanguage: coursesByLanguage },
    },
    industries: {
      lt50: industries.lt50,
      b50100: industries.b50100,
      b100500: industries.b100500,
      gt500: industries.gt500,
      total: industries.lt50 + industries.b50100 + industries.b100500 + industries.gt500,
      divisionsWithNoIndustries,
    },
    population: { total: population },
    gnDivisions: { declared: declaredGn, inSystem: input.gnDivisionsInSystem },
    selfEmployment,
    schoolRows: schools.slice(0, ROW_CAP),
    instituteRows: institutes.slice(0, ROW_CAP),
    truncated: schools.length > ROW_CAP || institutes.length > ROW_CAP,
    profileRows: profiles,
  };
}

// -----------------------------------------------------------------------------
// Plan, activities, upcoming
// -----------------------------------------------------------------------------

export function aggregatePlan(cells: PlanRow[], programmes: SdaProgramme[]) {
  const byProgramme: Record<string, { programmes: number; beneficiaries: number }> = {};
  for (const p of programmes) byProgramme[p.code] = { programmes: 0, beneficiaries: 0 };
  const byMonth = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, programmes: 0, beneficiaries: 0 }));
  const matrix: Record<string, Record<number, { programmes: number; beneficiaries: number }>> = {};

  for (const c of cells) {
    if (!(c.programmeCode in byProgramme)) continue;
    byProgramme[c.programmeCode].programmes += c.programmesCount;
    byProgramme[c.programmeCode].beneficiaries += n(c.beneficiaries);
    const m = byMonth[c.month - 1];
    m.programmes += c.programmesCount;
    m.beneficiaries += n(c.beneficiaries);
    const row = (matrix[c.programmeCode] ??= {});
    const cell = (row[c.month] ??= { programmes: 0, beneficiaries: 0 });
    cell.programmes += c.programmesCount;
    cell.beneficiaries += n(c.beneficiaries);
  }
  const totals = byMonth.reduce(
    (a, m) => ({ programmes: a.programmes + m.programmes, beneficiaries: a.beneficiaries + m.beneficiaries }),
    { programmes: 0, beneficiaries: 0 },
  );
  return { byProgramme, byMonth, matrix, totals };
}

export function aggregateActivities(rows: EntryRow[], programmes: SdaProgramme[]) {
  const byProgramme: Record<string, { count: number; beneficiaries: number }> = {};
  for (const p of programmes) byProgramme[p.code] = { count: 0, beneficiaries: 0 };
  const byMonth = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, count: 0, beneficiaries: 0 }));
  const leaveDays = zeroMap(LEAVE_CODES);
  let beneficiaries = 0;

  for (const r of rows) {
    const b = n(r.beneficiariesCount);
    beneficiaries += b;
    if (r.programmeCode in byProgramme) {
      byProgramme[r.programmeCode].count += 1;
      byProgramme[r.programmeCode].beneficiaries += b;
    }
    const m = byMonth[monthOf(r.entryDate) - 1];
    m.beneficiaries += b;
    // Leave and holidays are counted as days off, not as programmes.
    if (r.programmeCode in leaveDays) leaveDays[r.programmeCode] += 1;
    else m.count += 1;
  }
  return {
    total: rows.length - Object.values(leaveDays).reduce((sum, days) => sum + days, 0),
    beneficiaries,
    byProgramme,
    byMonth,
    leaveDays,
    rows: rows.slice(0, ROW_CAP),
    truncated: rows.length > ROW_CAP,
  };
}

export function aggregateUpcoming(rows: EntryRow[], programmes: SdaProgramme[]) {
  const byProgramme: Record<string, { planned: number; cancelled: number }> = {};
  for (const p of programmes) byProgramme[p.code] = { planned: 0, cancelled: 0 };
  const byMonth = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, planned: 0, cancelled: 0 }));
  let planned = 0;
  let cancelled = 0;
  const cancellations: EntryRow[] = [];

  for (const r of rows) {
    const isCancelled = r.status === 'cancelled';
    if (isCancelled) {
      cancelled += 1;
      cancellations.push(r);
    } else {
      planned += 1;
    }
    const key = isCancelled ? 'cancelled' : 'planned';
    if (r.programmeCode in byProgramme) byProgramme[r.programmeCode][key] += 1;
    byMonth[monthOf(r.entryDate) - 1][key] += 1;
  }
  return {
    total: rows.length,
    planned,
    cancelled,
    cancellationRate: rows.length ? Math.round((cancelled / rows.length) * 1000) / 10 : 0,
    byProgramme,
    byMonth,
    cancellations: cancellations.slice(0, ROW_CAP),
    rows: rows.slice(0, ROW_CAP),
    truncated: rows.length > ROW_CAP,
  };
}

/** Planned (monthly plan) vs actual (activities) for plan programmes only. */
export function buildAchievement(
  plan: ReturnType<typeof aggregatePlan>,
  activities: EntryRow[],
  programmes: SdaProgramme[],
) {
  const planCodes = new Set(programmes.filter((p) => p.inPlan).map((p) => p.code));
  const actual = Array.from({ length: 12 }, () => ({ count: 0, beneficiaries: 0 }));
  for (const a of activities) {
    if (!planCodes.has(a.programmeCode)) continue;
    const m = actual[monthOf(a.entryDate) - 1];
    m.count += 1;
    m.beneficiaries += n(a.beneficiariesCount);
  }
  return plan.byMonth.map((m, i) => ({
    month: m.month,
    plannedProgrammes: m.programmes,
    actualProgrammes: actual[i].count,
    plannedBeneficiaries: m.beneficiaries,
    actualBeneficiaries: actual[i].beneficiaries,
  }));
}

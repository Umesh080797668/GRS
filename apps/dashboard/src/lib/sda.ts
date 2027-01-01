/** Shared types and helpers for the SDA (Level 3) modules. */

export type SdaPlaceType =
  | 'gn'
  | 'school_gn'
  | 'school'
  | 'ds_office'
  | 'district_secretariat'
  | 'free_text'
  | 'none';

export interface SdaProgrammeGroup {
  group: number;
  nameEn: string;
  nameSi: string;
}

export interface SdaProgramme {
  code: string;
  group: number;
  nameEn: string;
  nameSi: string;
  placeType: SdaPlaceType;
  hasTarget: boolean;
  hasBeneficiaries: boolean;
  requiresText: boolean;
  inPlan: boolean;
}

export interface SdaContext {
  officer: { fullName: string; userCode: string } | null;
  ds: { id: string; nameEn: string; nameSi: string; nameTa: string };
  district: { id: string; nameEn: string; nameSi: string; nameTa: string };
  gnDivisions: Array<{ id: string; gnNumber: string; gnName: string }>;
  schools: Array<{ id: string; name: string }>;
}

export interface SdaEntry {
  extra?: import('./api').SavedExtra;
  id: string;
  kind: 'activity' | 'upcoming';
  entryDate: string;
  programmeCode: string;
  beneficiariesCount: number | null;
  gnId: string | null;
  gn: { id: string; gnNumber: string; gnName: string } | null;
  schoolId: string | null;
  school: { id: string; name: string } | null;
  placeText: string | null;
  activityText: string | null;
  remarks: string | null;
  status: 'done' | 'planned' | 'cancelled';
  cancellationReason: string | null;
}

export interface SdaEntryInput {
  extra?: { formVersionId: string; answers: Record<string, unknown> };
  entryDate: string;
  programmeCode: string;
  beneficiariesCount?: number | null;
  gnId?: string | null;
  schoolId?: string | null;
  placeText?: string | null;
  activityText?: string | null;
  remarks?: string | null;
}

export interface SdaPlanCell {
  programmeCode: string;
  month: number;
  programmesCount: number;
  beneficiaries?: number | null;
  previousCount?: number;
  previousBeneficiaries?: number | null;
}

export const SDA_MEDIUMS = [
  'sinhala',
  'tamil',
  'english',
  'sinhala_tamil',
  'tamil_english',
  'sinhala_english',
  'trilingual',
] as const;
export const SDA_SCHOOL_TYPES = ['government', 'private', 'semi_government'] as const;
export const SDA_INSTITUTE_TYPES = ['government', 'private', 'semi_government', 'ngo'] as const;
export const SDA_AL_STREAMS = [
  'art',
  'mathematics',
  'bio_science',
  'commerce',
  'et',
  'bst',
  'vocational',
] as const;
export const SDA_GRADES = [9, 10, 11, 12, 13] as const;

/** The place portion of a programme entry needs an exact, typed place name. */
export function needsExactPlace(placeType: SdaPlaceType): boolean {
  return placeType === 'gn' || placeType === 'school_gn';
}

const PROGRAMME_TA: Record<string, string> = {
  '1.1': 'தொழிற்பயிற்சி வழிகாட்டல் — உளவியல் அளவீட்டுப் பரீட்சைகளுடன்',
  '1.2': 'தொழிற்பயிற்சி வழிகாட்டல் — உளவியல் அளவீட்டுப் பரீட்சைகள் இன்றி',
  '1.3': 'தொழிற்கல்வி நிறுவனங்களுக்கு ஆற்றுப்படுத்தல்',
  '2.1': 'RPL — விழிப்புணர்வு',
  '2.2': 'RPL — விண்ணப்பங்களைச் சமர்ப்பித்தல்',
  '3': 'அரச உத்தியோகத்தர்கள் / பெற்றோருக்கான விழிப்புணர்வு (அதிபர்கள், ஆசிரியர்கள், சமுர்த்தி உத்தியோகத்தர்கள் போன்றோர்)',
  '4.1': 'சா/த மாணவர் விழிப்புணர்வு — உளவியல் அளவீட்டுப் பரீட்சைகளுடன்',
  '4.2': 'சா/த மாணவர் விழிப்புணர்வு — உளவியல் அளவீட்டுப் பரீட்சைகள் இன்றி',
  '4.3': 'உ/த மாணவர் விழிப்புணர்வு — உளவியல் அளவீட்டுப் பரீட்சைகளுடன்',
  '4.4': 'உ/த மாணவர் விழிப்புணர்வு — உளவியல் அளவீட்டுப் பரீட்சைகள் இன்றி',
  '5.1': 'நிகழ்ச்சியை ஒழுங்கமைத்தலும் மாணவர்களுக்கு வழிகாட்டலும்',
  '5.2': 'மாணவர்களுக்குச் சான்றிதழ் வழங்குதல்',
  '6': 'DDC',
  '7': 'பிரதேச தினம்',
  '8': 'மாவட்டச் செயலக முன்னேற்ற மீளாய்வுக் கூட்டம்',
  '9': 'விசேட நிகழ்ச்சி (குறிப்பிடவும்)',
  '10': 'ஏனையவை (குறிப்பிடவும்)',
  '11': 'தனிப்பட்ட விடுமுறை',
  '12': 'வார இறுதி விடுமுறை',
  '13': 'பொது விடுமுறை',
  '14': 'விசேட விடுமுறை',
};

export function programmeLabel(p: SdaProgramme, lang: 'en' | 'si' | 'ta'): string {
  const name = lang === 'si' ? p.nameSi : lang === 'ta' ? PROGRAMME_TA[p.code] : p.nameEn;
  return `${p.code}. ${name || p.nameEn}`;
}

/** Client-side mirror of the server rules; returns a translation key or null when valid. */
export function validatePlace(
  programme: SdaProgramme | undefined,
  v: { gnId?: string | null; schoolId?: string | null; placeText?: string | null; activityText?: string | null },
): string | null {
  if (!programme) return 'sda.entry.required';
  if (programme.requiresText && !v.activityText?.trim()) return 'sda.entry.required';
  switch (programme.placeType) {
    case 'gn':
      if (!v.gnId) return 'sda.entry.required';
      break;
    case 'school':
      if (!v.schoolId) return 'sda.entry.required';
      break;
    case 'school_gn':
      if (!v.gnId && !v.schoolId) return 'sda.entry.required';
      break;
    case 'ds_office':
    case 'district_secretariat':
    case 'free_text':
    case 'none':
      break;
  }
  if (needsExactPlace(programme.placeType) && !v.placeText?.trim()) return 'sda.entry.required';
  return null;
}

export function currentMonthValue(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function todayValue(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// -----------------------------------------------------------------------------
// Report (GET /v1/sda-report) — shape produced by apps/api sda-report.service
// -----------------------------------------------------------------------------

export interface SdaReportDs {
  id: string;
  nameEn: string;
  nameSi: string;
  nameTa: string;
  district: { nameEn: string; nameSi: string; nameTa: string };
}

export interface SdaReportEntryRow {
  id: string;
  dsId: string;
  entryDate: string;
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

export interface SdaReport {
  generatedAt: string;
  period: { year: number; month: number | null };
  scope: { level: 'ds' | 'district' | 'national'; districtName: string | null; dsDivisions: SdaReportDs[] };
  programmes: { groups: SdaProgrammeGroup[]; items: SdaProgramme[] };
  pethikada: {
    coverage: { dsTotal: number; withProfile: number; noIndustries: number; noVocationalInstitute: number };
    schools: {
      total: number;
      byType: Record<string, number>;
      byMedium: Record<string, number>;
      upToOl: number;
      upToAl: number;
      alStreams: Record<string, number>;
      studentsByGrade: Record<string, number>;
      totalStudents: number;
    };
    institutes: {
      total: number;
      byType: Record<string, number>;
      byMedium: Record<string, number>;
      dropoutsTotal: number;
      courses: { total: number; nvq: number; nonNvq: number; byLanguage: Record<string, number> };
    };
    industries: { lt50: number; b50100: number; b100500: number; gt500: number; total: number; divisionsWithNoIndustries: number };
    population: { total: number };
    gnDivisions: { declared: number; inSystem: number };
    selfEmployment: Array<{ dsId: string; text: string }>;
    profileRows: Array<{
      dsId: string;
      dataUpdatedOn: string | null;
      noVocationalInstitute: boolean;
      industriesLt50: number | null;
      industries50100: number | null;
      industries100500: number | null;
      industriesGt500: number | null;
      noIndustries: boolean;
      totalPopulation: number | null;
      gnDivisionCount: number | null;
    }>;
    schoolRows: Array<any>;
    instituteRows: Array<any>;
    truncated: boolean;
  };
  plan: {
    byProgramme: Record<string, { programmes: number; beneficiaries: number }>;
    byMonth: Array<{ month: number; programmes: number; beneficiaries: number }>;
    matrix: Record<string, Record<string, { programmes: number; beneficiaries: number }>>;
    totals: { programmes: number; beneficiaries: number };
  };
  activities: {
    total: number;
    beneficiaries: number;
    byProgramme: Record<string, { count: number; beneficiaries: number }>;
    byMonth: Array<{ month: number; count: number; beneficiaries: number }>;
    leaveDays: Record<string, number>;
    rows: SdaReportEntryRow[];
    truncated: boolean;
  };
  upcoming: {
    total: number;
    planned: number;
    cancelled: number;
    cancellationRate: number;
    byProgramme: Record<string, { planned: number; cancelled: number }>;
    byMonth: Array<{ month: number; planned: number; cancelled: number }>;
    cancellations: SdaReportEntryRow[];
    rows: SdaReportEntryRow[];
    truncated: boolean;
  };
  achievement: Array<{
    month: number;
    plannedProgrammes: number;
    actualProgrammes: number;
    plannedBeneficiaries: number;
    actualBeneficiaries: number;
  }>;
}

export type Lang = 'en' | 'si' | 'ta';

export function dsLabel(ds: { nameEn: string; nameSi: string; nameTa: string } | undefined, lang: Lang): string {
  if (!ds) return '—';
  return (lang === 'si' ? ds.nameSi : lang === 'ta' ? ds.nameTa : ds.nameEn) || ds.nameEn;
}

/** Place text for an entry row as shown in tables / exports. */
export function entryPlaceText(
  e: Pick<SdaReportEntryRow, 'gnName' | 'gnNumber' | 'schoolName' | 'placeText'>,
  programme: SdaProgramme | undefined,
  labels: { dsOffice: string; districtSecretariat: string },
): string {
  if (programme?.placeType === 'ds_office') return labels.dsOffice;
  if (programme?.placeType === 'district_secretariat') return labels.districtSecretariat;
  if (programme?.placeType === 'none') return '';
  const parts: string[] = [];
  if (e.schoolName) parts.push(e.schoolName);
  if (e.gnName) parts.push(e.gnNumber ? `${e.gnName} (${e.gnNumber})` : e.gnName);
  const base = parts.join(' · ');
  return e.placeText ? (base ? `${base} — ${e.placeText}` : e.placeText) : base;
}
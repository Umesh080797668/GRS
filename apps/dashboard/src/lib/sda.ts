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
  id: string;
  kind: 'activity' | 'upcoming';
  entryDate: string;
  entryTime: string | null;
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
  entryDate: string;
  entryTime?: string | null;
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

export function programmeLabel(p: SdaProgramme, lang: 'en' | 'si' | 'ta'): string {
  return `${p.code}. ${lang === 'si' ? p.nameSi : p.nameEn}`;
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

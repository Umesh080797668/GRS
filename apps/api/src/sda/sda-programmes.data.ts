/**
 * SDA programme catalogue (Format 1 — monthly programme targets).
 *
 * This is the single source of truth for the programme list. The plan form, the
 * activity form and the upcoming-programmes form all read from it (the dashboard
 * fetches it from GET /v1/sda/programmes).
 *
 * Programmes 1-5 follow the paper plan form. Programmes 6-14 follow the
 * "Activities" list (6 DDC, 7 Divisional Day, 8 Progress meeting @ District
 * Secretariat, 9 Special Program, 10 Other, 11-14 leave / holidays).
 *
 * placeType controls what the activity / upcoming forms ask for:
 *   gn                  -> GN division + typed exact place (required)
 *   school_gn           -> school and/or GN division + typed exact place (required)
 *   school              -> school
 *   ds_office           -> the SDA's DS office (no selection)
 *   district_secretariat-> the District Secretariat (no selection)
 *   free_text           -> optional typed place, no selection
 *   none                -> no place (leave / holidays)
 *
 * Other per-programme flags:
 *   hasBeneficiaries -> false for leave / holidays (no beneficiary count asked)
 *   requiresText     -> the officer must type a description ("Special Program", "Other")
 *   inPlan           -> shown in the monthly plan grid (programmes 1-6 only)
 */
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
  /** false => plan form only records the number of programmes (no beneficiary target). */
  hasTarget: boolean;
  /** false => no beneficiary count is asked for this programme (leave / holidays). */
  hasBeneficiaries: boolean;
  /** true => a typed description is mandatory ("Special Program", "Other"). */
  requiresText: boolean;
  /** true => appears in the monthly plan grid. */
  inPlan: boolean;
}

export const SDA_PROGRAMME_GROUPS: SdaProgrammeGroup[] = [
  { group: 1, nameEn: 'School leavers (youth)', nameSi: 'පාසල් හැරගිය තරුණ තරුණියන්' },
  { group: 2, nameEn: 'RPL system', nameSi: 'RPL ක්‍රමය පිළිබඳ' },
  {
    group: 3,
    nameEn: 'Awareness for public officers / parents (principals, teachers, Samurdhi officers etc.)',
    nameSi: 'රාජ්‍ය නිලධාරීන් / දෙමාපියන් දැනුවත් කිරීම (විදුහල්පතිවරුන්, ගුරුවරුන්, සමෘද්ධි නිලධාරීන් වැනි)',
  },
  { group: 4, nameEn: 'For school children', nameSi: 'පාසල් දරුවන් සඳහා' },
  {
    group: 5,
    nameEn: 'Skills Vista special vocational guidance programme',
    nameSi: 'Skills Vista විශේෂ වෘත්තීය මාර්ගෝපදේශන වැඩසටහන',
  },
  { group: 6, nameEn: 'DDC', nameSi: 'DDC රැස්වීම' },
  { group: 7, nameEn: 'Divisional Day', nameSi: 'ප්‍රාදේශීය දිනය' },
  {
    group: 8,
    nameEn: 'Progress meeting @ District Secretariat',
    nameSi: 'දිස්ත්‍රික් ලේකම් කාර්යාලයේ ප්‍රගති සමාලෝචන රැස්වීම',
  },
  { group: 9, nameEn: 'Special programme (please specify)', nameSi: 'විශේෂ වැඩසටහන (සඳහන් කරන්න)' },
  { group: 10, nameEn: 'Other (please specify)', nameSi: 'වෙනත් (සඳහන් කරන්න)' },
  { group: 11, nameEn: 'Personal leave', nameSi: 'පුද්ගලික නිවාඩු' },
  { group: 12, nameEn: 'Weekend holiday', nameSi: 'සති අන්ත නිවාඩු' },
  { group: 13, nameEn: 'Public holiday', nameSi: 'රාජ්‍ය නිවාඩු' },
  { group: 14, nameEn: 'Special holiday', nameSi: 'විශේෂ නිවාඩු' },
];

export const SDA_PROGRAMMES: SdaProgramme[] = [
  {
    code: '1.1', group: 1, placeType: 'gn', hasTarget: true, hasBeneficiaries: true, requiresText: false, inPlan: true,
    nameEn: 'Vocational training guidance — with psychometric tests',
    nameSi: 'වෘත්තීය පුහුණුව ලබාදීම සඳහා මාර්ගෝපදේශනය - මනෝමිතික පරීක්ෂණ සහිතව',
  },
  {
    code: '1.2', group: 1, placeType: 'gn', hasTarget: true, hasBeneficiaries: true, requiresText: false, inPlan: true,
    nameEn: 'Vocational training guidance — without psychometric tests',
    nameSi: 'වෘත්තීය පුහුණුව ලබාදීම සඳහා මාර්ගෝපදේශනය - මනෝමිතික පරීක්ෂණ රහිතව',
  },
  {
    code: '1.3', group: 1, placeType: 'gn', hasTarget: true, hasBeneficiaries: true, requiresText: false, inPlan: true,
    nameEn: 'Referral to vocational education institutes',
    nameSi: 'වෘත්තීය අධ්‍යාපන ආයතන වෙත යොමු කිරීම',
  },
  {
    code: '2.1', group: 2, placeType: 'gn', hasTarget: true, hasBeneficiaries: true, requiresText: false, inPlan: true,
    nameEn: 'RPL — awareness', nameSi: 'RPL — දැනුවත් කිරීම',
  },
  {
    code: '2.2', group: 2, placeType: 'gn', hasTarget: true, hasBeneficiaries: true, requiresText: false, inPlan: true,
    nameEn: 'RPL — submitting applications', nameSi: 'RPL — අයදුම්පත් යොමු කිරීම',
  },
  {
    code: '3', group: 3, placeType: 'school_gn', hasTarget: true, hasBeneficiaries: true, requiresText: false, inPlan: true,
    nameEn: 'Awareness for public officers / parents (principals, teachers, Samurdhi officers etc.)',
    nameSi: 'රාජ්‍ය නිලධාරීන් / දෙමාපියන් දැනුවත් කිරීම (විදුහල්පතිවරුන්, ගුරුවරුන්, සමෘද්ධි නිලධාරීන් වැනි)',
  },
  {
    code: '4.1', group: 4, placeType: 'school', hasTarget: true, hasBeneficiaries: true, requiresText: false, inPlan: true,
    nameEn: 'O/L students awareness — with psychometric tests',
    nameSi: 'අ.පො.ස. සා/පෙළ සිසුන් දැනුවත් කිරීම - මනෝමිතික පරීක්ෂණ සහිතව',
  },
  {
    code: '4.2', group: 4, placeType: 'school', hasTarget: true, hasBeneficiaries: true, requiresText: false, inPlan: true,
    nameEn: 'O/L students awareness — without psychometric tests',
    nameSi: 'අ.පො.ස. සා/පෙළ සිසුන් දැනුවත් කිරීම - මනෝමිතික පරීක්ෂණ රහිතව',
  },
  {
    code: '4.3', group: 4, placeType: 'school', hasTarget: true, hasBeneficiaries: true, requiresText: false, inPlan: true,
    nameEn: 'A/L students awareness — with psychometric tests',
    nameSi: 'අ.පො.ස. උ/පෙළ සිසුන් දැනුවත් කිරීම - මනෝමිතික පරීක්ෂණ සහිතව',
  },
  {
    code: '4.4', group: 4, placeType: 'school', hasTarget: true, hasBeneficiaries: true, requiresText: false, inPlan: true,
    nameEn: 'A/L students awareness — without psychometric tests',
    nameSi: 'අ.පො.ස. උ/පෙළ සිසුන් දැනුවත් කිරීම - මනෝමිතික පරීක්ෂණ රහිතව',
  },
  {
    code: '5.1', group: 5, placeType: 'school', hasTarget: true, hasBeneficiaries: true, requiresText: false, inPlan: true,
    nameEn: 'Organising the programme and guidance for students',
    nameSi: 'වැඩසටහන් සංවිධානය හා සිසුන් සඳහා මාර්ගෝපදේශනය ලබාදීම',
  },
  {
    code: '5.2', group: 5, placeType: 'school', hasTarget: true, hasBeneficiaries: true, requiresText: false, inPlan: true,
    nameEn: 'Awarding certificates to students',
    nameSi: 'සිසුන් සඳහා සහතික පත්‍ර ලබාදීම',
  },
  {
    code: '6', group: 6, placeType: 'ds_office', hasTarget: false, hasBeneficiaries: true, requiresText: false, inPlan: true,
    nameEn: 'DDC', nameSi: 'DDC රැස්වීම',
  },
  {
    code: '7', group: 7, placeType: 'free_text', hasTarget: false, hasBeneficiaries: true, requiresText: false, inPlan: false,
    nameEn: 'Divisional Day', nameSi: 'ප්‍රාදේශීය දිනය',
  },
  {
    code: '8', group: 8, placeType: 'district_secretariat', hasTarget: false, hasBeneficiaries: true, requiresText: false, inPlan: false,
    nameEn: 'Progress meeting @ District Secretariat',
    nameSi: 'දිස්ත්‍රික් ලේකම් කාර්යාලයේ ප්‍රගති සමාලෝචන රැස්වීම',
  },
  {
    code: '9', group: 9, placeType: 'free_text', hasTarget: false, hasBeneficiaries: true, requiresText: true, inPlan: false,
    nameEn: 'Special programme (please specify)', nameSi: 'විශේෂ වැඩසටහන (සඳහන් කරන්න)',
  },
  {
    code: '10', group: 10, placeType: 'free_text', hasTarget: false, hasBeneficiaries: true, requiresText: true, inPlan: false,
    nameEn: 'Other (please specify)', nameSi: 'වෙනත් (සඳහන් කරන්න)',
  },
  {
    code: '11', group: 11, placeType: 'none', hasTarget: false, hasBeneficiaries: false, requiresText: false, inPlan: false,
    nameEn: 'Personal leave', nameSi: 'පුද්ගලික නිවාඩු',
  },
  {
    code: '12', group: 12, placeType: 'none', hasTarget: false, hasBeneficiaries: false, requiresText: false, inPlan: false,
    nameEn: 'Weekend holiday', nameSi: 'සති අන්ත නිවාඩු',
  },
  {
    code: '13', group: 13, placeType: 'none', hasTarget: false, hasBeneficiaries: false, requiresText: false, inPlan: false,
    nameEn: 'Public holiday', nameSi: 'රාජ්‍ය නිවාඩු',
  },
  {
    code: '14', group: 14, placeType: 'none', hasTarget: false, hasBeneficiaries: false, requiresText: false, inPlan: false,
    nameEn: 'Special holiday', nameSi: 'විශේෂ නිවාඩු',
  },
];

export const SDA_PROGRAMME_BY_CODE: Record<string, SdaProgramme> =
  Object.fromEntries(SDA_PROGRAMMES.map((p) => [p.code, p]));

/** Places that need the officer to type the exact place name after selecting. */
export function requiresExactPlace(placeType: SdaPlaceType): boolean {
  return placeType === 'gn' || placeType === 'school_gn';
}

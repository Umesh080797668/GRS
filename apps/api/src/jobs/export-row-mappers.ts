/**
 * Pure row mappers for the client and duplicate exports (no I/O). Extracted from ExportJobService.
 */
import {
  LookupTranslationMap,
  ReportLanguage,
  formatBooleanLabel,
  formatColomboTimestamp,
  formatDuplicateStatusLabel,
  formatDuplicateTierLabel,
  formatGenderLabel,
  formatInfoProvidedByLabel,
  sanitizeSpreadsheetCell,
} from './export-formatters';
import { translateOrRaw } from './export-job.utils';

export function mapClientRow(
  client: any,
  household: any,
  gn: any,
  ds: any,
  district: any,
  team: any,
  lookupMap: LookupTranslationMap,
  lang: ReportLanguage,
): Record<string, any> {
  const districtName = district
    ? lang === 'si'
      ? district.nameSi || district.nameEn
      : lang === 'ta'
        ? district.nameTa || district.nameEn
        : district.nameEn
    : '';
  const dsName = ds
    ? lang === 'si'
      ? ds.nameSi || ds.nameEn
      : lang === 'ta'
        ? ds.nameTa || ds.nameEn
        : ds.nameEn
    : '';

  const raw: Record<string, any> = {
    district_name: sanitizeSpreadsheetCell(districtName),
    ds_name: sanitizeSpreadsheetCell(dsName),
    sdo_name: sanitizeSpreadsheetCell(ds?.sdoName || ''),
    gn_number: sanitizeSpreadsheetCell(gn?.gnNumber || ''),
    gn_name: sanitizeSpreadsheetCell(gn?.gnName || ''),
    secretary_name: sanitizeSpreadsheetCell(gn?.secretaryName || ''),
    secretary_contact: sanitizeSpreadsheetCell(gn?.secretaryContact || ''),
    secretary_email: sanitizeSpreadsheetCell(gn?.secretaryEmail || ''),
    serial_no: household?.serialNo ?? '',
    house_no: sanitizeSpreadsheetCell(household?.houseNo || ''),
    house_leader_name: sanitizeSpreadsheetCell(
      household?.houseLeaderName || '',
    ),
    address: sanitizeSpreadsheetCell(household?.address || ''),
    village_name: sanitizeSpreadsheetCell(household?.villageName || ''),
    is_epf: formatBooleanLabel(household?.isEpf, lang),
    is_etf: formatBooleanLabel(household?.isEtf, lang),
    is_aswesuma: formatBooleanLabel(household?.isAswesuma, lang),
    is_samurdhi: formatBooleanLabel(household?.isSamurdhi, lang),
    is_non_beneficiary: formatBooleanLabel(household?.isNonBeneficiary, lang),
    has_special_needs: formatBooleanLabel(household?.hasSpecialNeeds, lang),
    target_female: household?.targetFemale ?? 0,
    target_male: household?.targetMale ?? 0,
    age_group_min: household?.ageGroupMin ?? '',
    age_group_max: household?.ageGroupMax ?? '',
    lang_sinhala: formatBooleanLabel(household?.langSinhala, lang),
    lang_tamil: formatBooleanLabel(household?.langTamil, lang),
    lang_english: formatBooleanLabel(household?.langEnglish, lang),
    team_no: team?.teamNo ?? household?.team?.teamNo ?? '',

    client_name: sanitizeSpreadsheetCell(client.name || ''),
    client_age: client.age ?? '',
    client_gender: sanitizeSpreadsheetCell(
      formatGenderLabel(client.gender, lang),
    ),
    client_address: sanitizeSpreadsheetCell(client.address || ''),
    phone_raw: sanitizeSpreadsheetCell(client.phoneRaw || ''),
    phone_e164: sanitizeSpreadsheetCell(client.phoneE164 || ''),
    whatsapp_raw: sanitizeSpreadsheetCell(client.whatsappRaw || ''),
    whatsapp_e164: sanitizeSpreadsheetCell(client.whatsappE164 || ''),
    highest_education: sanitizeSpreadsheetCell(
      lookupMap
        ? translateOrRaw(lookupMap, 'education', client.highestEducation, lang)
        : client.highestEducation || '',
    ),
    highest_vocational: sanitizeSpreadsheetCell(
      translateOrRaw(
        lookupMap,
        'vocational_qualification',
        client.highestVocational,
        lang,
      ),
    ),
    interested_vocational_stream: sanitizeSpreadsheetCell(
      translateOrRaw(
        lookupMap,
        'vocational_stream',
        client.interestedVocationalStream,
        lang,
      ),
    ),
    interested_job: sanitizeSpreadsheetCell(
      translateOrRaw(lookupMap, 'job', client.interestedJob, lang),
    ),
    client_is_epf: formatBooleanLabel(client.isEpf, lang),
    client_is_etf: formatBooleanLabel(client.isEtf, lang),
    client_is_aswesuma: formatBooleanLabel(client.isAswesuma, lang),
    client_is_samurdhi: formatBooleanLabel(client.isSamurdhi, lang),
    client_has_special_needs: formatBooleanLabel(client.hasSpecialNeeds, lang),
    future_hopes: sanitizeSpreadsheetCell(
      Array.isArray(client.futureHopes)
        ? client.futureHopes
          .map((code: string) =>
            translateOrRaw(lookupMap, 'future_hope', code, lang),
          )
          .filter(Boolean)
          .join(', ')
        : '',
    ),
    info_provided_by: sanitizeSpreadsheetCell(
      lookupMap?.get('info_provided_by')?.has(client.infoProvidedBy)
        ? translateOrRaw(
          lookupMap,
          'info_provided_by',
          client.infoProvidedBy,
          lang,
        )
        : formatInfoProvidedByLabel(client.infoProvidedBy, lang),
    ),
    info_provided_by_other: sanitizeSpreadsheetCell(
      client.infoProvidedByOther || '',
    ),
    consent_given: formatBooleanLabel(client.consentGiven, lang),
  };

  return raw;
}

export function mapDuplicateRow(
  item: any,
  lang: ReportLanguage,
): Record<string, any> {
  const factors = Array.isArray(item.reasons?.factors)
    ? item.reasons.factors
      .map((f: any) => (typeof f === 'string' ? f : f?.key || f?.label || ''))
      .filter(Boolean)
      .join(', ')
    : '';
  const gnA = item.clientARecord?.household?.gn
    ? `${item.clientARecord.household.gn.gnNumber} - ${item.clientARecord.household.gn.gnName}`
    : '';
  const gnB = item.clientBRecord?.household?.gn
    ? `${item.clientBRecord.household.gn.gnNumber} - ${item.clientBRecord.household.gn.gnName}`
    : '';

  return {
    candidate_id: sanitizeSpreadsheetCell(item.id),
    score: item.score,
    classification: sanitizeSpreadsheetCell(
      formatDuplicateTierLabel(item.score, lang),
    ),
    status: sanitizeSpreadsheetCell(
      formatDuplicateStatusLabel(item.status, lang),
    ),
    reasons: sanitizeSpreadsheetCell(factors),
    client_a_id: sanitizeSpreadsheetCell(item.clientA),
    client_a_name: sanitizeSpreadsheetCell(item.clientARecord?.name || ''),
    client_a_age: item.clientARecord?.age ?? '',
    client_a_gender: sanitizeSpreadsheetCell(
      formatGenderLabel(item.clientARecord?.gender, lang),
    ),
    client_a_phone: sanitizeSpreadsheetCell(
      item.clientARecord?.phoneE164 || '',
    ),
    client_a_gn: sanitizeSpreadsheetCell(gnA),
    client_a_house_no: sanitizeSpreadsheetCell(
      item.clientARecord?.household?.houseNo || '',
    ),
    client_b_id: sanitizeSpreadsheetCell(item.clientB),
    client_b_name: sanitizeSpreadsheetCell(item.clientBRecord?.name || ''),
    client_b_age: item.clientBRecord?.age ?? '',
    client_b_gender: sanitizeSpreadsheetCell(
      formatGenderLabel(item.clientBRecord?.gender, lang),
    ),
    client_b_phone: sanitizeSpreadsheetCell(
      item.clientBRecord?.phoneE164 || '',
    ),
    client_b_gn: sanitizeSpreadsheetCell(gnB),
    client_b_house_no: sanitizeSpreadsheetCell(
      item.clientBRecord?.household?.houseNo || '',
    ),
    reviewed_by: sanitizeSpreadsheetCell(item.reviewer?.userCode || ''),
    reviewed_at: formatColomboTimestamp(item.reviewedAt),
    created_at: formatColomboTimestamp(item.createdAt),
  };
}

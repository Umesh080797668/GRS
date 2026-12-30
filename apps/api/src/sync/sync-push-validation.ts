/**
 * Per-record validation and normalisation for POST /v1/sync/push (Build Plan §8.3 step 1).
 * Pure: no I/O. Extracted from SyncService.pushRecords so every rejection code can be unit-tested directly.
 */
import { GrsValidators } from '../common/validators/grs-validators';
import { normalizeDuplicateName } from '../duplicates/duplicate-scoring';
import type {
  SyncRecordPayloadDto,
  SyncRecordResultItem,
} from './dto/sync-push.dto';
import { computeClientContentHash } from './sync-content-hash';
import type { NormalizedClientRecord } from './sync-push.types';

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_INFO_PROVIDED_BY = new Set([
  'self',
  'mother',
  'father',
  'sister',
  'other',
]);

export interface PushValidationContext {
  /** Active lookup codes by category (education, job, ...). */
  activeLookups: Map<string, Set<string>>;
  /** Retired codes by `category:code`, with when each was retired. */
  retiredLookups?: Map<string, Date>;
  /** Consent version currently required by app settings. */
  currentConsentVersion: string;
}

export type PushRecordValidation =
  { rejected: SyncRecordResultItem } | { normalized: NormalizedClientRecord };

function reject(
  id: string,
  code: string,
  message: string,
): { rejected: SyncRecordResultItem } {
  return { rejected: { id, status: 'rejected', code, message } };
}

/** True for the current version, or a lower number with the same prefix (consent.v1 < consent.v2). */
function isKnownConsentVersion(version: string, current: string): boolean {
  if (version === current) return true;
  const a = /^(.*?)(\d+)$/.exec(version);
  const b = /^(.*?)(\d+)$/.exec(current);
  return !!a && !!b && a[1] === b[1] && Number(a[2]) >= 1 && Number(a[2]) < Number(b[2]);
}

export function validatePushRecord(
  record: SyncRecordPayloadDto,
  ctx: PushValidationContext,
): PushRecordValidation {
  const data = record.data || {};
  const householdId = data.household_id || data.householdId;
  if (!householdId || !UUID_REGEX.test(householdId)) {
    return {
      rejected: {
        id: record.id,
        status: 'rejected',
        code: 'INVALID_HOUSEHOLD_ID',
        message: 'Household ID must be a valid UUID',
      },
    };
  }

  // A wrongly typed field must reject this record only, not crash the whole batch.
  if (data.name != null && typeof data.name !== 'string') {
    return reject(record.id, 'INVALID_NAME', 'Name must be text');
  }
  if (data.gender != null && typeof data.gender !== 'string') {
    return reject(record.id, 'INVALID_GENDER', 'Gender must be text');
  }
  const address = data.address ? String(data.address) : null;
  const rawOther = data.info_provided_by_other || data.infoProvidedByOther;
  const infoOther = rawOther ? String(rawOther) : null;
  // The column is VARCHAR(255); a longer value would fail the bulk insert.
  if (infoOther && infoOther.length > 255) {
    return reject(
      record.id,
      'INVALID_INFO_PROVIDED_BY',
      'Information provider detail must be at most 255 characters',
    );
  }

  // Name validation
  const nameRes = GrsValidators.validateName(data.name);
  if (!nameRes.isValid) {
    return {
      rejected: {
        id: record.id,
        status: 'rejected',
        code: 'INVALID_NAME',
        message: `Name validation failed: ${nameRes.error}`,
      },
    };
  }

  // Age validation
  const ageRes = GrsValidators.validateClientAge(data.age);
  if (!ageRes.isValid) {
    return {
      rejected: {
        id: record.id,
        status: 'rejected',
        code: 'INVALID_AGE',
        message: `Age validation failed: ${ageRes.error}`,
      },
    };
  }

  // Gender validation
  const genderRes = GrsValidators.validateGender(data.gender);
  if (!genderRes.isValid) {
    return {
      rejected: {
        id: record.id,
        status: 'rejected',
        code: 'INVALID_GENDER',
        message: `Gender validation failed: ${genderRes.error}`,
      },
    };
  }

  // Consent validation (Invariant B2)
  const consentGiven =
    data.consent_given === true || data.consentGiven === true;
  if (!consentGiven) {
    return {
      rejected: {
        id: record.id,
        status: 'rejected',
        code: 'CONSENT_REQUIRED',
        message: 'Informed consent is mandatory before recording data',
      },
    };
  }

  const consentVersion = data.consent_version || data.consentVersion;
  if (!consentVersion || String(consentVersion).trim().length === 0) {
    return {
      rejected: {
        id: record.id,
        status: 'rejected',
        code: 'CONSENT_REQUIRED',
        message: 'Consent version is required',
      },
    };
  }

  // Records collected offline under an earlier consent version stay valid; unknown versions do not.
  if (!isKnownConsentVersion(String(consentVersion), ctx.currentConsentVersion)) {
    return {
      rejected: {
        id: record.id,
        status: 'rejected',
        code: 'CONSENT_REQUIRED',
        message: `Unknown consent version (current is ${ctx.currentConsentVersion})`,
      },
    };
  }

  // Phone normalization (if provided)
  let phoneE164: string | null = null;
  const phoneRaw = data.phone_raw || data.phoneRaw || null;
  if (phoneRaw && String(phoneRaw).trim().length > 0) {
    const pRes = GrsValidators.normalizePhone(String(phoneRaw));
    if (pRes.isValid) {
      phoneE164 = pRes.value!;
    } else {
      return {
        rejected: {
          id: record.id,
          status: 'rejected',
          code: 'INVALID_PHONE',
          message: `Phone validation failed: ${pRes.error}`,
        },
      };
    }
  }

  // WhatsApp normalization (if provided)
  let whatsappE164: string | null = null;
  const whatsappRaw = data.whatsapp_raw || data.whatsappRaw || null;
  if (whatsappRaw && String(whatsappRaw).trim().length > 0) {
    const wRes = GrsValidators.normalizeWhatsApp(String(whatsappRaw));
    if (wRes.isValid) {
      whatsappE164 = wRes.value!;
    } else {
      return {
        rejected: {
          id: record.id,
          status: 'rejected',
          code: 'INVALID_WHATSAPP',
          message: `WhatsApp validation failed: ${wRes.error}`,
        },
      };
    }
  }

  // Future hopes validation
  const rawHopes = data.future_hopes || data.futureHopes;
  let parsedHopesArray = Array.isArray(rawHopes) ? rawHopes : [];
  if (typeof rawHopes === 'string' && rawHopes.startsWith('[')) {
    try {
      parsedHopesArray = JSON.parse(rawHopes);
    } catch {
      return reject(
        record.id,
        'INVALID_FUTURE_HOPES',
        'Future hopes is not valid JSON',
      );
    }
  }
  const hopesRes = GrsValidators.validateFutureHopes(parsedHopesArray);
  if (!hopesRes.isValid) {
    return {
      rejected: {
        id: record.id,
        status: 'rejected',
        code: 'INVALID_FUTURE_HOPES',
        message: `Future hopes validation failed: ${hopesRes.error}`,
      },
    };
  }

  // Information provided by validation
  const rawInfoBy = String(
    data.info_provided_by || data.infoProvidedBy || 'self',
  ).toLowerCase();
  if (!VALID_INFO_PROVIDED_BY.has(rawInfoBy)) {
    return {
      rejected: {
        id: record.id,
        status: 'rejected',
        code: 'INVALID_INFO_PROVIDED_BY',
        message: `Information provided by must be one of: self, mother, father, sister, other`,
      },
    };
  }

  // A code is valid if it is active, or was still active when the record was collected.
  const collectedAt = new Date(data.consent_at || data.consentAt || Date.now());
  const isAllowed = (category: string, code: string) => {
    if (ctx.activeLookups.get(category)?.has(code)) return true;
    const retiredAt = ctx.retiredLookups?.get(`${category}:${code}`);
    return !!retiredAt && collectedAt < retiredAt;
  };

  // Validate lookup codes
  const highestEdu =
    data.highest_education || data.highestEducation || data.education;
  if (highestEdu && !isAllowed('education', highestEdu)) {
    return {
      rejected: {
        id: record.id,
        status: 'rejected',
        code: 'INVALID_LOOKUP',
        message: `Invalid or inactive highest education code: ${highestEdu}`,
      },
    };
  }

  const highestVoc =
    data.highest_vocational ||
    data.highestVocational ||
    data.vocational ||
    data.highest_vocational_qualification ||
    data.highestVocationalQualification;
  if (
    highestVoc &&
    !isAllowed('vocational_qualification', highestVoc)
  ) {
    return {
      rejected: {
        id: record.id,
        status: 'rejected',
        code: 'INVALID_LOOKUP',
        message: `Invalid or inactive highest vocational qualification code: ${highestVoc}`,
      },
    };
  }

  const stream =
    data.interested_vocational_stream ||
    data.interestedVocationalStream ||
    data.vocational_stream ||
    data.vocationalStream;
  if (stream && !isAllowed('vocational_stream', stream)) {
    return {
      rejected: {
        id: record.id,
        status: 'rejected',
        code: 'INVALID_LOOKUP',
        message: `Invalid or inactive interested vocational stream code: ${stream}`,
      },
    };
  }

  const job = data.interested_job || data.interestedJob || data.job;
  if (job && !isAllowed('job', job)) {
    return {
      rejected: {
        id: record.id,
        status: 'rejected',
        code: 'INVALID_LOOKUP',
        message: `Invalid or inactive interested job code: ${job}`,
      },
    };
  }

  const nameNorm = normalizeDuplicateName(nameRes.value);
  const consentAt =
    data.consent_at || data.consentAt
      ? new Date(data.consent_at || data.consentAt)
      : new Date();
  const clientUpdatedAt =
    record.client_updated_at || data.client_updated_at || data.clientUpdatedAt
      ? new Date(
        record.client_updated_at ||
        data.client_updated_at ||
        data.clientUpdatedAt,
      )
      : new Date();
  if (
    Number.isNaN(consentAt.getTime()) ||
    Number.isNaN(clientUpdatedAt.getTime())
  ) {
    return reject(record.id, 'INVALID_TIMESTAMP', 'Invalid date or time');
  }

  const normalized = {
    householdId,
    name: nameRes.value!,
    nameNorm,
    age: ageRes.value!,
    gender: genderRes.value!,
    address: address?.trim() || null,
    phoneRaw: phoneRaw ? String(phoneRaw).trim() : null,
    phoneE164,
    whatsappRaw: whatsappRaw ? String(whatsappRaw).trim() : null,
    whatsappE164,
    highestEducation:
      data.highest_education || data.highestEducation || data.education || null,
    highestVocational:
      data.highest_vocational ||
      data.highestVocational ||
      data.vocational ||
      data.highest_vocational_qualification ||
      data.highestVocationalQualification ||
      null,
    interestedVocationalStream:
      data.interested_vocational_stream ||
      data.interestedVocationalStream ||
      data.vocational_stream ||
      data.vocationalStream ||
      null,
    interestedJob:
      data.interested_job || data.interestedJob || data.job || null,
    isEpf: !!(data.is_epf ?? data.isEpf),
    isEtf: !!(data.is_etf ?? data.isEtf),
    isAswesuma: !!(data.is_aswesuma ?? data.isAswesuma),
    isSamurdhi: !!(data.is_samurdhi ?? data.isSamurdhi),
    hasSpecialNeeds: !!(data.has_special_needs ?? data.hasSpecialNeeds),
    futureHopes: hopesRes.value!,
    infoProvidedBy: rawInfoBy,
    infoProvidedByOther: infoOther,
    consentGiven: true,
    consentAt,
    consentVersion,
    clientUpdatedAt,
    contentHash: computeClientContentHash({
      householdId,
      name: nameRes.value!,
      age: ageRes.value!,
      gender: genderRes.value!,
      address,
      phoneE164,
      whatsappE164,
      highestEducation:
        data.highest_education || data.highestEducation || data.education,
      highestVocational:
        data.highest_vocational ||
        data.highestVocational ||
        data.vocational ||
        data.highest_vocational_qualification ||
        data.highestVocationalQualification,
      interestedVocationalStream:
        data.interested_vocational_stream ||
        data.interestedVocationalStream ||
        data.vocational_stream ||
        data.vocationalStream,
      interestedJob: data.interested_job || data.interestedJob || data.job,
      isEpf: !!(data.is_epf ?? data.isEpf),
      isEtf: !!(data.is_etf ?? data.isEtf),
      isAswesuma: !!(data.is_aswesuma ?? data.isAswesuma),
      isSamurdhi: !!(data.is_samurdhi ?? data.isSamurdhi),
      hasSpecialNeeds: !!(data.has_special_needs ?? data.hasSpecialNeeds),
      futureHopes: hopesRes.value!,
      infoProvidedBy: rawInfoBy,
      infoProvidedByOther: infoOther,
      consentGiven: true,
    }),
  };

  return { normalized };
}

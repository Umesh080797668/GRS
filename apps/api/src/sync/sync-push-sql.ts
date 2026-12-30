/**
 * Builds the single bulk INSERT ... ON CONFLICT DO UPDATE statement used by POST /v1/sync/push.
 * Pure: returns SQL text and positional parameters. Extracted from SyncService.pushRecords so the
 * placeholder/parameter alignment (the easiest thing to break) can be unit-tested without a database.
 */
import type {
  NormalizedClientRecord,
  UpsertCandidate,
} from './sync-push.types';

/** Phone fields as stored: plaintext or ciphertext, plus the blind indexes and last-4 used for search and display. */
const MAX_OFFLINE_DAYS = 180;

/**
 * When the record was taken on the phone, not when it was uploaded: the earlier of the
 * consent and last-edit times. A time in the future or implausibly old means a wrong
 * phone clock, so the server time is used instead.
 */
export function collectionTime(now: Date, consentAt: Date, updatedAt: Date): Date {
  const taken = Math.min(consentAt.getTime(), updatedAt.getTime());
  const oldest = now.getTime() - MAX_OFFLINE_DAYS * 24 * 60 * 60 * 1000;
  return taken >= oldest && taken < now.getTime() ? new Date(taken) : now;
}

export interface SealedPhones {
  phoneRaw: string | null;
  phoneE164: string | null;
  whatsappRaw: string | null;
  whatsappE164: string | null;
  phoneE164Bidx?: string | null;
  whatsappE164Bidx?: string | null;
  phoneLast4?: string | null;
}

export interface BulkUpsertContext {
  /** Seals a record's phone numbers for storage (field encryption when enabled; identity otherwise). */
  sealPhones: (norm: NormalizedClientRecord) => SealedPhones;
  userId: string;
  deviceId: string;
  appVersion: string;
  schemaVersion: number | undefined;
  now: Date;
}

export function buildBulkUpsertStatement(
  toUpsert: UpsertCandidate[],
  ctx: BulkUpsertContext,
): { sql: string; params: unknown[] } {
  const now = ctx.now;
  const valuePlaceholders: string[] = [];
  const queryParams: unknown[] = [];
  let pIdx = 1;

  for (const u of toUpsert) {
    const norm = u.norm;
    // Phone numbers: blind indexes + last-4 always, ciphertext when encryption is on.
    const sealed = ctx.sealPhones(norm);
    valuePlaceholders.push(`(
      $${pIdx++}::uuid,
      $${pIdx++}::uuid,
      $${pIdx++}::uuid,
      $${pIdx++}::uuid,
      $${pIdx++}::uuid,
      ${u.teamId ? `$${pIdx++}::uuid` : `NULL::uuid`},
      $${pIdx++},
      $${pIdx++},
      $${pIdx++}::integer,
      $${pIdx++}::"gender",
      $${pIdx++},
      $${pIdx++},
      $${pIdx++},
      $${pIdx++},
      $${pIdx++},
      $${pIdx++},
      $${pIdx++},
      $${pIdx++},
      $${pIdx++},
      $${pIdx++}::boolean,
      $${pIdx++}::boolean,
      $${pIdx++}::boolean,
      $${pIdx++}::boolean,
      $${pIdx++}::boolean,
      $${pIdx++}::text[],
      $${pIdx++}::"info_provided_by",
      $${pIdx++},
      $${pIdx++}::boolean,
      $${pIdx++}::timestamptz,
      $${pIdx++},
      $${pIdx++}::uuid,
      $${pIdx++}::timestamptz,
      $${pIdx++},
      $${pIdx++}::timestamptz,
      $${pIdx++}::integer,
      $${pIdx++},
      $${pIdx++}::timestamptz,
      $${pIdx++},
      $${pIdx++},
      $${pIdx++}::timestamptz,
      $${pIdx++}::uuid,
      $${pIdx++}::uuid,
      $${pIdx++},
      $${pIdx++},
      $${pIdx++}
    )`);

    queryParams.push(u.id, u.householdId, u.districtId, u.dsId, u.gnId);
    if (u.teamId) {
      queryParams.push(u.teamId);
    }
    queryParams.push(
      norm.name,
      norm.nameNorm,
      norm.age,
      norm.gender,
      norm.address,
      sealed.phoneRaw,
      sealed.phoneE164,
      sealed.whatsappRaw,
      sealed.whatsappE164,
      norm.highestEducation,
      norm.highestVocational,
      norm.interestedVocationalStream,
      norm.interestedJob,
      norm.isEpf,
      norm.isEtf,
      norm.isAswesuma,
      norm.isSamurdhi,
      norm.hasSpecialNeeds,
      norm.futureHopes,
      norm.infoProvidedBy,
      norm.infoProvidedByOther,
      norm.consentGiven,
      norm.consentAt.toISOString(),
      norm.consentVersion,
      ctx.userId,
      collectionTime(now, norm.consentAt, norm.clientUpdatedAt).toISOString(),
      ctx.deviceId,
      norm.clientUpdatedAt.toISOString(),
      u.isUpdate ? u.currentServerVersion + 1 : 1,
      norm.contentHash,
      now.toISOString(),
      ctx.appVersion,
      String(ctx.schemaVersion ?? 1),
      now.toISOString(),
      ctx.userId,
      ctx.userId,
      sealed.phoneE164Bidx ?? null,
      sealed.whatsappE164Bidx ?? null,
      sealed.phoneLast4 ?? null,
    );
  }

  const bulkSql = `
    WITH upserted AS (
      INSERT INTO clients (
      id, household_id, district_id, ds_id, gn_id, team_id,
      name, name_norm, age, gender, address,
      phone_raw, phone_e164, whatsapp_raw, whatsapp_e164,
      highest_education, highest_vocational, interested_vocational_stream, interested_job,
      is_epf, is_etf, is_aswesuma, is_samurdhi, has_special_needs,
      future_hopes, info_provided_by, info_provided_by_other,
      consent_given, consent_at, consent_version,
      collected_by, collected_at, device_id, client_updated_at,
      server_version, content_hash, received_at, app_version, schema_version,
      synced_at, created_by, updated_by,
      phone_e164_bidx, whatsapp_e164_bidx, phone_last4
    )
    VALUES
      ${valuePlaceholders.join(',\n')}
    ON CONFLICT (id) DO UPDATE SET
      household_id = EXCLUDED.household_id,
      district_id = EXCLUDED.district_id,
      ds_id = EXCLUDED.ds_id,
      gn_id = EXCLUDED.gn_id,
      team_id = EXCLUDED.team_id,
      name = EXCLUDED.name,
      name_norm = EXCLUDED.name_norm,
      age = EXCLUDED.age,
      gender = EXCLUDED.gender,
      address = EXCLUDED.address,
      phone_raw = EXCLUDED.phone_raw,
      phone_e164 = EXCLUDED.phone_e164,
      phone_e164_bidx = EXCLUDED.phone_e164_bidx,
      whatsapp_e164_bidx = EXCLUDED.whatsapp_e164_bidx,
      phone_last4 = EXCLUDED.phone_last4,
      whatsapp_raw = EXCLUDED.whatsapp_raw,
      whatsapp_e164 = EXCLUDED.whatsapp_e164,
      highest_education = EXCLUDED.highest_education,
      highest_vocational = EXCLUDED.highest_vocational,
      interested_vocational_stream = EXCLUDED.interested_vocational_stream,
      interested_job = EXCLUDED.interested_job,
      is_epf = EXCLUDED.is_epf,
      is_etf = EXCLUDED.is_etf,
      is_aswesuma = EXCLUDED.is_aswesuma,
      is_samurdhi = EXCLUDED.is_samurdhi,
      has_special_needs = EXCLUDED.has_special_needs,
      future_hopes = EXCLUDED.future_hopes,
      info_provided_by = EXCLUDED.info_provided_by,
      info_provided_by_other = EXCLUDED.info_provided_by_other,
      consent_given = EXCLUDED.consent_given,
      -- Consent is recorded once: a later edit keeps the original date and version.
      consent_at = COALESCE(clients.consent_at, EXCLUDED.consent_at),
      consent_version = COALESCE(NULLIF(clients.consent_version, ''), EXCLUDED.consent_version),
      client_updated_at = EXCLUDED.client_updated_at,
      server_version = clients.server_version + 1,
      content_hash = EXCLUDED.content_hash,
      synced_at = EXCLUDED.synced_at,
      updated_by = EXCLUDED.updated_by
    WHERE clients.collected_by = EXCLUDED.collected_by
      -- The version was checked in an earlier query. Check it again as part of the write, so a correction
      -- saved in between is not overwritten. Identical content (a resent upload) is harmless.
      AND (clients.server_version = EXCLUDED.server_version - 1
           OR clients.content_hash = EXCLUDED.content_hash)
    RETURNING id, server_version, team_id
  ),
  updated_teams AS (
    UPDATE teams
    SET stats_dirty_at = NOW()
    WHERE id IN (
      SELECT DISTINCT team_id FROM upserted WHERE team_id IS NOT NULL
    )
    RETURNING id
  )
  SELECT id, server_version FROM upserted;
  `;

  return { sql: bulkSql, params: queryParams };
}

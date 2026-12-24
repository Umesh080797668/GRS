/** Shapes shared by the sync push pipeline (validation -> decisions -> bulk upsert). */
import type { SyncRecordPayloadDto } from './dto/sync-push.dto';

/** A client record after validation and normalisation, ready for persistence. */
export interface NormalizedClientRecord {
  householdId: string;
  name: string;
  nameNorm: string;
  age: number;
  gender: string;
  address: string | null;
  phoneRaw: string | null;
  phoneE164: string | null;
  whatsappRaw: string | null;
  whatsappE164: string | null;
  highestEducation: string | null;
  highestVocational: string | null;
  interestedVocationalStream: string | null;
  interestedJob: string | null;
  isEpf: boolean;
  isEtf: boolean;
  isAswesuma: boolean;
  isSamurdhi: boolean;
  hasSpecialNeeds: boolean;
  futureHopes: string[];
  infoProvidedBy: string;
  infoProvidedByOther: string | null;
  consentGiven: boolean;
  consentAt: Date;
  consentVersion: string;
  clientUpdatedAt: Date;
  contentHash: string;
}

export interface ValidPushRecord {
  index: number;
  record: SyncRecordPayloadDto;
  normalized: NormalizedClientRecord;
}

/** A record that passed all business checks and will be written by the bulk upsert. */
export interface UpsertCandidate {
  index: number;
  id: string;
  householdId: string;
  districtId: string;
  dsId: string;
  gnId: string;
  teamId: string | null;
  norm: NormalizedClientRecord;
  isUpdate: boolean;
  currentServerVersion: number;
}

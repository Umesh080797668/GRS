import * as crypto from 'crypto';

/**
 * Deterministic SHA-256 hash of client core content for duplicate & retry idempotency.
 * Extracted from SyncService; the output format is pinned by golden values in
 * sync-content-hash.spec.ts — changing it would break idempotency for already-synced records.
 */
export interface ClientContentHashInput {
  householdId: string;
  name: string;
  age: number;
  gender: string;
  address?: string | null;
  phoneE164?: string | null;
  whatsappE164?: string | null;
  highestEducation?: string | null;
  highestVocational?: string | null;
  interestedVocationalStream?: string | null;
  interestedJob?: string | null;
  isEpf?: boolean;
  isEtf?: boolean;
  isAswesuma?: boolean;
  isSamurdhi?: boolean;
  hasSpecialNeeds?: boolean;
  futureHopes?: string[];
  infoProvidedBy: string;
  infoProvidedByOther?: string | null;
  consentGiven: boolean;
}

export function computeClientContentHash(data: ClientContentHashInput): string {
  const canonical = {
    householdId: data.householdId,
    name: data.name.trim(),
    age: data.age,
    gender: data.gender,
    address: data.address?.trim() || '',
    phoneE164: data.phoneE164 || '',
    whatsappE164: data.whatsappE164 || '',
    highestEducation: data.highestEducation || '',
    highestVocational: data.highestVocational || '',
    interestedVocationalStream: data.interestedVocationalStream || '',
    interestedJob: data.interestedJob || '',
    isEpf: !!data.isEpf,
    isEtf: !!data.isEtf,
    isAswesuma: !!data.isAswesuma,
    isSamurdhi: !!data.isSamurdhi,
    hasSpecialNeeds: !!data.hasSpecialNeeds,
    futureHopes: (data.futureHopes || []).slice().sort(),
    infoProvidedBy: data.infoProvidedBy,
    infoProvidedByOther: data.infoProvidedByOther?.trim() || '',
    consentGiven: !!data.consentGiven,
  };
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(canonical))
    .digest('hex');
}

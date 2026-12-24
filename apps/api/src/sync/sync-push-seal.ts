/**
 * Seals a client's phone numbers for storage during sync push: blind indexes + last-4 are always produced, and the values
 * are encrypted when field encryption is enabled (see common/crypto/pii-codec.ts). Without a codec the numbers are
 * stored as plain text with empty index columns.
 */
import type { PiiCodec } from '../common/crypto/pii-codec';
import type { SealedPhones } from './sync-push-sql';
import type { NormalizedClientRecord } from './sync-push.types';

export function sealClientPhones(
  pii: Pick<PiiCodec, 'transformData'> | undefined,
  norm: Pick<
    NormalizedClientRecord,
    'phoneRaw' | 'phoneE164' | 'whatsappRaw' | 'whatsappE164'
  >,
): SealedPhones {
  const plain: SealedPhones = {
    phoneRaw: norm.phoneRaw,
    phoneE164: norm.phoneE164,
    whatsappRaw: norm.whatsappRaw,
    whatsappE164: norm.whatsappE164,
  };
  if (!pii) return plain;
  return pii.transformData('Client', plain) as unknown as SealedPhones;
}

import * as crypto from 'crypto';
import { FieldEncryptionService } from '../common/crypto/field-encryption.service';
import { PiiCodec } from '../common/crypto/pii-codec';
import { sealClientPhones } from './sync-push-seal';

const phones = {
  phoneRaw: '077 123 4567',
  phoneE164: '+94771234567',
  whatsappRaw: '0719876543',
  whatsappE164: '+94719876543',
};

const make = (encryptWrites: boolean) => {
  process.env.DATA_ENCRYPTION_KEYS = `t1:${crypto.createHash('sha256').update('k').digest('base64')}`;
  process.env.BLIND_INDEX_KEY = crypto
    .createHash('sha256')
    .update('i')
    .digest('base64');
  const svc = new FieldEncryptionService();
  return { svc, codec: new PiiCodec(svc, { encryptWrites }) };
};

describe('sealClientPhones', () => {
  it('without a codec the numbers are stored as plain text with no index columns', () => {
    expect(sealClientPhones(undefined, phones)).toEqual(phones);
  });

  it('with encryption off: plaintext values, but blind indexes and last-4 are maintained', () => {
    const { svc, codec } = make(false);
    const sealed = sealClientPhones(codec, phones);
    expect(sealed.phoneE164).toBe('+94771234567');
    expect(sealed.phoneE164Bidx).toBe(svc.phoneBlindIndex('+94771234567'));
    expect(sealed.whatsappE164Bidx).toBe(svc.phoneBlindIndex('+94719876543'));
    expect(sealed.phoneLast4).toBe('4567');
  });

  it('with encryption on: every phone column is ciphertext that decrypts back, indexes still searchable', () => {
    const { svc, codec } = make(true);
    const sealed = sealClientPhones(codec, phones);
    for (const key of [
      'phoneRaw',
      'phoneE164',
      'whatsappRaw',
      'whatsappE164',
    ] as const) {
      expect(svc.isEncrypted(sealed[key])).toBe(true);
    }
    expect(svc.decrypt(sealed.phoneE164!)).toBe('+94771234567');
    expect(svc.decrypt(sealed.whatsappE164!)).toBe('+94719876543');
    expect(sealed.phoneE164Bidx).toBe(svc.phoneBlindIndex('+94771234567'));
    expect(sealed.phoneLast4).toBe('4567');
  });

  it('a record without a phone seals to nulls and no indexes', () => {
    const { codec } = make(true);
    const sealed = sealClientPhones(codec, {
      phoneRaw: null,
      phoneE164: null,
      whatsappRaw: null,
      whatsappE164: null,
    });
    expect(sealed.phoneE164).toBeNull();
    expect(sealed.phoneE164Bidx ?? null).toBeNull();
    expect(sealed.phoneLast4 ?? null).toBeNull();
  });
});

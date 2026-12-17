import * as crypto from 'crypto';
import { FieldEncryptionService } from '../common/crypto/field-encryption.service';
import { TABLES, planRow } from './field-encryption.plan';

describe('field-encryption planRow', () => {
  const key = (n: string) => crypto.createHash('sha256').update(n).digest('base64');
  const svcFor = (keys: string) => {
    process.env.DATA_ENCRYPTION_KEYS = keys;
    process.env.BLIND_INDEX_KEY = key('idx');
    return new FieldEncryptionService();
  };
  const clients = TABLES[0];

  it('index phase fills only missing indexes and never touches the values', () => {
    const svc = svcFor(`k1:${key('a')}`);
    const row = { phone_raw: '0771234567', phone_e164: '+94771234567', whatsapp_raw: null, whatsapp_e164: '+94770000000', phone_e164_bidx: null, whatsapp_e164_bidx: null, phone_last4: null };
    const next = planRow(clients, row, 'index', svc)!;
    expect(Object.keys(next).sort()).toEqual(['phone_e164_bidx', 'phone_last4', 'whatsapp_e164_bidx']);
    expect(next.phone_e164_bidx).toBe(svc.phoneBlindIndex('+94771234567'));
    expect(next.phone_last4).toBe('4567');
    // already indexed rows need nothing
    expect(planRow(clients, { ...row, ...next }, 'index', svc)).toBeNull();
  });

  it('encrypt phase seals every plaintext column, keeps existing ciphertext and writes indexes first', () => {
    const svc = svcFor(`k1:${key('a')}`);
    const sealedAlready = svc.encrypt('0770000000');
    const row = { phone_raw: '0771234567', phone_e164: '+94771234567', whatsapp_raw: sealedAlready, whatsapp_e164: null, phone_e164_bidx: null, whatsapp_e164_bidx: null, phone_last4: null };
    const next = planRow(clients, row, 'encrypt', svc)!;
    expect(svc.decrypt(next.phone_raw!)).toBe('0771234567');
    expect(svc.decrypt(next.phone_e164!)).toBe('+94771234567');
    expect(next.whatsapp_raw).toBeUndefined(); // already encrypted, untouched
    expect(next.whatsapp_e164).toBeUndefined(); // null stays null
    expect(next.phone_e164_bidx).toBe(svc.phoneBlindIndex('+94771234567'));
    expect(planRow(clients, { ...row, ...next }, 'encrypt', svc)).toBeNull(); // idempotent
  });

  it('index phase can read already-encrypted rows (re-index after a key change)', () => {
    const svc = svcFor(`k1:${key('a')}`);
    const row = { phone_raw: null, phone_e164: svc.encrypt('+94771234567'), whatsapp_raw: null, whatsapp_e164: null, phone_e164_bidx: null, whatsapp_e164_bidx: null, phone_last4: null };
    expect(planRow(clients, row, 'index', svc)!.phone_last4).toBe('4567');
  });

  it('rewrap phase only re-seals values sealed under a retired key', () => {
    const oldSvc = svcFor(`k1:${key('a')}`);
    const old = oldSvc.encrypt('+94771234567');
    const rotated = svcFor(`k2:${key('b')},k1:${key('a')}`);
    const row = { phone_raw: null, phone_e164: old, whatsapp_raw: null, whatsapp_e164: null, phone_e164_bidx: 'x', whatsapp_e164_bidx: null, phone_last4: '4567' };
    const next = planRow(clients, row, 'rewrap', rotated)!;
    expect(next.phone_e164!.split(':')[2]).toBe('k2');
    expect(rotated.decrypt(next.phone_e164!)).toBe('+94771234567');
    expect(planRow(clients, { ...row, phone_e164: next.phone_e164! }, 'rewrap', rotated)).toBeNull();
  });

  it('works for the profiles table (phone only)', () => {
    const svc = svcFor(`k1:${key('a')}`);
    const next = planRow(TABLES[1], { phone_e164: '+94771234567', phone_e164_bidx: null }, 'encrypt', svc)!;
    expect(svc.decrypt(next.phone_e164!)).toBe('+94771234567');
    expect(next.phone_e164_bidx).toBeTruthy();
  });
});

import * as crypto from 'crypto';
import { FieldEncryptionService } from './field-encryption.service';

describe('FieldEncryptionService', () => {
  const OLD = process.env.DATA_ENCRYPTION_KEYS;
  const key = (n: number) => crypto.createHash('sha256').update(`k${n}`).digest('base64');

  afterEach(() => {
    if (OLD === undefined) delete process.env.DATA_ENCRYPTION_KEYS;
    else process.env.DATA_ENCRYPTION_KEYS = OLD;
  });

  it('round-trips and never repeats ciphertext', () => {
    const svc = new FieldEncryptionService();
    const a = svc.encrypt('+94771234567');
    const b = svc.encrypt('+94771234567');
    expect(a).not.toEqual(b);
    expect(a.startsWith('enc:v1:')).toBe(true);
    expect(svc.decrypt(a)).toBe('+94771234567');
  });

  it('passes legacy plaintext through unchanged', () => {
    expect(new FieldEncryptionService().decrypt('0771234567')).toBe('0771234567');
  });

  it('detects tampering', () => {
    const svc = new FieldEncryptionService();
    const parts = svc.encrypt('secret').split(':');
    parts[6] = Buffer.from('xxxxxx').toString('base64url');
    expect(() => svc.decrypt(parts.join(':'))).toThrow();
  });

  it('rotates keys: old ciphertext stays readable, rewrap uses the new primary', () => {
    process.env.DATA_ENCRYPTION_KEYS = `k1:${key(1)}`;
    const old = new FieldEncryptionService().encrypt('rotate me');

    process.env.DATA_ENCRYPTION_KEYS = `k2:${key(2)},k1:${key(1)}`;
    const svc = new FieldEncryptionService();
    expect(svc.decrypt(old)).toBe('rotate me');
    expect(svc.needsRotation(old)).toBe(true);
    const fresh = svc.rewrap(old);
    expect(svc.needsRotation(fresh)).toBe(false);
    expect(fresh.split(':')[2]).toBe('k2');
    expect(svc.decrypt(fresh)).toBe('rotate me');
  });

  it('blind index is stable, keyed and normalised', () => {
    const svc = new FieldEncryptionService();
    expect(svc.blindIndex(' ABC ')).toBe(svc.blindIndex('abc'));
    expect(svc.blindIndex('abc')).not.toBe(svc.blindIndex('abd'));
    expect(svc.blindIndex('abc')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('phoneBlindIndex is stable, trims, and returns null for empty input', () => {
    const svc = new FieldEncryptionService();
    expect(svc.phoneBlindIndex('+94771234567')).toBe(svc.phoneBlindIndex(' +94771234567 '));
    expect(svc.phoneBlindIndex('+94771234567')).toBe(svc.blindIndex('+94771234567'));
    expect(svc.phoneBlindIndex('+94771234567')).not.toBe(svc.phoneBlindIndex('+94771234568'));
    expect(svc.phoneBlindIndex(null)).toBeNull();
    expect(svc.phoneBlindIndex('')).toBeNull();
  });

  it('rejects malformed key configuration', () => {
    process.env.DATA_ENCRYPTION_KEYS = 'k1:AAAA';
    expect(() => new FieldEncryptionService()).toThrow(/32 bytes/);
  });
});

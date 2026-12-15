import { base32Decode, base32Encode, totpAt, verifyTotp, otpauthUri } from './totp';

describe('TOTP (RFC 6238)', () => {
  // RFC 6238 appendix B, SHA-1 secret "12345678901234567890"
  const secret = base32Encode(Buffer.from('12345678901234567890'));

  it('matches the RFC 6238 test vectors (6-digit truncation)', () => {
    expect(totpAt(secret, Math.floor(59 / 30))).toBe('287082');
    expect(totpAt(secret, Math.floor(1111111109 / 30))).toBe('081804');
    expect(totpAt(secret, Math.floor(1234567890 / 30))).toBe('005924');
    expect(totpAt(secret, Math.floor(20000000000 / 30))).toBe('353130');
  });

  it('round-trips base32', () => {
    const raw = Buffer.from('hello world 123');
    expect(base32Decode(base32Encode(raw)).equals(raw)).toBe(true);
  });

  it('accepts adjacent steps, rejects others and malformed input', () => {
    const now = 1_700_000_000_000;
    const step = Math.floor(now / 1000 / 30);
    expect(verifyTotp(secret, totpAt(secret, step), now)).toBe(step);
    expect(verifyTotp(secret, totpAt(secret, step - 1), now)).toBe(step - 1);
    expect(verifyTotp(secret, totpAt(secret, step + 2), now)).toBeNull();
    expect(verifyTotp(secret, '12345', now)).toBeNull();
    expect(verifyTotp(secret, 'abcdef', now)).toBeNull();
  });

  it('builds an otpauth URI authenticator apps understand', () => {
    const uri = otpauthUri('ABC234', 'GRS0000000001');
    expect(uri).toContain('otpauth://totp/GRS%3AGRS0000000001');
    expect(uri).toContain('secret=ABC234');
    expect(uri).toContain('issuer=GRS');
  });
});

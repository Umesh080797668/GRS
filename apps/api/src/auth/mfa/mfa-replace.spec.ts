import { JwtService } from '@nestjs/jwt';
import * as crypto from 'crypto';
import { MfaService } from './mfa.service';
import * as totp from './totp';

describe('MfaService authenticator replacement', () => {
  const profile = { id: 'p1', userCode: 'SA-1', tokenVersion: 1 };
  let factor: { secretEnc: string; confirmedAt: Date; lastUsedStep: bigint };
  let spent: boolean;
  let service: MfaService;

  beforeEach(() => {
    factor = { secretEnc: 'old', confirmedAt: new Date(), lastUsedStep: BigInt(0) };
    spent = false;
    const hash = crypto.createHash('sha256').update('abcde12345').digest('hex');
    const prisma = {
      profile: { findUnique: jest.fn().mockResolvedValue({ isActive: true, tokenVersion: 1 }) },
      mfaFactor: {
        findUnique: jest.fn(() => Promise.resolve(factor)),
        findUniqueOrThrow: jest.fn(() => Promise.resolve(factor)),
        updateMany: jest.fn(({ where, data }) => {
          if (where.secretEnc !== factor.secretEnc) return Promise.resolve({ count: 0 });
          Object.assign(factor, data);
          return Promise.resolve({ count: 1 });
        }),
      },
      mfaRecoveryCode: {
        updateMany: jest.fn(({ where }) => {
          const ok = !spent && where.codeHash === hash;
          spent = spent || ok;
          return Promise.resolve({ count: ok ? 1 : 0 });
        }),
        deleteMany: jest.fn(),
        createMany: jest.fn(),
      },
    };
    const cipher = { enabled: true, encrypt: (s: string) => `enc:${s}`, decrypt: (s: string) => s.slice(4) };
    service = new MfaService(
      prisma as never,
      new JwtService({ secret: 'test-secret' }),
      cipher as never,
      { record: jest.fn() } as never,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  it('keeps the old authenticator until the new code is confirmed, then works once', async () => {
    const { replaceToken } = await service.startReplacement(profile, 'abcde-12345');
    expect(factor.secretEnc).toBe('old');
    jest.spyOn(totp, 'verifyTotp').mockReturnValue(10);

    const result = await service.confirmReplacement(replaceToken, '123456');

    expect(result.recoveryCodes).toHaveLength(8);
    expect(factor.secretEnc).not.toBe('old');
    await expect(service.confirmReplacement(replaceToken, '123456')).rejects.toThrow();
  });

  it('rejects a wrong or already used recovery code', async () => {
    await expect(service.startReplacement(profile, 'zzzzz-00000')).rejects.toThrow();
    await service.startReplacement(profile, 'abcde-12345');
    await expect(service.startReplacement(profile, 'abcde-12345')).rejects.toThrow();
  });

  it('does not change anything when the new code is wrong', async () => {
    const { replaceToken } = await service.startReplacement(profile, 'abcde-12345');
    jest.spyOn(totp, 'verifyTotp').mockReturnValue(null);
    await expect(service.confirmReplacement(replaceToken, '000000')).rejects.toThrow();
    expect(factor.secretEnc).toBe('old');
  });
});

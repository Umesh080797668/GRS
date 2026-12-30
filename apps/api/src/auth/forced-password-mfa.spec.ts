import { AuthService } from './auth.service';

describe('first-sign-in password with an enrolled second factor', () => {
  const profile = {
    id: 'u1',
    isActive: true,
    mustChangePassword: true,
    passwordHash: 'old',
    userCode: 'GRS-1',
    email: null,
    tokenVersion: 3,
    lockedUntil: null,
  };

  it('saves nothing until the code is verified', async () => {
    const prisma = {
      profile: { findUnique: jest.fn().mockResolvedValue(profile), update: jest.fn() },
    };
    const credentials = {
      verifyPassword: jest.fn().mockResolvedValue(true),
      hashUserPassword: jest.fn().mockResolvedValue('new-hash'),
    };
    const challenge = { mfaRequired: true, mfaToken: 't', methods: ['totp'] };
    const mfa = { challengeFor: jest.fn().mockResolvedValue(challenge) };
    const service = Object.assign(Object.create(AuthService.prototype), {
      prisma,
      credentialService: credentials,
      mfaService: mfa,
      assertNotBreached: jest.fn(),
    }) as AuthService;

    const result = await service.changePassword('u1', {
      currentPassword: 'Temp#12345',
      newPassword: 'Brand#New2026pass',
    });

    expect(result).toBe(challenge);
    expect(mfa.challengeFor).toHaveBeenCalledWith(profile, 'new-hash');
    expect(prisma.profile.update).not.toHaveBeenCalled();
  });
});

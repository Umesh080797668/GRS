/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { ConfigService } from '@nestjs/config';
import {
  UnauthorizedException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { JwtStrategy, JwtPayload } from './jwt.strategy';
import { CredentialService } from './credential.service';
import { AccountService } from '../accounts/account.service';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeService } from '../common/scope/scope.service';
import { UserRole } from '../common/scope/scope.types';

describe('Security Vulnerability Fixes Verification', () => {
  describe('1. Missing JWT_ACCESS_SECRET & Scope Restriction (jwt.strategy.ts)', () => {
    it('throws fatal error at startup if JWT_ACCESS_SECRET is missing', () => {
      const mockConfig = {
        get: jest.fn().mockReturnValue(undefined),
      } as unknown as ConfigService;
      const mockPrisma = {} as PrismaService;

      expect(() => new JwtStrategy(mockConfig, mockPrisma)).toThrow(
        'CRITICAL SECURITY ERROR: JWT_ACCESS_SECRET is not configured',
      );
    });

    it('rejects scope: change-password token on non-change-password endpoints', async () => {
      const mockConfig = {
        get: jest
          .fn()
          .mockImplementation((key) =>
            key === 'JWT_ACCESS_SECRET' ? 'test-secret' : undefined,
          ),
      } as unknown as ConfigService;
      const mockPrisma = {
        profile: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'u1',
            role: UserRole.team_member,
            districtId: 'd1',
            dsId: 'ds1',
            gnId: 'gn1',
            teamId: 't1',
            tokenVersion: 1,
            isActive: true,
          }),
        },
      } as unknown as PrismaService;

      const strategy = new JwtStrategy(mockConfig, mockPrisma);

      // Attempt to access /v1/accounts with change-password scope
      const req = { url: '/v1/accounts', originalUrl: '/v1/accounts' };
      const payload: JwtPayload = {
        sub: 'u1',
        userCode: 'GRS0000000001',
        role: UserRole.team_member,
        scope: 'change-password',
        tokenVersion: 1,
      };

      await expect(strategy.validate(req, payload)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('rejects scope: change-password token when the change-password path is smuggled in the query string', async () => {
      const mockConfig = {
        get: jest
          .fn()
          .mockImplementation((key) =>
            key === 'JWT_ACCESS_SECRET' ? 'test-secret' : undefined,
          ),
      } as unknown as ConfigService;
      const mockPrisma = {
        profile: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'u1',
            role: UserRole.team_member,
            tokenVersion: 1,
            isActive: true,
          }),
        },
      } as unknown as PrismaService;
      const strategy = new JwtStrategy(mockConfig, mockPrisma);
      const payload: JwtPayload = {
        sub: 'u1',
        userCode: 'GRS0000000001',
        role: UserRole.team_member,
        scope: 'change-password',
        tokenVersion: 1,
      };

      for (const url of [
        '/v1/accounts?x=/auth/change-password',
        '/v1/clients?next=/v1/auth/change-password',
        '/v1/accounts#/auth/change-password',
      ]) {
        await expect(
          strategy.validate({ url, originalUrl: url }, payload),
        ).rejects.toThrow(UnauthorizedException);
      }

      // The real endpoint still works, with or without a query string / trailing slash
      for (const url of [
        '/v1/auth/change-password',
        '/v1/auth/change-password/',
        '/v1/auth/change-password?lang=si',
      ]) {
        await expect(
          strategy.validate({ url, originalUrl: url }, payload),
        ).resolves.toBeDefined();
      }
    });

    it('allows scope: change-password token on /v1/auth/change-password endpoint', async () => {
      const mockConfig = {
        get: jest
          .fn()
          .mockImplementation((key) =>
            key === 'JWT_ACCESS_SECRET' ? 'test-secret' : undefined,
          ),
      } as unknown as ConfigService;
      const mockPrisma = {
        profile: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'u1',
            role: UserRole.team_member,
            districtId: 'd1',
            dsId: 'ds1',
            gnId: 'gn1',
            teamId: 't1',
            tokenVersion: 1,
            isActive: true,
          }),
        },
      } as unknown as PrismaService;

      const strategy = new JwtStrategy(mockConfig, mockPrisma);

      const req = {
        url: '/v1/auth/change-password',
        originalUrl: '/v1/auth/change-password',
      };
      const payload: JwtPayload = {
        sub: 'u1',
        userCode: 'GRS0000000001',
        role: UserRole.team_member,
        scope: 'change-password',
        tokenVersion: 1,
      };

      const result = await strategy.validate(req, payload);
      expect(result).toBeDefined();
      expect(result.userId).toBe('u1');
      expect(result.scope).toBe('change-password');
    });
  });

  describe('2. Password Handling & Hyphen Preservation (credential.service.ts & auth.service.ts)', () => {
    let credentialService: CredentialService;

    beforeEach(() => {
      credentialService = new CredentialService();
    });

    it('preserves hyphens in passwords; an 8-dash password does not hash to empty string', async () => {
      const eightDashes = '--------';
      const normalized = credentialService.normalizePassword(eightDashes);
      expect(normalized).toBe('--------');
      expect(normalized.length).toBe(8);

      const hash = await credentialService.hashUserPassword(eightDashes);
      expect(hash).toBeDefined();
      expect(hash.startsWith('$argon2id$')).toBe(true);

      const isValid = await credentialService.verifyPassword(hash, eightDashes);
      expect(isValid).toBe(true);

      // Verify that empty string does NOT verify against this hash
      const emptyMatch = await credentialService.verifyPassword(hash, '');
      expect(emptyMatch).toBe(false);
    });

    it('trims leading and trailing whitespace in normalizePassword but preserves interior dashes', () => {
      expect(
        credentialService.normalizePassword('  my-complex-password-123  '),
      ).toBe('my-complex-password-123');
    });

    it('stripDisplayDashes only affects standard 12-char (XXXX-XXXX-XXXX) generated formats', () => {
      expect(credentialService.stripDisplayDashes('2345-6789-ABCD')).toBe(
        '23456789ABCD',
      );
      // Passwords that are not formatted as XXXX-XXXX-XXXX remain untouched
      expect(credentialService.stripDisplayDashes('--------')).toBe('--------');
      expect(credentialService.stripDisplayDashes('my-custom-pass')).toBe(
        'my-custom-pass',
      );
    });
  });

  describe('3. Territory Scoping for DC and SDA (account.service.ts)', () => {
    let accountService: AccountService;
    let mockPrisma: any;

    beforeEach(() => {
      mockPrisma = {
        team: {
          findUnique: jest.fn(),
        },
        gnDivision: {
          findUnique: jest.fn(),
        },
        divisionalSecretariat: {
          findUnique: jest.fn(),
        },
        profile: {
          create: jest.fn(),
          count: jest.fn(),
        },
        accountAudit: {
          create: jest.fn(),
        },
        $transaction: jest.fn((cb) => cb(mockPrisma)),
        $queryRaw: jest.fn(),
      };

      accountService = new AccountService(
        mockPrisma,
        new CredentialService(),
        new ScopeService(),
      );
    });

    it('forbids DC from creating an account with another district ID', async () => {
      const dcScope = {
        userId: 'dc1',
        role: UserRole.dc,
        districtId: 'colombo-dist-id',
      };

      await expect(
        accountService.createAccount(dcScope, {
          fullName: 'Test SDA',
          role: UserRole.sda,
          districtId: 'gampaha-dist-id', // different district
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('forbids DC from creating an account for a team outside their district', async () => {
      const dcScope = {
        userId: 'dc1',
        role: UserRole.dc,
        districtId: 'colombo-dist-id',
      };

      // Mock team in Gampaha district
      mockPrisma.team.findUnique.mockResolvedValue({
        id: 'team-in-gampaha',
        gnId: 'gn-gampaha',
        gn: {
          dsId: 'ds-gampaha',
          ds: {
            districtId: 'gampaha-dist-id',
          },
        },
      });

      await expect(
        accountService.createAccount(dcScope, {
          fullName: 'Test Team Member',
          role: UserRole.team_member,
          teamId: 'team-in-gampaha',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('forbids SDA from creating an account outside their DS division', async () => {
      const sdaScope = {
        userId: 'sda1',
        role: UserRole.sda,
        districtId: 'colombo-dist-id',
        dsId: 'colombo-north-ds',
      };

      await expect(
        accountService.createAccount(sdaScope, {
          fullName: 'Test CDC Secretary',
          role: UserRole.cdc_secretary,
          dsId: 'colombo-south-ds', // different DS
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects mismatched districtId and team with BadRequestException', async () => {
      const adminScope = {
        userId: 'admin1',
        role: UserRole.super_admin,
      };

      mockPrisma.team.findUnique.mockResolvedValue({
        id: 'team-colombo',
        gnId: 'gn-colombo',
        gn: {
          dsId: 'ds-colombo',
          ds: {
            districtId: 'colombo-dist-id',
          },
        },
      });

      await expect(
        accountService.createAccount(adminScope, {
          fullName: 'Test Member',
          role: UserRole.team_member,
          teamId: 'team-colombo',
          districtId: 'kandy-dist-id', // Mismatched district
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('4. Team Member Limit (C8) Bypass Fixes (account.service.ts)', () => {
    let accountService: AccountService;
    let mockPrisma: any;

    beforeEach(() => {
      mockPrisma = {
        team: {
          findUnique: jest.fn(),
        },
        profile: {
          findUnique: jest.fn(),
          create: jest.fn(),
          update: jest.fn(),
          count: jest.fn(),
        },
        accountAudit: {
          create: jest.fn(),
        },
        $transaction: jest.fn((cb) => cb(mockPrisma)),
        $queryRaw: jest.fn(),
      };

      accountService = new AccountService(
        mockPrisma,
        new CredentialService(),
        new ScopeService(),
      );
    });

    it('enforces capacity when CDC secretary omits teamId on createAccount', async () => {
      const cdcScope = {
        userId: 'cdc1',
        role: UserRole.cdc_secretary,
        districtId: 'd1',
        dsId: 'ds1',
        gnId: 'gn1',
        teamId: 'cdc-team-id',
      };

      mockPrisma.team.findUnique.mockResolvedValue({
        id: 'cdc-team-id',
        gnId: 'gn1',
        gn: {
          dsId: 'ds1',
          ds: {
            districtId: 'd1',
          },
        },
      });

      // Mock capacity check query: team has max_members = 5
      mockPrisma.$queryRaw.mockResolvedValue([
        { id: 'cdc-team-id', max_members: 5, gn_id: 'gn1' },
      ]);
      // Mock active member count: 5 members already active (0 available slots)
      mockPrisma.profile.count.mockResolvedValue(5);

      // CDC Secretary creates member WITHOUT passing teamId in dto
      await expect(
        accountService.createAccount(cdcScope, {
          fullName: 'Sneaky Member',
          role: UserRole.team_member,
          // teamId omitted!
        }),
      ).rejects.toThrow(ConflictException);

      // Verify that $queryRaw was called to check capacity with FOR UPDATE
      expect(mockPrisma.$queryRaw).toHaveBeenCalled();
    });

    it('enforces capacity when reactivating an inactive team member via updateAccount', async () => {
      const adminScope = {
        userId: 'admin1',
        role: UserRole.super_admin,
      };

      // Target is an inactive member of team-1
      mockPrisma.profile.findUnique.mockResolvedValue({
        id: 'target-member-1',
        role: UserRole.team_member,
        teamId: 'team-1',
        isActive: false,
        districtId: 'd1',
        dsId: 'ds1',
        gnId: 'gn1',
        createdBy: 'admin1',
      });

      // Team is at capacity (max 10, current active 10)
      mockPrisma.$queryRaw.mockResolvedValue([
        { id: 'team-1', max_members: 10, gn_id: 'gn1' },
      ]);
      mockPrisma.profile.count.mockResolvedValue(10);

      // PATCH { isActive: true }
      await expect(
        accountService.updateAccount(adminScope, 'target-member-1', {
          isActive: true,
        }),
      ).rejects.toThrow(ConflictException);

      // Verify capacity was checked inside tx
      expect(mockPrisma.$queryRaw).toHaveBeenCalled();
    });
  });

  describe('5. Login Lockout Uniform Error & Expiration Reset (auth.service.ts)', () => {
    let authService: any;
    let mockPrisma: any;
    let mockCredentialService: any;

    beforeEach(() => {
      mockPrisma = {
        profile: {
          findFirst: jest.fn(),
          update: jest
            .fn()
            .mockImplementation(({ data }) =>
              Promise.resolve({ ...data, id: 'u1' }),
            ),
        },
      };
      mockCredentialService = {
        verifyPassword: jest.fn(),
      };
      const mockJwtService = { sign: jest.fn() };
      const mockConfig = { get: jest.fn().mockReturnValue('secret') };

      const { AuthService } = require('./auth.service');
      authService = new AuthService(
        mockPrisma,
        mockCredentialService,
        mockJwtService,
        mockConfig,
        {} as any,
        {} as any,
      );
    });

    it('returns uniform invalid_credentials message key when account is currently locked', async () => {
      mockPrisma.profile.findFirst.mockResolvedValue({
        id: 'u1',
        userCode: 'GRS0000000001',
        passwordHash: 'hash',
        failedLoginCount: 5,
        lockedUntil: new Date(Date.now() + 10 * 60 * 1000), // locked for 10 more minutes
        isActive: true,
      });

      try {
        await authService.login({
          identifier: 'GRS0000000001',
          password: 'wrong',
        });
        fail('Expected UnauthorizedException');
      } catch (err: any) {
        expect(err).toBeInstanceOf(UnauthorizedException);
        expect(err.getResponse().message_key).toBe(
          'errors.auth.invalid_credentials',
        );
      }
    });

    it('resets the failed count when the previous lock ended more than a day ago', async () => {
      mockPrisma.profile.findFirst.mockResolvedValue({
        id: 'u1',
        userCode: 'GRS0000000001',
        passwordHash: 'hash',
        failedLoginCount: 5,
        lockedUntil: new Date(Date.now() - 25 * 60 * 60 * 1000), // lock ended 25 hours ago
        isActive: true,
      });
      mockCredentialService.verifyPassword.mockResolvedValue(false);

      await expect(
        authService.login({ identifier: 'GRS0000000001', password: 'wrong' }),
      ).rejects.toThrow(UnauthorizedException);

      expect(mockPrisma.profile.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: { failedLoginCount: 1, lockedUntil: null },
      });
    });

    it('escalates the lock instead of resetting when failures continue right after a lock', async () => {
      mockPrisma.profile.findFirst.mockResolvedValue({
        id: 'u1',
        userCode: 'GRS0000000001',
        passwordHash: 'hash',
        failedLoginCount: 9,
        lockedUntil: new Date(Date.now() - 60 * 1000), // lock expired 1 minute ago
        isActive: true,
      });
      mockCredentialService.verifyPassword.mockResolvedValue(false);
      mockPrisma.profile.update.mockResolvedValue({ failedLoginCount: 10 });

      await expect(
        authService.login({ identifier: 'GRS0000000001', password: 'wrong' }),
      ).rejects.toThrow(UnauthorizedException);

      // 10 failures -> one hour lock
      const lockCall = mockPrisma.profile.update.mock.calls.find(
        (c: any[]) => c[0]?.data?.lockedUntil instanceof Date,
      );
      expect(lockCall).toBeDefined();
      const ms = lockCall[0].data.lockedUntil.getTime() - Date.now();
      expect(ms).toBeGreaterThan(55 * 60 * 1000);
      expect(ms).toBeLessThanOrEqual(60 * 60 * 1000);
    });
  });

  describe('6. Concurrent Refresh Grace Window (auth.service.ts)', () => {
    let authService: any;
    let mockPrisma: any;

    beforeEach(() => {
      mockPrisma = {
        refreshToken: {
          findFirst: jest.fn(),
          updateMany: jest.fn(),
          update: jest.fn(),
        },
      };
      const mockJwtService = { sign: jest.fn() };
      const mockCredentialService = {};
      const mockConfig = { get: jest.fn().mockReturnValue('secret') };

      const { AuthService } = require('./auth.service');
      authService = new AuthService(
        mockPrisma,
        mockCredentialService,
        mockJwtService,
        mockConfig,
        {} as any,
        {} as any,
      );
    });

    it('does NOT revoke all user sessions if a revoked token is used within 15s grace window', async () => {
      mockPrisma.refreshToken.findFirst.mockResolvedValue({
        id: 'tok1',
        profileId: 'u1',
        tokenHash: 'somehash',
        revokedAt: new Date(Date.now() - 2000), // revoked 2 seconds ago (within 15s grace)
        expiresAt: new Date(Date.now() + 60000),
        profile: { id: 'u1', isActive: true },
      });

      await expect(
        authService.refreshTokens({ refreshToken: 'test-token' }),
      ).rejects.toThrow(UnauthorizedException);

      // Verify that updateMany was NOT called to revoke all sessions
      expect(mockPrisma.refreshToken.updateMany).not.toHaveBeenCalled();
    });

    it('revokes the token family if a revoked token is reused AFTER 15s grace window', async () => {
      mockPrisma.refreshToken.findFirst.mockResolvedValue({
        id: 'tok1',
        profileId: 'u1',
        tokenHash: 'somehash',
        revokedAt: new Date(Date.now() - 30000), // revoked 30 seconds ago (outside grace)
        expiresAt: new Date(Date.now() + 60000),
        profile: { id: 'u1', isActive: true },
      });

      await expect(
        authService.refreshTokens({ refreshToken: 'test-token' }),
      ).rejects.toThrow(UnauthorizedException);

      // The replayed token's whole family is revoked
      expect(mockPrisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: {
          profileId: 'u1',
          revokedAt: null,
          OR: [{ familyId: 'tok1' }, { id: 'tok1' }],
        },
        data: { revokedAt: expect.any(Date) },
      });
    });
  });

  describe('7. VersionGateGuard Header Requirement (version-gate.guard.ts)', () => {
    it('throws HTTP 426 if X-App-Version header is missing', async () => {
      const mockConfigService = {
        getConfig: jest.fn().mockResolvedValue({
          minSupportedVersion: '1.0.0',
          latestVersion: '1.2.0',
          apkDownloadUrl: 'https://example.com/app.apk',
        }),
        compareSemver: jest.fn(),
      };
      const { VersionGateGuard } = require('../config/version-gate.guard');
      const guard = new VersionGateGuard(mockConfigService);

      const mockContext = {
        switchToHttp: () => ({
          getRequest: () => ({
            url: '/v1/households',
            path: '/v1/households',
            headers: {}, // No x-app-version header
          }),
        }),
      };

      try {
        await guard.canActivate(mockContext);
        fail('Expected 426 error');
      } catch (err: any) {
        expect(err.getStatus()).toBe(426);
        expect(err.getResponse().error).toBe('UPGRADE_REQUIRED');
      }
    });

    it('allows Swagger and OpenAPI docs endpoints without X-App-Version', async () => {
      const mockConfigService = {
        getConfig: jest.fn(),
        compareSemver: jest.fn(),
      };
      const { VersionGateGuard } = require('../config/version-gate.guard');
      const guard = new VersionGateGuard(mockConfigService);

      const mockContext = {
        switchToHttp: () => ({
          getRequest: () => ({
            url: '/api/docs',
            path: '/api/docs',
            headers: {},
          }),
        }),
      };

      const result = await guard.canActivate(mockContext);
      expect(result).toBe(true);
    });

    it('allows web admin clients with X-Client-Type: web without X-App-Version', async () => {
      const mockConfigService = {
        getConfig: jest.fn(),
        compareSemver: jest.fn(),
      };
      const { VersionGateGuard } = require('../config/version-gate.guard');
      const guard = new VersionGateGuard(mockConfigService);

      const mockContext = {
        switchToHttp: () => ({
          getRequest: () => ({
            url: '/v1/households',
            path: '/v1/households',
            headers: { 'x-client-type': 'web' },
          }),
        }),
      };

      const result = await guard.canActivate(mockContext);
      expect(result).toBe(true);
    });

    it('rejects outdated X-App-Version even if X-Client-Type: web header is sent', async () => {
      const mockConfigService = {
        getConfig: jest.fn().mockResolvedValue({
          minSupportedVersion: '1.0.0',
        }),
        compareSemver: jest.fn().mockReturnValue(-1),
      };
      const { VersionGateGuard } = require('../config/version-gate.guard');
      const guard = new VersionGateGuard(mockConfigService);

      const mockContext = {
        switchToHttp: () => ({
          getRequest: () => ({
            url: '/v1/households',
            path: '/v1/households',
            headers: {
              'x-client-type': 'web',
              'x-app-version': '0.9.0',
            },
          }),
        }),
      };

      await expect(guard.canActivate(mockContext)).rejects.toMatchObject({
        status: 426,
      });
    });

    it('rejects missing X-App-Version on mobile sync endpoint even if X-Client-Type: web is sent', async () => {
      const mockConfigService = {
        getConfig: jest.fn().mockResolvedValue({
          minSupportedVersion: '1.0.0',
        }),
        compareSemver: jest.fn(),
      };
      const { VersionGateGuard } = require('../config/version-gate.guard');
      const guard = new VersionGateGuard(mockConfigService);

      const mockContext = {
        switchToHttp: () => ({
          getRequest: () => ({
            url: '/v1/sync/changes',
            path: '/v1/sync/changes',
            headers: { 'x-client-type': 'web' },
          }),
        }),
      };

      await expect(guard.canActivate(mockContext)).rejects.toMatchObject({
        status: 426,
      });
    });

    it('lets the dashboard through after the mobile minimum version is raised, but not on sync', async () => {
      const { VersionGateGuard } = require('../config/version-gate.guard');
      const guard = new VersionGateGuard({
        getConfig: jest.fn().mockResolvedValue({ minSupportedVersion: '9.0.0' }),
        compareSemver: jest.fn().mockReturnValue(-1),
      });
      const ctx = (path: string) => ({
        switchToHttp: () => ({
          getRequest: () => ({ path, headers: { 'x-client-type': 'web', 'x-web-version': '1.0.0' } }),
        }),
      });

      await expect(guard.canActivate(ctx('/v1/auth/login'))).resolves.toBe(true);
      await expect(guard.canActivate(ctx('/v1/sync/changes'))).rejects.toMatchObject({ status: 426 });
    });

    const gateFor = () => {
      const { VersionGateGuard } = require('../config/version-gate.guard');
      const { JwtService } = require('@nestjs/jwt');
      const mockConfigService = {
        getConfig: jest.fn().mockResolvedValue({ minSupportedVersion: '1.0.0' }),
        compareSemver: jest.fn(),
      };
      return new VersionGateGuard(mockConfigService, new JwtService());
    };
    const ctxWithToken = (token: string) => ({
      switchToHttp: () => ({
        getRequest: () => ({
          url: '/v1/households',
          path: '/v1/households',
          headers: { 'x-client-type': 'web', authorization: `Bearer ${token}` },
        }),
      }),
    });

    it('rejects missing X-App-Version when a VERIFIED token belongs to a mobile role even if X-Client-Type: web is sent', async () => {
      const prev = process.env.JWT_ACCESS_SECRET;
      process.env.JWT_ACCESS_SECRET = 'gate-test-secret-0123456789abcdef';
      try {
        const jwt = require('jsonwebtoken');
        const token = jwt.sign({ sub: 'user-1', role: 'team_member' }, process.env.JWT_ACCESS_SECRET, { algorithm: 'HS256' });
        await expect(gateFor().canActivate(ctxWithToken(token))).rejects.toMatchObject({ status: 426 });
      } finally {
        process.env.JWT_ACCESS_SECRET = prev;
      }
    });

    it('never trusts claims of an unsigned or forged token (no unverified fallback)', async () => {
      const prev = process.env.JWT_ACCESS_SECRET;
      process.env.JWT_ACCESS_SECRET = 'gate-test-secret-0123456789abcdef';
      try {
        const jwt = require('jsonwebtoken');
        const unsigned = jwt.sign({ sub: 'user-1', role: 'team_member' }, '', { algorithm: 'none' });
        const wrongKey = jwt.sign({ sub: 'user-1', role: 'team_member' }, 'some-other-secret', { algorithm: 'HS256' });
        const hand = `header.${Buffer.from(JSON.stringify({ sub: 'u', role: 'team_member' })).toString('base64')}.sig`;
        // The claims are ignored: the request is treated as an anonymous web call.
        // It cannot read data either way; the auth guard rejects these tokens.
        for (const token of [unsigned, wrongKey, hand]) {
          await expect(gateFor().canActivate(ctxWithToken(token))).resolves.toBe(true);
        }
      } finally {
        process.env.JWT_ACCESS_SECRET = prev;
      }
    });

    it('rejects requests relying on removed spoofable headers (x-client-channel: web, sec-fetch-dest: document)', async () => {
      const mockConfigService = {
        getConfig: jest.fn().mockResolvedValue({
          minSupportedVersion: '1.0.0',
        }),
        compareSemver: jest.fn(),
      };
      const { VersionGateGuard } = require('../config/version-gate.guard');
      const guard = new VersionGateGuard(mockConfigService);

      const mockContext1 = {
        switchToHttp: () => ({
          getRequest: () => ({
            url: '/v1/households',
            path: '/v1/households',
            headers: { 'x-client-channel': 'web' },
          }),
        }),
      };

      const mockContext2 = {
        switchToHttp: () => ({
          getRequest: () => ({
            url: '/v1/households',
            path: '/v1/households',
            headers: { 'sec-fetch-dest': 'document' },
          }),
        }),
      };

      await expect(guard.canActivate(mockContext1)).rejects.toMatchObject({
        status: 426,
      });
      await expect(guard.canActivate(mockContext2)).rejects.toMatchObject({
        status: 426,
      });
    });
  });

  describe('8. Login Rate Limiting (auth.service.ts)', () => {
    it('throttles login when IP rate limit is exceeded', async () => {
      const mockRateLimit = {
        checkRateLimit: jest.fn().mockImplementation((key) => {
          if (key.startsWith('login:ip:')) {
            return Promise.resolve({ allowed: false, retryAfter: 60 });
          }
          return Promise.resolve({ allowed: true });
        }),
        throwThrottled: jest.fn().mockImplementation((retryAfter) => {
          throw new (require('@nestjs/common').HttpException)(
            { statusCode: 429, retryAfter },
            429,
          );
        }),
      };

      const { AuthService } = require('./auth.service');
      const auth = new AuthService(
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        mockRateLimit as any,
      );

      await expect(
        auth.login(
          { identifier: 'GRS1000000001', password: 'Password@1234' },
          '192.168.1.100',
        ),
      ).rejects.toThrow();

      expect(mockRateLimit.throwThrottled).toHaveBeenCalledWith(60);
    });

    it('throttles login when identifier rate limit is exceeded', async () => {
      const mockRateLimit = {
        checkRateLimit: jest.fn().mockImplementation((key) => {
          if (key.startsWith('login:id:')) {
            return Promise.resolve({ allowed: false, retryAfter: 45 });
          }
          return Promise.resolve({ allowed: true });
        }),
        throwThrottled: jest.fn().mockImplementation((retryAfter) => {
          throw new (require('@nestjs/common').HttpException)(
            { statusCode: 429, retryAfter },
            429,
          );
        }),
      };

      const { AuthService } = require('./auth.service');
      const auth = new AuthService(
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        mockRateLimit as any,
      );

      await expect(
        auth.login(
          { identifier: 'GRS1000000001', password: 'Password@1234' },
          '127.0.0.1',
        ),
      ).rejects.toThrow();

      expect(mockRateLimit.throwThrottled).toHaveBeenCalledWith(45);
    });

    it('throttles login when email rate limit is exceeded (Blueprint §3.1)', async () => {
      const mockRateLimit = {
        checkRateLimit: jest.fn().mockImplementation((key) => {
          if (key.startsWith('login:email:')) {
            return Promise.resolve({ allowed: false, retryAfter: 50 });
          }
          return Promise.resolve({ allowed: true });
        }),
        throwThrottled: jest.fn().mockImplementation((retryAfter) => {
          throw new (require('@nestjs/common').HttpException)(
            { statusCode: 429, retryAfter },
            429,
          );
        }),
      };

      const { AuthService } = require('./auth.service');
      const auth = new AuthService(
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        mockRateLimit as any,
      );

      await expect(
        auth.login(
          { identifier: 'user@example.com', password: 'Password@1234' },
          '127.0.0.1',
        ),
      ).rejects.toThrow();

      expect(mockRateLimit.throwThrottled).toHaveBeenCalledWith(50);
    });

    it('throttles login when device rate limit is exceeded (Blueprint §3.1)', async () => {
      const mockRateLimit = {
        checkRateLimit: jest.fn().mockImplementation((key) => {
          if (key.startsWith('login:device:')) {
            return Promise.resolve({ allowed: false, retryAfter: 30 });
          }
          return Promise.resolve({ allowed: true });
        }),
        throwThrottled: jest.fn().mockImplementation((retryAfter) => {
          throw new (require('@nestjs/common').HttpException)(
            { statusCode: 429, retryAfter },
            429,
          );
        }),
      };

      const { AuthService } = require('./auth.service');
      const auth = new AuthService(
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        mockRateLimit as any,
      );

      await expect(
        auth.login(
          {
            identifier: 'GRS1000000001',
            password: 'Password@1234',
            deviceId: 'dev-phone-99',
          },
          '127.0.0.1',
        ),
      ).rejects.toThrow();

      expect(mockRateLimit.throwThrottled).toHaveBeenCalledWith(30);
    });

    it('keys per-ID rate limits on ID plus device, preventing denial of service across devices', async () => {
      const checkedKeys: string[] = [];
      const mockRateLimit = {
        checkRateLimit: jest.fn().mockImplementation((key) => {
          checkedKeys.push(key);
          return Promise.resolve({ allowed: true });
        }),
        throwThrottled: jest.fn(),
      };

      const { AuthService } = require('./auth.service');
      const auth = new AuthService(
        { profile: { findFirst: jest.fn().mockResolvedValue(null) } } as any,
        { verifyPassword: jest.fn().mockResolvedValue(false) } as any,
        {} as any,
        {} as any,
        {} as any,
        mockRateLimit as any,
      );

      try {
        await auth.login(
          {
            identifier: 'GRS1000000001',
            password: 'Password@1234',
            deviceId: 'real-user-phone-1',
          },
          '192.168.1.50',
        );
      } catch (_) { }

      // Key must include device ID to prevent an attacker from locking out real user
      expect(checkedKeys).toContain('login:id:GRS1000000001:real-user-phone-1');
      expect(checkedKeys).toContain('login:device:real-user-phone-1');
    });
  });

  describe('9. Credential Endpoints Cache-Control Headers', () => {
    it('sets Cache-Control: no-store on all initial/reset/reissue password endpoints', () => {
      const { AccountController } = require('../accounts/account.controller');
      const methods = [
        'createAccount',
        'createBulkAccounts',
        'reissuePassword',
        'resetPassword',
        'reissueBatch',
      ];

      for (const method of methods) {
        const headers = Reflect.getMetadata(
          '__headers__',
          AccountController.prototype[method],
        );
        expect(headers).toBeDefined();
        const cacheControl = headers.find(
          (h: any) => h.name === 'Cache-Control',
        );
        expect(cacheControl).toBeDefined();
        expect(cacheControl.value).toBe('no-store');
      }
    });
  });

  describe('10. Helmet Security Headers', () => {
    it('verifies helmet package is imported and configured in main.ts', () => {
      const fs = require('fs');
      const path = require('path');
      const mainContent = fs.readFileSync(
        path.join(__dirname, '../main.ts'),
        'utf8',
      );
      expect(mainContent).toContain("import helmet from 'helmet'");
      expect(mainContent).toContain('app.use(helmet())');
    });

    it('attaches standard security headers when helmet middleware executes', () => {
      const helmet = require('helmet');
      expect(typeof helmet).toBe('function');
      const middleware = helmet();
      expect(typeof middleware).toBe('function');
      const req = {};
      const headers: Record<string, string> = {};
      const res = {
        setHeader: (name: string, val: string) => {
          headers[name.toLowerCase()] = val;
        },
        removeHeader: () => { },
      };
      middleware(req, res, () => { });
      expect(headers['x-content-type-options']).toBe('nosniff');
      expect(headers['x-frame-options']).toBe('SAMEORIGIN');
    });
  });
});

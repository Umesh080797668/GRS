import { Test, TestingModule } from '@nestjs/testing';
import { ReleasesController, CreateReleaseDto } from './releases.controller';
import { ReleasesService } from './releases.service';
import { PrismaService } from '../prisma/prisma.service';
import { Response, Request } from 'express';

describe('Releases (Self-Hosted APK Update System)', () => {
  let controller: ReleasesController;
  let service: ReleasesService;
  let mockPrisma: any;

  beforeEach(async () => {
    mockPrisma = {
      appRelease: {
        findFirst: jest.fn(),
        create: jest.fn(),
      },
      profile: {
        findUnique: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ReleasesController],
      providers: [
        ReleasesService,
        {
          provide: PrismaService,
          useValue: mockPrisma,
        },
      ],
    }).compile();

    controller = module.get<ReleasesController>(ReleasesController);
    service = module.get<ReleasesService>(ReleasesService);
  });

  describe('Step 1 & Step 3: Release Manifest & Endpoints', () => {
    it('GET /v1/releases/latest throws NotFoundException when no release is published', async () => {
      mockPrisma.appRelease.findFirst.mockResolvedValue(null);
      await expect(controller.getLatest()).rejects.toThrow();
    });

    it('GET /v1/releases/latest returns authoritative ReleaseManifest when release exists', async () => {
      mockPrisma.appRelease.findFirst.mockResolvedValue({
        id: 'rel-1',
        version: '1.1.0',
        minSupportedVersion: '1.0.0',
        apkUrl:
          'https://github.com/Umesh080797668/GRS/releases/download/v1.1.0/app-release.apk',
        checksum:
          '436be008aacf19b183fd27fdb75cf885e51cbefe52c5968c7537a66619abf475',
        releaseNotes: 'OTA update system release',
        releasedAt: new Date(),
      });

      const manifest = await controller.getLatest();
      expect(manifest.version).toBe('1.1.0');
      expect(manifest.minSupportedVersion).toBe('1.0.0');
      expect(manifest.sha256).toBe(
        '436be008aacf19b183fd27fdb75cf885e51cbefe52c5968c7537a66619abf475',
      );
      expect(manifest.apkUrl).toContain(
        'github.com/Umesh080797668/GRS/releases',
      );
      expect(manifest.mandatory).toBe(false);
    });

    it('GET /v1/releases/manifest returns identical manifest specification', async () => {
      mockPrisma.appRelease.findFirst.mockResolvedValue({
        id: 'rel-1',
        version: '1.1.0',
        minSupportedVersion: '1.0.0',
        apkUrl:
          'https://github.com/Umesh080797668/GRS/releases/download/v1.1.0/app-release.apk',
        checksum:
          '436be008aacf19b183fd27fdb75cf885e51cbefe52c5968c7537a66619abf475',
        releaseNotes: 'OTA update system release',
        releasedAt: new Date(),
      });

      const manifest = await controller.getManifest();
      expect(manifest.version).toBe('1.1.0');
      expect(manifest.apkUrl).toContain('releases/download');
      expect(manifest.sha256).toBeDefined();
    });

    it('GET /v1/releases/download redirects (302) to GitHub Releases to prevent Vercel 4.5MB payload limit', async () => {
      mockPrisma.appRelease.findFirst.mockResolvedValue({
        id: 'rel-1',
        version: '1.0.1',
        minSupportedVersion: '1.0.0',
        apkUrl:
          'https://github.com/Umesh080797668/GRS/releases/download/v1.0.1/app-release.apk',
        checksum:
          '436be008aacf19b183fd27fdb75cf885e51cbefe52c5968c7537a66619abf475',
        releaseNotes: 'OTA update system release',
        releasedAt: new Date(),
      });

      const redirectMock = jest.fn();
      const mockRes = {
        redirect: redirectMock,
        setHeader: jest.fn(),
        sendFile: jest.fn(),
      } as unknown as Response;

      await controller.downloadApk(mockRes);

      expect(redirectMock).toHaveBeenCalledWith(
        302,
        'https://github.com/Umesh080797668/GRS/releases/download/v1.0.1/app-release.apk',
      );
    });

    it('GET /v1/releases/download throws NotFoundException when binary is not found locally or externally', async () => {
      jest.spyOn(require('fs'), 'existsSync').mockReturnValue(false);

      mockPrisma.appRelease.findFirst.mockResolvedValue({
        id: 'rel-1',
        version: '1.1.0',
        minSupportedVersion: '1.0.0',
        apkUrl: '/v1/releases/download',
        checksum: 'abc',
        releaseNotes: 'test',
        releasedAt: new Date(),
      });

      const mockRes = {
        redirect: jest.fn(),
        setHeader: jest.fn(),
        sendFile: jest.fn(),
      } as unknown as Response;

      await expect(controller.downloadApk(mockRes)).rejects.toThrow();
      jest.restoreAllMocks();
    });
  });

  describe('Step 5: Protect the update process', () => {
    const validSha256 =
      'abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890';
    const validGithubApk =
      'https://github.com/Umesh080797668/GRS/releases/download/v1.0.2/app-release.apk';

    it('POST /v1/releases accepts valid X-Release-Secret header from CI automation', async () => {
      process.env.RELEASE_SECRET = 'ci-super-secret-key-12345';

      const dto: CreateReleaseDto = {
        version: '1.0.2',
        minSupportedVersion: '1.0.0',
        apkUrl: validGithubApk,
        sha256: validSha256,
        releaseNotes: 'Automated patch',
      };

      mockPrisma.appRelease.create.mockResolvedValue({
        id: 'rel-2',
        version: dto.version,
        minSupportedVersion: dto.minSupportedVersion,
        apkUrl: dto.apkUrl,
        checksum: dto.sha256,
        releaseNotes: dto.releaseNotes,
        releasedAt: new Date(),
      });

      const mockReq = {
        headers: {
          'x-release-secret': 'ci-super-secret-key-12345',
        },
      } as unknown as Request;

      const result = await controller.createRelease(dto, mockReq);
      expect(result.version).toBe('1.0.2');
      expect(mockPrisma.appRelease.create).toHaveBeenCalled();
    });

    it('POST /v1/releases rejects unauthenticated request without token or secret', async () => {
      delete process.env.RELEASE_SECRET;

      const dto: CreateReleaseDto = {
        version: '1.0.3',
        minSupportedVersion: '1.0.0',
        apkUrl: validGithubApk,
        sha256: validSha256,
      };

      const mockReq = {
        headers: {},
      } as unknown as Request;

      await expect(controller.createRelease(dto, mockReq)).rejects.toThrow();
    });

    it('POST /v1/releases rejects arbitrary or invalid Authorization header without valid token', async () => {
      delete process.env.RELEASE_SECRET;

      const dto: CreateReleaseDto = {
        version: '1.0.3',
        minSupportedVersion: '1.0.0',
        apkUrl: validGithubApk,
        sha256: validSha256,
      };

      const mockReq = {
        headers: {
          authorization: 'Bearer arbitrary-unverified-junk-token',
        },
      } as unknown as Request;

      await expect(controller.createRelease(dto, mockReq)).rejects.toThrow();
    });

    it('POST /v1/releases rejects non-super_admin roles (e.g. team_member) with ForbiddenException', async () => {
      delete process.env.RELEASE_SECRET;
      process.env.JWT_ACCESS_SECRET =
        'test-jwt-secret-key-for-release-tests-1234';

      const jwt = require('jsonwebtoken');
      const teamMemberToken = jwt.sign(
        { sub: 'member-1', role: 'team_member' },
        process.env.JWT_ACCESS_SECRET,
      );

      const dto: CreateReleaseDto = {
        version: '1.0.3',
        minSupportedVersion: '1.0.0',
        apkUrl: validGithubApk,
        sha256: validSha256,
      };

      const mockReq = {
        headers: {
          authorization: `Bearer ${teamMemberToken}`,
        },
      } as unknown as Request;

      await expect(controller.createRelease(dto, mockReq)).rejects.toThrow();
    });

    it('POST /v1/releases accepts valid super_admin JWT token', async () => {
      delete process.env.RELEASE_SECRET;
      process.env.JWT_ACCESS_SECRET =
        'test-jwt-secret-key-for-release-tests-1234';

      const jwt = require('jsonwebtoken');
      const superAdminToken = jwt.sign(
        { sub: 'admin-1', role: 'super_admin', scope: 'full', tokenVersion: 1 },
        process.env.JWT_ACCESS_SECRET,
      );

      const dto: CreateReleaseDto = {
        version: '1.0.4',
        minSupportedVersion: '1.0.0',
        apkUrl: validGithubApk,
        sha256: validSha256,
      };

      mockPrisma.appRelease.create.mockResolvedValue({
        id: 'rel-4',
        version: dto.version,
        minSupportedVersion: dto.minSupportedVersion,
        apkUrl: dto.apkUrl,
        checksum: dto.sha256,
        releasedAt: new Date(),
      });

      const mockReq = {
        headers: {
          authorization: `Bearer ${superAdminToken}`,
        },
      } as unknown as Request;

      mockPrisma.profile.findUnique.mockResolvedValue({
        id: 'admin-1',
        role: 'super_admin',
        isActive: true,
        tokenVersion: 1,
      });

      const res = await controller.createRelease(dto, mockReq);
      expect(res.version).toBe('1.0.4');
    });

    it('POST /v1/releases rejects super_admin JWT if account is deactivated in database', async () => {
      delete process.env.RELEASE_SECRET;
      process.env.JWT_ACCESS_SECRET =
        'test-jwt-secret-key-for-release-tests-1234';

      const jwt = require('jsonwebtoken');
      const superAdminToken = jwt.sign(
        { sub: 'admin-1', role: 'super_admin', scope: 'full', tokenVersion: 1 },
        process.env.JWT_ACCESS_SECRET,
      );

      const dto: CreateReleaseDto = {
        version: '1.0.4',
        minSupportedVersion: '1.0.0',
        apkUrl: validGithubApk,
        sha256: validSha256,
      };

      mockPrisma.profile.findUnique.mockResolvedValue({
        id: 'admin-1',
        role: 'super_admin',
        isActive: false, // Deactivated!
        tokenVersion: 1,
      });

      const mockReq = {
        headers: {
          authorization: `Bearer ${superAdminToken}`,
        },
      } as unknown as Request;

      await expect(
        controller.createRelease(dto, mockReq),
      ).rejects.toMatchObject({
        response: {
          code: 'ACCOUNT_DEACTIVATED',
        },
      });
    });

    it('POST /v1/releases rejects super_admin JWT if tokenVersion has been incremented (session revoked)', async () => {
      delete process.env.RELEASE_SECRET;
      process.env.JWT_ACCESS_SECRET =
        'test-jwt-secret-key-for-release-tests-1234';

      const jwt = require('jsonwebtoken');
      const superAdminToken = jwt.sign(
        { sub: 'admin-1', role: 'super_admin', scope: 'full', tokenVersion: 1 },
        process.env.JWT_ACCESS_SECRET,
      );

      const dto: CreateReleaseDto = {
        version: '1.0.4',
        minSupportedVersion: '1.0.0',
        apkUrl: validGithubApk,
        sha256: validSha256,
      };

      mockPrisma.profile.findUnique.mockResolvedValue({
        id: 'admin-1',
        role: 'super_admin',
        isActive: true,
        tokenVersion: 2, // Incremented!
      });

      const mockReq = {
        headers: {
          authorization: `Bearer ${superAdminToken}`,
        },
      } as unknown as Request;

      await expect(
        controller.createRelease(dto, mockReq),
      ).rejects.toMatchObject({
        response: {
          code: 'AUTH_INVALID',
        },
      });
    });

    it('POST /v1/releases rejects super_admin JWT if scope is restricted (e.g. change-password)', async () => {
      delete process.env.RELEASE_SECRET;
      process.env.JWT_ACCESS_SECRET =
        'test-jwt-secret-key-for-release-tests-1234';

      const jwt = require('jsonwebtoken');
      const restrictedToken = jwt.sign(
        { sub: 'admin-1', role: 'super_admin', scope: 'change-password', tokenVersion: 1 },
        process.env.JWT_ACCESS_SECRET,
      );

      const dto: CreateReleaseDto = {
        version: '1.0.4',
        minSupportedVersion: '1.0.0',
        apkUrl: validGithubApk,
        sha256: validSha256,
      };

      const mockReq = {
        headers: {
          authorization: `Bearer ${restrictedToken}`,
        },
      } as unknown as Request;

      await expect(
        controller.createRelease(dto, mockReq),
      ).rejects.toMatchObject({
        response: {
          code: 'SCOPE_RESTRICTED',
        },
      });
    });

    it('POST /v1/releases rejects release if apkUrl is not in official host allowlist', async () => {
      process.env.RELEASE_SECRET = 'ci-secret';

      const dto: CreateReleaseDto = {
        version: '1.0.5',
        minSupportedVersion: '1.0.0',
        apkUrl: 'https://evil-phishing-host.com/fake-release.apk',
        sha256: validSha256,
      };

      const mockReq = {
        headers: {
          'x-release-secret': 'ci-secret',
        },
      } as unknown as Request;

      await expect(controller.createRelease(dto, mockReq)).rejects.toThrow();
    });

    it('POST /v1/releases rejects release if github repository path is not Umesh080797668/GRS', async () => {
      process.env.RELEASE_SECRET = 'ci-secret';

      const dto: CreateReleaseDto = {
        version: '1.0.5',
        minSupportedVersion: '1.0.0',
        apkUrl:
          'https://github.com/AttackerRepo/GRS/releases/download/v1.0.0/app.apk',
        sha256: validSha256,
      };

      const mockReq = {
        headers: {
          'x-release-secret': 'ci-secret',
        },
      } as unknown as Request;

      await expect(controller.createRelease(dto, mockReq)).rejects.toThrow();
    });

    it('POST /v1/releases rejects release if checksum is missing or invalid format', async () => {
      process.env.RELEASE_SECRET = 'ci-secret';

      const dto: CreateReleaseDto = {
        version: '1.0.6',
        minSupportedVersion: '1.0.0',
        apkUrl: validGithubApk,
        sha256: 'not-a-64-character-sha256',
      };

      const mockReq = {
        headers: {
          'x-release-secret': 'ci-secret',
        },
      } as unknown as Request;

      await expect(controller.createRelease(dto, mockReq)).rejects.toThrow();
    });
  });

  describe('Comprehensive Update Checking & Auto-Sync', () => {
    it('returns isLatest: true and isUpdateAvailable: false when client version matches latest release', async () => {
      mockPrisma.appRelease.findFirst.mockResolvedValue({
        id: 'rel-1',
        version: '1.1.0',
        minSupportedVersion: '1.0.0',
        apkUrl:
          'https://github.com/Umesh080797668/GRS/releases/download/v1.1.0/app-release.apk',
        checksum: 'checksum123',
        releaseNotes: 'v1.1.0 changes',
        releasedAt: new Date(),
      });

      const manifest = await controller.getLatest('1.1.0');
      expect(manifest.version).toBe('1.1.0');
      expect(manifest.isUpdateAvailable).toBe(false);
      expect(manifest.isLatest).toBe(true);
      expect(manifest.message).toBe('You are already up to date.');
    });

    it('returns isUpdateAvailable: true when client version is older than latest release', async () => {
      mockPrisma.appRelease.findFirst.mockResolvedValue({
        id: 'rel-1',
        version: '1.1.0',
        minSupportedVersion: '1.0.0',
        apkUrl:
          'https://github.com/Umesh080797668/GRS/releases/download/v1.1.0/app-release.apk',
        checksum: 'checksum123',
        releaseNotes: 'v1.1.0 changes',
        releasedAt: new Date(),
      });

      const manifest = await controller.getLatest('1.0.0');
      expect(manifest.version).toBe('1.1.0');
      expect(manifest.isUpdateAvailable).toBe(true);
      expect(manifest.isLatest).toBe(false);
      expect(manifest.message).toBe('Update v1.1.0 is available.');
    });

    it('reassures client with isLatest: true when no release exists in DB but client version is passed', async () => {
      mockPrisma.appRelease.findFirst.mockResolvedValue(null);

      const manifest = await controller.getLatest('1.0.0');
      expect(manifest.version).toBe('1.0.0');
      expect(manifest.isUpdateAvailable).toBe(false);
      expect(manifest.isLatest).toBe(true);
      expect(manifest.message).toBe('You are already up to date.');
    });

    it('GET /v1/releases/check returns full update status structure', async () => {
      mockPrisma.appRelease.findFirst.mockResolvedValue({
        id: 'rel-1',
        version: '1.1.0',
        minSupportedVersion: '1.0.0',
        apkUrl:
          'https://github.com/Umesh080797668/GRS/releases/download/v1.1.0/app-release.apk',
        checksum: 'checksum123',
        releaseNotes: 'v1.1.0 changes',
        releasedAt: new Date(),
      });

      const check = await controller.checkUpdate('1.0.0');
      expect(check.isUpdateAvailable).toBe(true);
      expect(check.currentVersion).toBe('1.0.0');
      expect(check.latestVersion).toBe('1.1.0');
      expect(check.message).toBe('Update v1.1.0 is available.');
    });
  });
});

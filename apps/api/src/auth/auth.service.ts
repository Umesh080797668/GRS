import { refreshTokenPrefix, isTraining } from '../common/env/app-env';
import {
  Injectable,
  UnauthorizedException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
  Logger,
  Optional,
} from '@nestjs/common';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CredentialService } from './credential.service';
import { EmailService } from '../email/email.service';
import { RateLimitService } from '../config/rate-limit.service';
import { AppConfigService } from '../config/app-config.service';
import { SessionActivityService } from './session-activity.service';
import { GrsValidators } from '../common/validators/grs-validators';
import { UserRole } from '../common/scope/scope.types';
import { LoginDto } from './dto/login.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { SwitchAreaDto } from './dto/switch-area.dto';
import { SecurityEventsService } from '../common/security/security-events.service';
import { PasswordPolicyService } from '../common/security/password-policy.service';
import { DeviceTrackingService } from '../common/security/device-tracking.service';
import { MfaService, MfaChallenge } from './mfa/mfa.service';

import { assertClientChannelAllowed } from './client-channel.policy';
import {
  enforceLoginRateLimits,
  enforceProfileRateLimits,
} from './login-rate-limits';
import {
  MOBILE_REFRESH_TTL_MS,
  MOBILE_ROTATION_REUSE_WINDOW_MS,
  WEB_REFRESH_TTL_MS,
} from './auth.constants';
import { LOCK_DECAY_MS, lockDurationMs } from './auth-lockout';
import type { AuthSession, ClientContext, LoginResult } from './auth.types';

// Re-exported so existing imports from './auth.service' keep working.
export { lockDurationMs };
export type { AuthSession, ClientContext, LoginResult };

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  // Fallback dummy hash to prevent timing-based user enumeration attacks (Invariant 14)
  private static readonly DUMMY_HASH =
    process.env.NODE_ENV === 'test'
      ? '$argon2id$v=19$m=1024,t=1,p=1$63DNh8tIO+OXs9dMrTXYkw$6XuPraQ129LdwF5c3Dozgo7QxpieGmv1PLOX0BjnyjU'
      : '$argon2id$v=19$m=32768,t=2,p=2$PCH/SUt3YMNC8/qnCRijvA$Cuw1+IShJzEuWjILkokIT2XnzXYW1cUf6qBB64fWLC8';

  constructor(
    private readonly prisma: PrismaService,
    private readonly credentialService: CredentialService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly emailService: EmailService,
    private readonly rateLimitService: RateLimitService,
    @Optional()
    private readonly sessionActivityService?: SessionActivityService,
    @Optional()
    private readonly appConfigService?: AppConfigService,
    @Optional()
    private readonly securityEvents?: SecurityEventsService,
    @Optional()
    private readonly passwordPolicy?: PasswordPolicyService,
    @Optional()
    private readonly deviceTracking?: DeviceTrackingService,
    @Optional()
    private readonly mfaService?: MfaService,
  ) { }

  private async runActivitySafe(
    action: string,
    fn: (() => Promise<unknown> | undefined) | undefined,
  ): Promise<void> {
    if (!fn) return;
    try {
      await fn();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Session activity ${action} skipped: ${message}`);
    }
  }

  /**
   * Normalizes login identifier (GRS ID -> uppercase, Email -> lowercase).
   */
  normalizeIdentifier(raw: string): { type: 'code' | 'email'; value: string } {
    if (!raw || typeof raw !== 'string') {
      throw new BadRequestException('Identifier must be a string');
    }
    const trimmed = raw.trim();
    if (trimmed.includes('@')) {
      return { type: 'email', value: trimmed.toLowerCase() };
    }
    if (
      /^GRS\d{10}$/i.test(trimmed) ||
      trimmed.toUpperCase().startsWith('GRS')
    ) {
      return { type: 'code', value: trimmed.toUpperCase() };
    }
    return { type: 'email', value: trimmed.toLowerCase() };
  }

  /**
   * Authenticates user with uniform failure semantics (Invariant 14).
   * Supports GRS ID and verified email addresses.
   */
  async login(
    dto: LoginDto,
    ip: string = '127.0.0.1',
    clientType?: string,
    userAgent?: string,
  ): Promise<LoginResult> {
    if (
      !dto ||
      typeof dto.identifier !== 'string' ||
      typeof dto.password !== 'string'
    ) {
      throw new BadRequestException('Invalid credentials payload');
    }
    const cleanIp = (ip || '127.0.0.1').trim();
    const cleanDeviceId =
      typeof dto.deviceId === 'string' ? dto.deviceId.trim() : undefined;
    const deviceSuffix = cleanDeviceId ? `:${cleanDeviceId}` : `:${cleanIp}`;
    const { type, value } = this.normalizeIdentifier(dto.identifier);

    await enforceLoginRateLimits(this.rateLimitService, {
      type,
      value,
      cleanIp,
      cleanDeviceId,
      deviceSuffix,
    });

    const profile = await this.prisma.profile.findFirst({
      where:
        type === 'code'
          ? { userCode: { equals: value } }
          : { email: { equals: value } },
    });

    if (profile) {
      await enforceProfileRateLimits(
        this.rateLimitService,
        profile,
        type,
        deviceSuffix,
      );
    }

    if (!profile) {
      // Execute dummy verify to ensure equal timing without user enumeration
      await this.credentialService.verifyPassword(
        AuthService.DUMMY_HASH,
        dto.password,
      );
      throw new UnauthorizedException({
        code: 'AUTH_INVALID',
        message_key: 'errors.auth.invalid_credentials',
      });
    }

    const now = new Date();
    // Check account lockout - run dummy hash to eliminate timing difference (Invariant 14)
    if (profile.lockedUntil && profile.lockedUntil > now) {
      await this.credentialService.verifyPassword(
        AuthService.DUMMY_HASH,
        dto.password,
      );
      throw new UnauthorizedException({
        code: 'AUTH_INVALID',
        message_key: 'errors.auth.invalid_credentials',
      });
    }

    const isLockExpired = Boolean(
      profile.lockedUntil && profile.lockedUntil <= now,
    );

    // Verify password (trimmed consistently with changePassword)
    const cleanPassword = dto.password.trim();
    const isPasswordValid = await this.credentialService.verifyPassword(
      profile.passwordHash,
      cleanPassword,
    );

    if (!isPasswordValid) {
      await this.recordFailedPassword(
        profile,
        now,
        isLockExpired,
        cleanIp,
        userAgent,
      );
    }

    await this.assertLoginAllowed(profile, clientType, dto);

    // Reset failed counter and record last login
    const signedInAt = new Date();
    await this.prisma.profile.update({
      where: { id: profile.id },
      data: {
        failedLoginCount: 0,
        lockedUntil: null,
        lastLoginAt: signedInAt,
        lastActiveAt: signedInAt,
      },
    });

    // Handle First-Sign-in Scope Restriction
    if (profile.mustChangePassword) {
      return this.issueFirstSignInToken(profile);
    }

    // Second factor for privileged roles / enrolled users (RFC 6238 TOTP)
    const challenge = await this.mfaService?.challengeFor(profile);
    if (challenge) {
      return challenge;
    }

    // Standard Login Session
    const session = await this.generateAuthSession(
      profile,
      dto.deviceId,
      undefined,
      { clientType, ip: cleanIp, userAgent },
    );
    await this.runActivitySafe('recordLoginSession', () =>
      this.sessionActivityService?.recordLoginSession({
        profileId: profile.id,
        clientType,
        deviceId: dto.deviceId,
        now: signedInAt,
      }),
    );
    await this.deviceTracking?.noteLogin({
      profile,
      clientType,
      deviceId: dto.deviceId,
      ip: cleanIp,
      userAgent,
    });
    return session;
  }

  /** Counts a wrong password, applies the progressive lock and records the security events. */
  private async countFailedPassword(
    profile: Awaited<ReturnType<PrismaService['profile']['findFirstOrThrow']>>,
    now: Date,
    isLockExpired: boolean,
    cleanIp: string,
    userAgent: string | undefined,
  ): Promise<void> {
    // A lock that ended long ago no longer counts against the user.
    const staleLock =
      isLockExpired &&
      profile.lockedUntil !== null &&
      now.getTime() - profile.lockedUntil.getTime() > LOCK_DECAY_MS;
    let failedCount: number;
    if (staleLock) {
      await this.prisma.profile.update({
        where: { id: profile.id },
        data: { failedLoginCount: 1, lockedUntil: null },
      });
      failedCount = 1;
    } else {
      // Atomic increment of failed attempts with RETURNING, then decide the lock
      const updated = await this.prisma.profile.update({
        where: { id: profile.id },
        data: { failedLoginCount: { increment: 1 } },
        select: { failedLoginCount: true },
      });
      failedCount = updated.failedLoginCount;
      // Training accounts are shared: one trainee's typing mistakes must not lock out the whole room.
      const lockMs = isTraining() ? 0 : lockDurationMs(failedCount);
      if (lockMs > 0) {
        await this.prisma.profile.update({
          where: { id: profile.id },
          data: { lockedUntil: new Date(Date.now() + lockMs) },
        });
        await this.securityEvents?.record({
          type: 'account_locked',
          profileId: profile.id,
          ip: cleanIp,
          userAgent,
          meta: { failedCount, lockMinutes: Math.round(lockMs / 60000) },
        });
        if (profile.email) {
          void this.emailService
            .sendSecurityNotice?.(
              profile.email,
              'Your GRS account was temporarily locked',
              `After ${failedCount} failed sign-in attempts your GRS account was locked for ${Math.round(lockMs / 60000)} minutes. If this was not you, contact your administrator and change your password once you can sign in.`,
            )
            ?.catch(() => undefined);
        }
      }
    }
    await this.securityEvents?.record({
      type: 'login_failed',
      profileId: profile.id,
      ip: cleanIp,
      userAgent,
      meta: { failedCount },
    });
  }

  /**
   * Counts a wrong password, applies the progressive lock, records the security events and always throws
   * AUTH_INVALID (the same answer as an unknown account, to avoid user enumeration).
   */
  private async recordFailedPassword(
    profile: Awaited<ReturnType<PrismaService['profile']['findFirstOrThrow']>>,
    now: Date,
    isLockExpired: boolean,
    cleanIp: string,
    userAgent: string | undefined,
  ): Promise<never> {
    await this.countFailedPassword(
      profile,
      now,
      isLockExpired,
      cleanIp,
      userAgent,
    );
    throw new UnauthorizedException({
      code: 'AUTH_INVALID',
      message_key: 'errors.auth.invalid_credentials',
    });
  }

  /** Active account, platform lock, client channel and initial-password expiry (Decision C14). */
  private async assertLoginAllowed(
    profile: Awaited<ReturnType<PrismaService['profile']['findFirstOrThrow']>>,
    clientType: string | undefined,
    dto: LoginDto,
  ): Promise<void> {
    // Check account active state
    if (!profile.isActive) {
      throw new UnauthorizedException({
        code: 'ACCOUNT_DEACTIVATED',
        message_key: 'errors.auth.deactivated',
      });
    }

    if (this.appConfigService) {
      const lockStatus = await this.appConfigService.getPlatformLockStatus({
        gnId: profile.gnId ?? undefined,
        dsId: profile.dsId ?? undefined,
        districtId: profile.districtId ?? undefined,
        role: profile.role,
      });
      if (lockStatus.locked) {
        throw new UnauthorizedException({
          code: 'PLATFORM_LOCKED',
          message_key: 'errors.auth.platform_locked',
          reason: lockStatus.reason,
        });
      }
    }

    this.assertClientChannelAllowed(
      profile.role,
      clientType,
      (dto as any).clientType,
    );

    // Check initial password expiry (Decision C14)
    if (
      profile.mustChangePassword &&
      profile.passwordExpiresAt &&
      profile.passwordExpiresAt < new Date()
    ) {
      throw new UnauthorizedException({
        code: 'PASSWORD_EXPIRED',
        message_key: 'errors.auth.initial_password_expired',
      });
    }
  }

  /** First sign-in: a short-lived token that may only be used to change the initial password. */
  private async issueFirstSignInToken(
    profile: Awaited<ReturnType<PrismaService['profile']['findFirstOrThrow']>>,
  ): Promise<LoginResult> {
    const limitedToken = this.jwtService.sign(
      {
        sub: profile.id,
        role: profile.role,
        scope: 'change-password',
        tokenVersion: profile.tokenVersion,
      },
      { expiresIn: '15m' } as JwtSignOptions,
    );

    let platformLocked = false;
    let lockReason: string | undefined = undefined;
    if (this.appConfigService) {
      const lockStatus = await this.appConfigService.getPlatformLockStatus({
        gnId: profile.gnId ?? undefined,
        dsId: profile.dsId ?? undefined,
        districtId: profile.districtId ?? undefined,
        role: profile.role,
      });
      platformLocked = lockStatus.locked;
      lockReason = lockStatus.reason;
    }

    const sanitized: any = this.sanitizeProfile(profile);
    sanitized.platformLocked = platformLocked;
    sanitized.lockReason = lockReason;

    return {
      mustChangePassword: true as const,
      accessToken: limitedToken,
      user: sanitized,
      profile: sanitized,
      platformLocked,
      lockReason,
    };
  }

  /**
   * Issues the full session once the second factor has been verified
   * (or enrolled). Called by the MFA controller with a validated mfaToken subject.
   */
  async issueSessionAfterMfa(
    profileId: string,
    opts: { deviceId?: string; clientType?: string } & ClientContext,
  ): Promise<AuthSession> {
    const profile = await this.prisma.profile.findUnique({
      where: { id: profileId },
    });
    if (!profile || !profile.isActive) {
      throw new UnauthorizedException({
        code: 'AUTH_INVALID',
        message_key: 'errors.auth.invalid_user',
      });
    }
    this.assertClientChannelAllowed(profile.role, opts.clientType);
    const session = await this.generateAuthSession(
      profile,
      opts.deviceId,
      undefined,
      {
        clientType: opts.clientType,
        ip: opts.ip,
        userAgent: opts.userAgent,
      },
    );
    await this.runActivitySafe('recordLoginSessionAfterMfa', () =>
      this.sessionActivityService?.recordLoginSession({
        profileId: profile.id,
        clientType: opts.clientType,
        deviceId: opts.deviceId,
      }),
    );
    await this.deviceTracking?.noteLogin({
      profile,
      clientType: opts.clientType,
      deviceId: opts.deviceId,
      ip: opts.ip,
      userAgent: opts.userAgent,
    });
    return session;
  }

  /**
   * Forces password change on first sign-in or user-requested change.
   * Clears must_change_password and increments token_version to kill stale sessions.
   */
  /** Re-checks the password of a signed-in user. Wrong guesses count toward the sign-in lockout. */
  async assertPassword(userId: string, password: string, ctx?: { ip?: string; userAgent?: string }): Promise<void> {
    const profile = await this.prisma.profile.findUnique({ where: { id: userId } });
    if (!profile || !profile.isActive) {
      throw new UnauthorizedException({ code: 'AUTH_INVALID', message_key: 'errors.auth.invalid_user' });
    }
    const now = new Date();
    if (profile.lockedUntil && profile.lockedUntil > now) {
      throw new BadRequestException({
        code: 'ACCOUNT_LOCKED',
        message_key: 'errors.auth.account_locked',
        message: 'Too many incorrect attempts. Please try again later.',
      });
    }
    if (await this.credentialService.verifyPassword(profile.passwordHash, (password || '').trim())) return;
    await this.countFailedPassword(profile, now, Boolean(profile.lockedUntil), ctx?.ip ?? '', ctx?.userAgent);
    // 400, not 401, so the signed-in client is not logged out.
    throw new BadRequestException({ code: 'VALIDATION_FAILED', message_key: 'errors.auth.wrong_current_password' });
  }

  async changePassword(
    userId: string,
    dto: ChangePasswordDto,
    clientType?: string,
    deviceId?: string,
    ctx?: ClientContext,
  ): Promise<AuthSession | MfaChallenge> {
    if (typeof userId !== 'string' || !userId.trim()) {
      throw new UnauthorizedException({
        code: 'AUTH_INVALID',
        message_key: 'errors.auth.invalid_user',
      });
    }
    const cleanUserId = userId.trim();
    const profile = await this.prisma.profile.findUnique({
      where: { id: cleanUserId },
    });

    if (!profile || !profile.isActive) {
      throw new UnauthorizedException({
        code: 'AUTH_INVALID',
        message_key: 'errors.auth.invalid_user',
      });
    }

    // Guesses here count toward the same lockout as sign-in. Answered with 400,
    // not 401, so the signed-in client is not logged out.
    const now = new Date();
    if (profile.lockedUntil && profile.lockedUntil > now) {
      throw new BadRequestException({
        code: 'ACCOUNT_LOCKED',
        message_key: 'errors.auth.account_locked',
        message: 'Too many incorrect attempts. Please try again later.',
      });
    }

    const cleanCurrent = (dto.currentPassword || '').trim();
    const currentValid = await this.credentialService.verifyPassword(
      profile.passwordHash,
      cleanCurrent,
    );

    if (!currentValid) {
      await this.countFailedPassword(
        profile,
        now,
        Boolean(profile.lockedUntil),
        ctx?.ip ?? '',
        ctx?.userAgent,
      );
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message_key: 'errors.auth.wrong_current_password',
      });
    }

    // Validate new password rules (Appendix A)
    const cleanNew = (dto.newPassword || '').trim();

    // Reject previous password
    if (cleanNew === cleanCurrent) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message_key: 'errors.auth.password_same_as_previous',
        message: 'New password cannot be the same as previous password',
      });
    }

    // Reject common passwords and enforce length (Appendix A)
    const passwordValidation = GrsValidators.validatePassword(cleanNew);
    if (!passwordValidation.isValid) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message_key:
          passwordValidation.error === 'common_password'
            ? 'errors.auth.password_common'
            : 'errors.auth.password_too_short',
        message:
          passwordValidation.error === 'common_password'
            ? 'Password is too common and easily guessed'
            : 'Password must be at least 8 characters long',
      });
    }

    if (
      cleanNew === profile.userCode ||
      (profile.email && cleanNew.toLowerCase() === profile.email.toLowerCase())
    ) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message_key: 'errors.auth.password_same_as_id',
      });
    }

    await this.assertNotBreached(cleanNew, profile.id, ctx);

    const newHash = await this.credentialService.hashUserPassword(cleanNew);

    // A forced change happens on a token that never passed the second factor. For an
    // enrolled user nothing is saved until the code is verified, so the temporary
    // password alone cannot replace the password and lock the owner out.
    if (profile.mustChangePassword) {
      const gate = await this.mfaService?.challengeFor(profile, newHash);
      if (gate && 'mfaRequired' in gate) return gate;
    }

    const updated = await this.prisma.profile.update({
      where: { id: userId },
      data: {
        passwordHash: newHash,
        mustChangePassword: false,
        passwordExpiresAt: null,
        passwordChangedAt: new Date(),
        failedLoginCount: 0,
        lockedUntil: null,
        tokenVersion: profile.tokenVersion + 1,
      },
    });

    // Revoke all existing refresh tokens (and clear replacedBy so rotated mobile tokens cannot be replayed)
    await this.prisma.refreshToken.updateMany({
      where: { profileId: userId },
      data: { revokedAt: new Date(), replacedBy: null },
    });

    await this.runActivitySafe('endSessionsOnPasswordChange', () =>
      this.sessionActivityService?.endSessions({
        profileId: userId,
        reason: 'password_reset',
        all: true,
      }),
    );

    await this.securityEvents?.record({
      type: 'password_changed',
      profileId: userId,
      ip: ctx?.ip,
      userAgent: ctx?.userAgent,
    });

    // A forced change happens on a restricted token that never passed the second
    // factor, so it must still be completed. A voluntary change from a full session
    // already did.
    const challenge = profile.mustChangePassword
      ? await this.mfaService?.challengeFor(updated)
      : null;
    if (challenge) {
      return challenge;
    }

    const session = await this.generateAuthSession(
      updated,
      deviceId,
      undefined,
      { clientType, ip: ctx?.ip, userAgent: ctx?.userAgent },
    );
    await this.runActivitySafe('recordLoginSessionAfterPasswordChange', () =>
      this.sessionActivityService?.recordLoginSession({
        profileId: userId,
        clientType,
        deviceId,
      }),
    );
    return session;
  }

  /** Saves a first-sign-in password that was held back until the second factor passed. */
  async applyPendingPassword(
    userId: string,
    passwordHash: string,
    tokenVersion: number,
    ctx?: ClientContext,
  ): Promise<void> {
    const { count } = await this.prisma.profile.updateMany({
      where: { id: userId, tokenVersion },
      data: {
        passwordHash,
        mustChangePassword: false,
        passwordExpiresAt: null,
        passwordChangedAt: new Date(),
        failedLoginCount: 0,
        lockedUntil: null,
        tokenVersion: tokenVersion + 1,
      },
    });
    if (count !== 1) {
      throw new UnauthorizedException({
        code: 'MFA_TOKEN_INVALID',
        message_key: 'errors.auth.mfa_token_invalid',
      });
    }
    await this.prisma.refreshToken.updateMany({
      where: { profileId: userId },
      data: { revokedAt: new Date(), replacedBy: null },
    });
    await this.runActivitySafe('endSessionsOnPasswordChange', () =>
      this.sessionActivityService?.endSessions({
        profileId: userId,
        reason: 'password_reset',
        all: true,
      }),
    );
    await this.securityEvents?.record({
      type: 'password_changed',
      profileId: userId,
      ip: ctx?.ip,
      userAgent: ctx?.userAgent,
    });
  }

  /** Owner of a refresh token (by hash); used by the cookie sign-out endpoint. */
  async profileIdOfRefreshHash(tokenHash: string): Promise<string | undefined> {
    const row = await this.prisma.refreshToken.findFirst({
      where: { tokenHash },
      select: { profileId: true },
    });
    return row?.profileId;
  }

  /** Rejects passwords that appear in public breach corpuses (k-anonymity check). */
  private async assertNotBreached(
    password: string,
    profileId: string,
    ctx?: ClientContext,
  ): Promise<void> {
    if (!this.passwordPolicy) return;
    if (await this.passwordPolicy.isBreached(password)) {
      await this.securityEvents?.record({
        type: 'password_breached_rejected',
        profileId,
        ip: ctx?.ip,
        userAgent: ctx?.userAgent,
      });
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message_key: 'errors.auth.password_breached',
        message:
          'This password appears in known data breaches. Please choose a different one.',
      });
    }
  }

  /**
   * Rotates refresh tokens with reuse detection.
   */
  async refreshTokens(
    dto: RefreshTokenDto,
    clientType?: string,
    ctx?: ClientContext,
  ): Promise<AuthSession> {
    if (
      !dto ||
      typeof dto.refreshToken !== 'string' ||
      !dto.refreshToken.trim()
    ) {
      throw new UnauthorizedException({
        code: 'AUTH_INVALID',
        message_key: 'errors.auth.invalid_refresh_token',
      });
    }
    const tokenHash = crypto
      .createHash('sha256')
      .update(dto.refreshToken.trim())
      .digest('hex');

    const tokenRecord = await this.prisma.refreshToken.findFirst({
      where: { tokenHash: { equals: tokenHash } },
      include: { profile: true },
    });

    if (!tokenRecord) {
      throw new UnauthorizedException({
        code: 'AUTH_INVALID',
        message_key: 'errors.auth.invalid_refresh_token',
      });
    }

    const isMobileClient = clientType === 'mobile';
    const wasRotated =
      !!tokenRecord.replacedBy && tokenRecord.replacedBy.length > 0;
    const rotatedAgeMs = tokenRecord.revokedAt
      ? Date.now() - tokenRecord.revokedAt.getTime()
      : Number.POSITIVE_INFINITY;
    // Mobile: re-presenting a token that was only rotated is a retry, not theft.
    const isBenignMobileRetry =
      isMobileClient &&
      wasRotated &&
      !!tokenRecord.deviceId &&
      rotatedAgeMs < MOBILE_ROTATION_REUSE_WINDOW_MS &&
      tokenRecord.profile?.isActive === true;

    // Detect token reuse
    if (!isBenignMobileRetry && (tokenRecord.revokedAt || wasRotated)) {
      const gracePeriodMs = 15 * 1000;
      const isWithinGraceWindow =
        tokenRecord.revokedAt &&
        Date.now() - tokenRecord.revokedAt.getTime() < gracePeriodMs;

      if (isWithinGraceWindow) {
        // Concurrent refresh race within grace window: reject this request without revoking all sessions
        throw new UnauthorizedException({
          code: 'AUTH_INVALID',
          message_key: 'errors.auth.refresh_token_revoked',
        });
      }

      // Security incident: an old token of this family was replayed. Revoke the whole
      // family (every descendant of the original sign-in), leave other devices alone.
      const familyId = tokenRecord.familyId ?? tokenRecord.id;
      await this.prisma.refreshToken.updateMany({
        where: {
          profileId: tokenRecord.profileId,
          revokedAt: null,
          OR: [{ familyId }, { id: familyId }],
        },
        data: { revokedAt: new Date() },
      });
      // Already rotated rows too, so none can be replayed as a mobile retry.
      await this.prisma.refreshToken.updateMany({
        where: {
          profileId: tokenRecord.profileId,
          OR: [{ familyId }, { id: familyId }],
        },
        data: { replacedBy: null },
      });
      await this.securityEvents?.record({
        type: 'refresh_token_reuse',
        profileId: tokenRecord.profileId,
        ip: ctx?.ip,
        userAgent: ctx?.userAgent,
        meta: { familyId, clientType },
      });
      throw new UnauthorizedException({
        code: 'AUTH_INVALID',
        message_key: 'errors.auth.token_reuse_detected',
      });
    }

    // Check expiration. The createdAt test also ends tokens that were issued
    // with the earlier 10-year lifetime.
    const idleTooLong =
      isMobileClient &&
      !!tokenRecord.createdAt &&
      Date.now() - tokenRecord.createdAt.getTime() > MOBILE_REFRESH_TTL_MS;
    if (tokenRecord.expiresAt < new Date() || idleTooLong) {
      throw new UnauthorizedException({
        code: 'AUTH_INVALID',
        message_key: 'errors.auth.refresh_token_expired',
      });
    }

    const profile = tokenRecord.profile;
    if (!profile.isActive) {
      throw new UnauthorizedException({
        code: 'ACCOUNT_DEACTIVATED',
        message_key: 'errors.auth.deactivated',
      });
    }

    this.assertClientChannelAllowed(profile.role, clientType);

    // Revoke current token and issue new pair (preserve deviceId if not explicitly provided)
    const deviceId = dto.deviceId || tokenRecord.deviceId;

    // Preserve active area assignment on refresh (Decision C20 / Multi-GN architecture)
    let activeAreaOverride:
      | { gnId?: string; teamId?: string; dsId?: string; districtId?: string }
      | undefined = undefined;
    const activeGnId = (tokenRecord as any).activeGnId;
    const activeTeamId = (tokenRecord as any).activeTeamId;
    // Only a GN this account still holds is restored; otherwise the account's own area applies.
    if (
      activeGnId &&
      activeGnId !== profile.gnId &&
      (await this.prisma.profileAssignment.findFirst({
        where: { profileId: profile.id, gnId: activeGnId, validTo: null },
        select: { id: true },
      }))
    ) {
      const gn = await this.prisma.gnDivision.findUnique({
        where: { id: activeGnId },
        include: { ds: true },
      });
      if (gn) {
        activeAreaOverride = {
          gnId: gn.id,
          teamId: activeTeamId ?? undefined,
          dsId: gn.dsId,
          districtId: gn.ds?.districtId,
        };
      }
    }

    // Issues the new pair and atomically rotates (revokes + links) the current token.
    // A benign mobile retry presents an already-rotated token: nothing left to revoke.
    const session = await this.generateAuthSession(
      profile,
      deviceId ?? undefined,
      activeAreaOverride,
      {
        clientType,
        rotateFromTokenId: isBenignMobileRetry ? undefined : tokenRecord.id,
        familyId: tokenRecord.familyId ?? tokenRecord.id,
        ip: ctx?.ip,
        userAgent: ctx?.userAgent,
      },
    );

    await this.runActivitySafe('touchActivityOnRefresh', () =>
      this.sessionActivityService?.touchActivity({
        profileId: profile.id,
        clientType,
        deviceId: deviceId ?? undefined,
        skipDebounce: true,
      }),
    );

    return session;
  }

  /** Delegates to the pure policy in client-channel.policy.ts. */
  private assertClientChannelAllowed(
    role: UserRole,
    clientType?: string,
    dtoClientType?: string,
  ): void {
    assertClientChannelAllowed(role, clientType, dtoClientType);
  }

  /**
   * Switches active GN division for multi-GN Level 4 CDC secretaries.
   * Reissues access token and refresh token scoped to the selected GN and team.
   */
  async switchArea(
    userId: string,
    dto: SwitchAreaDto,
    clientType?: string,
  ): Promise<AuthSession> {
    const profile = await this.prisma.profile.findUnique({
      where: { id: userId },
    });

    if (!profile || !profile.isActive) {
      throw new UnauthorizedException({
        code: 'AUTH_INVALID',
        message_key: 'errors.auth.invalid_user',
      });
    }
    this.assertClientChannelAllowed(profile.role, clientType);

    // Verify active assignment for this GN division in profile_assignments
    const assignment = await this.prisma.profileAssignment.findFirst({
      where: {
        profileId: userId,
        gnId: dto.gnId,
        validTo: null,
      },
      include: {
        gn: {
          include: {
            ds: true,
          },
        },
        team: true,
      },
    });

    if (!assignment) {
      throw new ForbiddenException({
        code: 'AREA_ASSIGNMENT_NOT_FOUND',
        message: 'You do not hold an active assignment for this GN division',
      });
    }

    // Never carry a team over from another GN. Older assignments may lack a team, so
    // fall back to the current or led team only when it belongs to this GN.
    let teamId: string | null = assignment.teamId || assignment.team?.id || null;
    if (!teamId) {
      const own = await this.prisma.team.findFirst({
        where: {
          gnId: assignment.gnId,
          OR: [{ leaderId: userId }, ...(profile.teamId ? [{ id: profile.teamId }] : [])],
        },
        select: { id: true },
      });
      teamId = own?.id ?? null;
    }

    const activeArea = {
      gnId: assignment.gnId,
      teamId,
      dsId: assignment.gn.dsId,
      districtId: assignment.gn.ds.districtId,
    };

    // Audit log area switch
    try {
      await this.prisma.accountAudit.create({
        data: {
          actorId: userId,
          targetId: userId,
          action: 'switch_area',
        },
      });
    } catch { }

    const session = await this.generateAuthSession(
      profile,
      dto.deviceId,
      { ...activeArea, teamId: activeArea.teamId ?? undefined },
      { clientType },
    );
    await this.runActivitySafe('touchActivityOnSwitchArea', () =>
      this.sessionActivityService?.touchActivity({
        profileId: userId,
        clientType,
        deviceId: dto.deviceId,
        skipDebounce: true,
      }),
    );
    return session;
  }

  /**
   * Returns all actively assigned GN divisions for the given user.
   */
  async getAssignments(userId: string) {
    const assignments = await this.prisma.profileAssignment.findMany({
      where: { profileId: userId, validTo: null },
      include: { gn: true, team: true },
      orderBy: { createdAt: 'asc' },
    });
    return assignments.map((a) => ({
      id: a.id,
      gnId: a.gnId,
      gnName: a.gn?.gnName || a.gn?.gnNumber || '',
      gnNumber: a.gn?.gnNumber || '',
      teamId: a.teamId,
      teamNo: a.team?.teamNo,
    }));
  }

  /**
   * Terminates active session. If deviceId is omitted, only terminates unassigned sessions
   * rather than revoking all active devices.
   */
  async logout(profileId: string, deviceId?: string, clientType?: string) {
    if (deviceId) {
      await this.prisma.refreshToken.updateMany({
        where: {
          profileId,
          deviceId,
        },
        data: { revokedAt: new Date(), replacedBy: null },
      });
    } else {
      await this.prisma.refreshToken.updateMany({
        where: {
          profileId,
          deviceId: null,
        },
        data: { revokedAt: new Date(), replacedBy: null },
      });
    }
    await this.runActivitySafe('endSessionsOnLogout', () =>
      this.sessionActivityService?.endSessions({
        profileId,
        reason: 'logout',
        clientType,
        deviceId,
      }),
    );
    return { success: true };
  }

  /**
   * Records an explicit keep-alive heartbeat from an active web or mobile client.
   */
  async recordHeartbeat(
    profileId: string,
    clientType?: string,
    deviceId?: string,
  ) {
    let lastActiveAt = new Date();
    await this.runActivitySafe('heartbeat', async () => {
      if (this.sessionActivityService) {
        lastActiveAt = await this.sessionActivityService.touchActivity({
          profileId,
          clientType,
          deviceId,
          skipDebounce: true,
        });
      }
    });
    return {
      ok: true,
      lastActiveAt: lastActiveAt.toISOString(),
    };
  }

  /**
   * Generates JWT Access Token (15m) and Refresh Token (web and mobile: 30d sliding).
   */
  private async generateAuthSession(
    profile: any,
    deviceId?: string,
    activeArea?: {
      gnId?: string;
      teamId?: string;
      dsId?: string;
      districtId?: string;
    },
    options?: {
      clientType?: string;
      rotateFromTokenId?: string;
      familyId?: string;
      ip?: string;
      userAgent?: string;
    },
  ) {
    const effectiveGnId = activeArea?.gnId ?? profile.gnId;
    // A selected area with no team must not borrow the team of the account's own area.
    const effectiveTeamId = activeArea ? (activeArea.teamId ?? null) : profile.teamId;
    const effectiveDsId = activeArea?.dsId ?? profile.dsId;
    const effectiveDistrictId = activeArea?.districtId ?? profile.districtId;

    const payload = {
      sub: profile.id,
      userCode: profile.userCode,
      role: profile.role,
      districtId: effectiveDistrictId,
      dsId: effectiveDsId,
      gnId: effectiveGnId,
      teamId: effectiveTeamId,
      tokenVersion: profile.tokenVersion,
      scope: 'full',
    };

    const accessToken = this.jwtService.sign(payload, {
      expiresIn: '15m',
    } as any);
    const rawRefreshToken =
      refreshTokenPrefix() + crypto.randomBytes(40).toString('hex');
    const refreshHash = crypto
      .createHash('sha256')
      .update(rawRefreshToken)
      .digest('hex');

    // Mobile device sessions never time out; web keeps the 30-day sliding window.
    const isMobileSession = options?.clientType === 'mobile' && !!deviceId;
    const expiresAt = new Date(
      Date.now() +
      (isMobileSession ? MOBILE_REFRESH_TTL_MS : WEB_REFRESH_TTL_MS),
    );

    const createdToken = await this.prisma.refreshToken.create({
      data: {
        profileId: profile.id,
        tokenHash: refreshHash,
        deviceId,
        activeGnId: effectiveGnId,
        activeTeamId: effectiveTeamId,
        expiresAt,
        familyId: options?.familyId ?? crypto.randomUUID(),
        clientType: options?.clientType?.slice(0, 20),
        userAgent: options?.userAgent?.slice(0, 200),
        createdIp: options?.ip?.slice(0, 45),
        lastUsedAt: new Date(),
      },
      select: { id: true },
    });

    // Rotation: atomically revoke the presented token and link it to its successor
    // (replaced_by) so a later re-presentation can be told apart from logout/security revokes.
    if (options?.rotateFromTokenId) {
      const rotated = await this.prisma.refreshToken.updateMany({
        where: { id: options.rotateFromTokenId, revokedAt: null },
        data: {
          revokedAt: new Date(),
          ...(createdToken?.id ? { replacedBy: createdToken.id } : {}),
        },
      });
      if (rotated.count === 0) {
        if (createdToken?.id) {
          await this.prisma.refreshToken.deleteMany({
            where: { id: createdToken.id },
          });
        }
        throw new UnauthorizedException({
          code: 'AUTH_INVALID',
          message_key: 'errors.auth.refresh_token_revoked',
        });
      }
    }

    let assignments: any[] = [];
    try {
      assignments = await this.prisma.profileAssignment.findMany({
        where: { profileId: profile.id, validTo: null },
        include: { gn: true, team: true },
        orderBy: { createdAt: 'asc' },
      });
    } catch { }

    const sanitized: any = this.sanitizeProfile({
      ...profile,
      gnId: effectiveGnId,
      teamId: effectiveTeamId,
      dsId: effectiveDsId,
      districtId: effectiveDistrictId,
    });

    sanitized.assignments = assignments.map((a) => ({
      id: a.id,
      gnId: a.gnId,
      gnName: a.gn?.gnName || a.gn?.gnNumber || '',
      gnNumber: a.gn?.gnNumber || '',
      teamId: a.teamId,
      teamNo: a.team?.teamNo,
      isActiveArea: a.gnId === effectiveGnId,
    }));

    let platformLocked = false;
    let lockReason: string | undefined = undefined;
    if (this.appConfigService) {
      const lockStatus = await this.appConfigService.getPlatformLockStatus({
        gnId: effectiveGnId ?? undefined,
        dsId: effectiveDsId ?? undefined,
        districtId: effectiveDistrictId ?? undefined,
        role: profile.role,
      });
      platformLocked = lockStatus.locked;
      lockReason = lockStatus.reason;
    }

    sanitized.platformLocked = platformLocked;
    sanitized.lockReason = lockReason;

    return {
      mustChangePassword: false as const,
      accessToken,
      refreshToken: rawRefreshToken,
      user: sanitized,
      profile: sanitized,
      platformLocked,
      lockReason,
    };
  }

  /**
   * Adds a pending email and dispatches a 6-digit verification code (M1.15 / M2.5).
   */
  async addPendingEmail(
    userId: string,
    email: string,
    currentPassword?: string,
  ) {
    if (
      !userId ||
      typeof userId !== 'string' ||
      !email ||
      typeof email !== 'string'
    ) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Valid user ID and email address are required',
      });
    }
    const cleanUserId = userId.trim();
    const cleanEmail = email.trim().toLowerCase();

    const profile = await this.prisma.profile.findUnique({
      where: { id: cleanUserId },
    });
    if (!profile) {
      throw new UnauthorizedException({
        code: 'AUTH_INVALID',
        message_key: 'errors.auth.invalid_credentials',
      });
    }
    // 400, not 401: clients treat a 401 as an expired session.
    // Wrong passwords count toward the same lockout as sign-in.
    const now = new Date();
    const locked = Boolean(profile.lockedUntil && profile.lockedUntil > now);
    const passwordOk =
      !locked &&
      typeof currentPassword === 'string' &&
      currentPassword !== '' &&
      (await this.credentialService.verifyPassword(
        profile.passwordHash,
        currentPassword,
      ));
    if (!passwordOk) {
      if (!locked && currentPassword) {
        await this.countFailedPassword(
          profile,
          now,
          Boolean(profile.lockedUntil),
          'unknown',
          undefined,
        );
      }
      throw new BadRequestException({
        code: 'INVALID_PASSWORD',
        message: 'Current password is required to add or change your email',
      });
    }

    const existing = await this.prisma.profile.findFirst({
      where: { email: { equals: cleanEmail }, id: { not: cleanUserId } },
    });
    if (existing) {
      throw new ConflictException({
        code: 'EMAIL_ALREADY_IN_USE',
        message: 'This email is already associated with another account',
      });
    }

    await this.prisma.profile.update({
      where: { id: cleanUserId },
      data: { pendingEmail: cleanEmail },
    });

    // Warn the current address, so the owner hears about a change they did not make.
    if (profile.email && profile.email !== cleanEmail) {
      await this.securityEvents?.record({
        type: 'email_change_requested',
        profileId: cleanUserId,
      });
      await this.emailService.sendSecurityNotice(
        profile.email,
        'GRS: email change requested',
        'A change of the email address on your GRS account was requested. If this was not you, change your password and contact your administrator.',
      );
    }

    return this.emailService.sendCode(cleanUserId, cleanEmail, 'verify');
  }

  /**
   * Verifies the 6-digit code and promotes pending email to verified primary email (M1.15 / M2.5).
   */
  async verifyEmail(userId: string, code: string) {
    if (
      !userId ||
      typeof userId !== 'string' ||
      !code ||
      typeof code !== 'string'
    ) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: '6-digit verification code is required',
      });
    }
    const cleanUserId = userId.trim();
    const cleanCode = code.trim();
    const profile = await this.prisma.profile.findUnique({
      where: { id: cleanUserId },
    });
    if (!profile || !profile.pendingEmail) {
      throw new BadRequestException({
        code: 'NO_PENDING_EMAIL',
        message:
          'No pending email to verify. Please add an email address first.',
      });
    }

    await this.emailService.verifyCode(
      cleanUserId,
      profile.pendingEmail,
      cleanCode,
      'verify',
    );

    let updated;
    try {
      updated = await this.prisma.profile.update({
        where: { id: cleanUserId },
        data: {
          email: profile.pendingEmail,
          pendingEmail: null,
        },
      });
    } catch (err: any) {
      // Another account verified this address first (unique constraint).
      if ((err as { code?: string })?.code === 'P2002') {
        throw new ConflictException({
          code: 'EMAIL_IN_USE',
          message: 'This email is already linked to another account',
        });
      }
      throw err;
    }

    await this.prisma.accountAudit.create({
      data: {
        actorId: cleanUserId,
        targetId: cleanUserId,
        action: 'email_added',
      },
    });

    return {
      message: 'Email successfully verified and linked',
      email: updated.email,
    };
  }

  /**
   * Requests a password reset code. Employs uniform response semantics to prevent email enumeration (Invariant 14).
   */
  async forgotPassword(email: string, clientIp?: string) {
    if (!email || typeof email !== 'string') {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Email address is required',
      });
    }
    const cleanEmail = email.trim().toLowerCase();
    const rateLimitKey = `auth_forgot_${clientIp || 'global'}_${cleanEmail}`;
    const rl = await this.rateLimitService.checkRateLimit(rateLimitKey, 5, 300);
    if (!rl.allowed) {
      this.rateLimitService.throwThrottled(rl.retryAfter || 60);
    }

    const profile = await this.prisma.profile.findFirst({
      where: { email: { equals: cleanEmail }, isActive: true },
    });

    if (profile) {
      try {
        await this.emailService.sendCode(profile.id, cleanEmail, 'reset');
      } catch (err: any) {
        this.logger.warn(
          `Password reset code skipped for profile ${profile.id}: ${err.message}`,
        );
      }
    } else {
      // Equal work defense: dummy DB query + random number generation to match timing of existing email path
      if (this.prisma.emailCode?.findFirst) {
        await this.prisma.emailCode.findFirst({
          where: { profileId: '00000000-0000-0000-0000-000000000000' },
        });
      }
      crypto.randomInt(100000, 1000000);
    }

    return {
      message:
        'If an account exists with this email, a verification code has been sent.',
    };
  }

  /**
   * Resets password using verified 6-digit email code.
   */
  async resetPassword(
    email: string,
    code: string,
    newPassword: string,
    clientIp?: string,
  ) {
    if (
      !email ||
      typeof email !== 'string' ||
      !code ||
      typeof code !== 'string' ||
      !newPassword ||
      typeof newPassword !== 'string'
    ) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message_key: 'errors.validation.missing_fields',
      });
    }
    const cleanEmail = email.trim().toLowerCase();
    const cleanCode = code.trim();
    const rateLimitKey = `auth_reset_${clientIp || 'global'}_${cleanEmail}`;
    const rl = await this.rateLimitService.checkRateLimit(
      rateLimitKey,
      10,
      300,
    );
    if (!rl.allowed) {
      this.rateLimitService.throwThrottled(rl.retryAfter || 60);
    }

    // Password rules (Appendix A) come first, so a weak password does not use up the code
    const cleanNew = newPassword.trim();
    const passwordValidation = GrsValidators.validatePassword(cleanNew);
    if (!passwordValidation.isValid) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message_key:
          passwordValidation.error === 'common_password'
            ? 'errors.auth.password_common'
            : 'errors.auth.password_too_short',
        message:
          passwordValidation.error === 'common_password'
            ? 'Password is too common and easily guessed'
            : 'Password must be at least 8 characters long',
      });
    }

    const profile = await this.prisma.profile.findFirst({
      where: { email: { equals: cleanEmail }, isActive: true },
    });

    if (!profile) {
      // Balance timing
      await new Promise((resolve) => setTimeout(resolve, 50));
      throw new UnauthorizedException({
        code: 'INVALID_CODE',
        message_key: 'errors.auth.invalid_reset_code',
        message: 'Invalid email or code. After several wrong tries, request a new code.',
      });
    }

    // Verify 6-digit code with uniform error response
    try {
      await this.emailService.verifyCode(
        profile.id,
        cleanEmail,
        cleanCode,
        'reset',
        { keepCode: true },
      );
    } catch (err: any) {
      if (err instanceof UnauthorizedException) {
        throw new UnauthorizedException({
          code: 'INVALID_CODE',
          message_key: 'errors.auth.invalid_reset_code',
          message: 'Invalid email or code. After several wrong tries, request a new code.',
        });
      }
      throw err;
    }

    await this.assertNotBreached(cleanNew, profile.id, { ip: clientIp });
    if (
      cleanNew === profile.userCode ||
      (profile.email && cleanNew.toLowerCase() === profile.email.toLowerCase())
    ) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message_key: 'errors.auth.password_same_as_id',
      });
    }

    // The password is acceptable: use up the code now. Only one request can win.
    if (!(await this.emailService.consumeCode(profile.id, 'reset'))) {
      throw new UnauthorizedException({
        code: 'INVALID_CODE',
        message_key: 'errors.auth.invalid_reset_code',
        message: 'Invalid email or code. After several wrong tries, request a new code.',
      });
    }

    // Hash new password using user parameter set (Spike S2)
    const newPasswordHash =
      await this.credentialService.hashUserPassword(cleanNew);

    await this.prisma.$transaction(
      async (tx) => {
        await tx.profile.update({
          where: { id: profile.id },
          data: {
            passwordHash: newPasswordHash,
            mustChangePassword: false,
            passwordChangedAt: new Date(),
            failedLoginCount: 0,
            lockedUntil: null,
            tokenVersion: { increment: 1 },
          },
        });

        // Revoke all existing sessions
        await tx.refreshToken.updateMany({
          where: { profileId: profile.id },
          data: { revokedAt: new Date(), replacedBy: null },
        });

        await this.sessionActivityService?.endSessions(
          {
            profileId: profile.id,
            reason: 'password_reset',
            all: true,
          },
          tx,
        );

        await tx.accountAudit.create({
          data: {
            actorId: profile.id,
            targetId: profile.id,
            action: 'password_reset',
          },
        });
      },
      { timeout: 25000 },
    );

    return {
      message:
        'Password has been successfully reset. Please log in with your new password.',
    };
  }

  async updateProfile(userId: string, dto: { preferredLanguage?: string }) {
    if (
      dto.preferredLanguage &&
      !['en', 'si', 'ta'].includes(dto.preferredLanguage)
    ) {
      throw new BadRequestException({
        code: 'INVALID_LANGUAGE',
        message_key: 'errors.validation.invalid_language',
      });
    }

    const updated = await this.prisma.profile.update({
      where: { id: userId },
      data: {
        ...(dto.preferredLanguage
          ? { preferredLanguage: dto.preferredLanguage }
          : {}),
      },
    });

    return this.sanitizeProfile(updated);
  }

  private sanitizeProfile(profile: any) {
    const {
      passwordHash,
      failedLoginCount,
      lockedUntil,
      tokenVersion,
      pendingEmail,
      passwordExpiresAt,
      passwordChangedAt,
      ...safe
    } = profile;
    return safe;
  }
}

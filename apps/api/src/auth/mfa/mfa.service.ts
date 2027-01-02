import { isTraining } from '../../common/env/app-env';
import {
  HttpException,
  BadRequestException,
  ForbiddenException,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { FieldEncryptionService } from '../../common/crypto/field-encryption.service';
import { SecurityEventsService } from '../../common/security/security-events.service';
import { RateLimitService } from '../../config/rate-limit.service';
import { JwtKeyService } from '../jwt-keys.service';
import { generateSecret, otpauthUri, verifyTotp } from './totp';

export type MfaChallenge =
  | { mfaRequired: true; mfaToken: string; methods: Array<'totp' | 'recovery'> }
  | { mfaSetupRequired: true; mfaToken: string };

const MFA_TOKEN_TTL = '5m';
const MFA_REPLACE_TTL = '10m';
const RECOVERY_CODE_COUNT = 8;

/**
 * Time-based one-time passwords for privileged accounts.
 *
 *   MFA_ENFORCEMENT     = hard (default) | soft | off
 *       hard: privileged roles that have not enrolled must enrol before they get a session
 *       soft: enrolled users must verify; others may sign in (rollout period)
 *       off : MFA is not asked for at all
 *   MFA_REQUIRED_ROLES  = super_admin,admin,cg,dc (default)
 *   MFA_ENFORCE_AFTER   = optional ISO date; before it, "hard" behaves like "soft"
 *   MFA_ISSUER          = label shown in authenticator apps (default GRS)
 *
 * Any user who enrols (even if their role is not listed) is asked for a code at login.
 */
@Injectable()
export class MfaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly crypto: FieldEncryptionService,
    private readonly events: SecurityEventsService,
    @Optional() private readonly rateLimit?: RateLimitService,
    @Optional() private readonly keys?: JwtKeyService,
  ) { }

  get enforcement(): 'hard' | 'soft' | 'off' {
    // Practice accounts hold invented data only.
    if (isTraining()) return 'off';
    const v = (process.env.MFA_ENFORCEMENT || 'hard').toLowerCase();
    return v === 'soft' || v === 'off' ? v : 'hard';
  }

  requiredRoles(): string[] {
    return (process.env.MFA_REQUIRED_ROLES || 'super_admin,admin,cg,dc')
      .split(',')
      .map((r) => r.trim())
      .filter(Boolean);
  }

  isRoleRequired(role: string): boolean {
    return this.requiredRoles().includes(role);
  }

  private hardNow(): boolean {
    if (this.enforcement !== 'hard') return false;
    const after = process.env.MFA_ENFORCE_AFTER;
    if (!after) return true;
    const at = new Date(after).getTime();
    // A mistyped date must not switch enforcement off.
    return Number.isNaN(at) || Date.now() >= at;
  }

  private signMfaToken(
    profile: { id: string; role: string; tokenVersion: number },
    pendingPasswordHash?: string,
  ): string {
    return this.jwtService.sign(
      {
        sub: profile.id,
        role: profile.role,
        scope: 'mfa',
        tokenVersion: profile.tokenVersion,
        ...(pendingPasswordHash ? { pending: this.crypto.encrypt(pendingPasswordHash) } : {}),
      },
      { expiresIn: MFA_TOKEN_TTL } as JwtSignOptions,
    );
  }

  /** Claims of a correctly signed, unexpired token, or null. */
  private verifyClaims<T extends object>(token: string): T | null {
    if (this.keys) return this.keys.verifyToken<T>(token);
    try {
      return this.jwtService.verify<T>(token);
    } catch {
      return null;
    }
  }

  /** Subject of a valid, unexpired mfa-scope token. */
  async resolveToken(
    mfaToken: string,
  ): Promise<{ id: string; userCode: string; role: string; tokenVersion: number; pendingPasswordHash?: string }> {
    const claims = this.verifyClaims<{ sub: string; scope: string; tokenVersion: number; pending?: string }>(mfaToken);
    if (!claims || claims.scope !== 'mfa') {
      throw new UnauthorizedException({ code: 'MFA_TOKEN_INVALID', message_key: 'errors.auth.mfa_token_invalid' });
    }
    const profile = await this.prisma.profile.findUnique({
      where: { id: claims.sub },
      select: { id: true, userCode: true, role: true, isActive: true, tokenVersion: true },
    });
    if (!profile || !profile.isActive || profile.tokenVersion !== claims.tokenVersion) {
      throw new UnauthorizedException({ code: 'MFA_TOKEN_INVALID', message_key: 'errors.auth.mfa_token_invalid' });
    }
    return claims.pending ? { ...profile, pendingPasswordHash: this.crypto.decrypt(claims.pending) } : profile;
  }

  /** Called after the password is verified. Returns a challenge, or null to continue. */
  async challengeFor(
    profile: { id: string; role: string; tokenVersion: number },
    pendingPasswordHash?: string,
  ): Promise<MfaChallenge | null> {
    if (this.enforcement === 'off') return null;
    const factor = await this.prisma.mfaFactor.findUnique({ where: { profileId: profile.id } });
    if (factor?.confirmedAt) {
      return { mfaRequired: true, mfaToken: this.signMfaToken(profile, pendingPasswordHash), methods: ['totp', 'recovery'] };
    }
    if (this.isRoleRequired(profile.role) && this.hardNow()) {
      return { mfaSetupRequired: true, mfaToken: this.signMfaToken(profile) };
    }
    return null;
  }

  async status(profileId: string): Promise<{ enrolled: boolean; required: boolean; recoveryCodesLeft: number }> {
    const profile = await this.prisma.profile.findUnique({ where: { id: profileId }, select: { role: true } });
    const factor = await this.prisma.mfaFactor.findUnique({ where: { profileId } });
    const left = await this.prisma.mfaRecoveryCode.count({ where: { profileId, usedAt: null } });
    return {
      enrolled: !!factor?.confirmedAt,
      required: !!profile && this.isRoleRequired(profile.role) && this.enforcement !== 'off',
      recoveryCodesLeft: left,
    };
  }

  /** Starts (or restarts) enrolment: stores an unconfirmed secret and returns it once. */
  async startEnrollment(profileId: string, account: string): Promise<{ secret: string; otpauthUri: string }> {
    if (!this.crypto.enabled) {
      throw new BadRequestException({ code: 'MFA_UNAVAILABLE', message: 'Encryption key is not configured' });
    }
    const existing = await this.prisma.mfaFactor.findUnique({ where: { profileId } });
    if (existing?.confirmedAt) {
      throw new BadRequestException({ code: 'MFA_ALREADY_ENROLLED', message_key: 'errors.auth.mfa_already_enrolled' });
    }
    const secret = generateSecret();
    const secretEnc = this.crypto.encrypt(secret);
    await this.prisma.mfaFactor.upsert({
      where: { profileId },
      create: { profileId, secretEnc },
      update: { secretEnc, confirmedAt: null, lastUsedStep: BigInt(0) },
    });
    return {
      secret,
      otpauthUri: otpauthUri(secret, account, process.env.MFA_ISSUER || 'GRS'),
    };
  }

  /** Confirms enrolment with a first code; returns one-time recovery codes. */
  async confirmEnrollment(profileId: string, code: string, ctx?: { ip?: string; userAgent?: string }): Promise<{ recoveryCodes: string[] }> {
    const factor = await this.prisma.mfaFactor.findUnique({ where: { profileId } });
    if (!factor || factor.confirmedAt) {
      throw new BadRequestException({ code: 'MFA_NOT_STARTED', message_key: 'errors.auth.mfa_not_started' });
    }
    await this.throttle(profileId);
    const step = verifyTotp(this.crypto.decrypt(factor.secretEnc), String(code || '').trim());
    if (step === null) {
      await this.events.record({ type: 'mfa_failed', profileId, ip: ctx?.ip, userAgent: ctx?.userAgent, meta: { phase: 'enroll' } });
      throw new UnauthorizedException({ code: 'MFA_INVALID_CODE', message_key: 'errors.auth.mfa_invalid_code' });
    }
    await this.prisma.mfaFactor.update({
      where: { profileId },
      data: { confirmedAt: new Date(), lastUsedStep: BigInt(step) },
    });
    const recoveryCodes = await this.issueRecoveryCodes(profileId);
    await this.events.record({ type: 'mfa_enrolled', profileId, ip: ctx?.ip, userAgent: ctx?.userAgent });
    return { recoveryCodes };
  }

  private async issueRecoveryCodes(profileId: string): Promise<string[]> {
    await this.prisma.mfaRecoveryCode.deleteMany({ where: { profileId } });
    const codes = Array.from({ length: RECOVERY_CODE_COUNT }, () => {
      const raw = crypto.randomBytes(5).toString('hex'); // 10 hex chars
      return `${raw.slice(0, 5)}-${raw.slice(5)}`;
    });
    await this.prisma.mfaRecoveryCode.createMany({
      data: codes.map((c) => ({ profileId, codeHash: this.hashRecovery(c) })),
    });
    return codes;
  }

  private hashRecovery(code: string): string {
    return crypto.createHash('sha256').update(code.replace(/[^a-z0-9]/gi, '').toLowerCase()).digest('hex');
  }

  private async throttle(profileId: string): Promise<void> {
    if (!this.rateLimit) return;
    const rl = await this.rateLimit.checkRateLimit(`mfa:${profileId}`, 5, 60);
    if (!rl.allowed) this.rateLimit.throwThrottled(rl.retryAfter || 60);
  }

  /** Ten wrong codes within an hour pause further attempts until the oldest ones age out. */
  private async assertNotLocked(profileId: string): Promise<void> {
    const failed = await this.prisma.securityEvent?.count({
      where: { profileId, eventType: 'mfa_failed', at: { gte: new Date(Date.now() - 3_600_000) } },
    });
    if ((failed ?? 0) >= 10) {
      throw new HttpException({ code: 'MFA_LOCKED', message_key: 'errors.auth.mfa_invalid_code' }, 429);
    }
  }

  /** Verifies a TOTP or recovery code during login. Resolves on success. */
  async verifyLogin(
    profileId: string,
    input: { code?: string; recoveryCode?: string },
    ctx?: { ip?: string; userAgent?: string },
  ): Promise<void> {
    await this.throttle(profileId);
    await this.assertNotLocked(profileId);
    const factor = await this.prisma.mfaFactor.findUnique({ where: { profileId } });
    if (!factor?.confirmedAt) {
      throw new ForbiddenException({ code: 'MFA_NOT_ENROLLED', message_key: 'errors.auth.mfa_not_enrolled' });
    }

    if (input.recoveryCode) {
      const hash = this.hashRecovery(input.recoveryCode);
      const used = await this.prisma.mfaRecoveryCode.updateMany({
        where: { profileId, codeHash: hash, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (used.count === 1) {
        await this.events.record({ type: 'mfa_recovery_used', profileId, ip: ctx?.ip, userAgent: ctx?.userAgent });
        return;
      }
    } else if (input.code) {
      const step = verifyTotp(this.crypto.decrypt(factor.secretEnc), String(input.code).trim());
      if (step !== null && BigInt(step) > factor.lastUsedStep) {
        // Atomic replay guard: only the request that advances last_used_step wins.
        const advanced = await this.prisma.mfaFactor.updateMany({
          where: { profileId, lastUsedStep: { lt: BigInt(step) } },
          data: { lastUsedStep: BigInt(step) },
        });
        if (advanced.count === 1) {
          await this.events.record({ type: 'mfa_verified', profileId, ip: ctx?.ip, userAgent: ctx?.userAgent });
          return;
        }
      }
    }
    await this.events.record({ type: 'mfa_failed', profileId, ip: ctx?.ip, userAgent: ctx?.userAgent, meta: { phase: 'login' } });
    throw new UnauthorizedException({ code: 'MFA_INVALID_CODE', message_key: 'errors.auth.mfa_invalid_code' });
  }

  /** Replaces the recovery codes; requires a current TOTP code. */
  async regenerateRecoveryCodes(profileId: string, code: string, ctx?: { ip?: string; userAgent?: string }): Promise<{ recoveryCodes: string[] }> {
    await this.verifyLogin(profileId, { code }, ctx);
    return { recoveryCodes: await this.issueRecoveryCodes(profileId) };
  }

  /**
   * Lost authenticator: spends one recovery code and returns a new secret. The old factor stays
   * in force until confirmReplacement() receives a code generated from the new secret.
   */
  async startReplacement(
    profile: { id: string; userCode: string; tokenVersion: number; pendingPasswordHash?: string },
    recoveryCode: string,
    ctx?: { ip?: string; userAgent?: string },
  ): Promise<{ secret: string; otpauthUri: string; replaceToken: string }> {
    await this.verifyLogin(profile.id, { recoveryCode }, ctx);
    const factor = await this.prisma.mfaFactor.findUniqueOrThrow({ where: { profileId: profile.id } });
    const secret = generateSecret();
    const replaceToken = this.jwtService.sign(
      {
        sub: profile.id,
        scope: 'mfa_replace',
        tokenVersion: profile.tokenVersion,
        next: this.crypto.encrypt(secret),
        previous: factor.secretEnc,
        ...(profile.pendingPasswordHash ? { pending: this.crypto.encrypt(profile.pendingPasswordHash) } : {}),
      },
      { expiresIn: MFA_REPLACE_TTL } as JwtSignOptions,
    );
    return { secret, otpauthUri: otpauthUri(secret, profile.userCode, process.env.MFA_ISSUER || 'GRS'), replaceToken };
  }

  /** Swaps in the new authenticator and issues fresh recovery codes. Each token works once. */
  async confirmReplacement(
    replaceToken: string,
    code: string,
    ctx?: { ip?: string; userAgent?: string },
  ): Promise<{
    profileId: string;
    recoveryCodes: string[];
    tokenVersion: number;
    pendingPasswordHash?: string;
  }> {
    const invalid = () =>
      new UnauthorizedException({ code: 'MFA_TOKEN_INVALID', message_key: 'errors.auth.mfa_token_invalid' });
    const claims = this.verifyClaims<{ sub: string; scope: string; tokenVersion: number; next: string; previous: string; pending?: string }>(replaceToken);
    if (!claims || claims.scope !== 'mfa_replace') throw invalid();
    const profile = await this.prisma.profile.findUnique({
      where: { id: claims.sub },
      select: { isActive: true, tokenVersion: true },
    });
    if (!profile || !profile.isActive || profile.tokenVersion !== claims.tokenVersion) throw invalid();

    await this.throttle(claims.sub);
    const step = verifyTotp(this.crypto.decrypt(claims.next), String(code || '').trim());
    if (step === null) {
      await this.events.record({ type: 'mfa_failed', profileId: claims.sub, ip: ctx?.ip, userAgent: ctx?.userAgent, meta: { phase: 'replace' } });
      throw new UnauthorizedException({ code: 'MFA_INVALID_CODE', message_key: 'errors.auth.mfa_invalid_code' });
    }
    // Matching on the previous secret makes the swap atomic, and void after an admin reset.
    const swapped = await this.prisma.mfaFactor.updateMany({
      where: { profileId: claims.sub, secretEnc: claims.previous },
      data: { secretEnc: claims.next, confirmedAt: new Date(), lastUsedStep: BigInt(step) },
    });
    if (swapped.count !== 1) throw invalid();
    const recoveryCodes = await this.issueRecoveryCodes(claims.sub);
    await this.events.record({ type: 'mfa_enrolled', profileId: claims.sub, ip: ctx?.ip, userAgent: ctx?.userAgent, meta: { replaced: true } });
    return {
      profileId: claims.sub,
      recoveryCodes,
      tokenVersion: claims.tokenVersion,
      ...(claims.pending ? { pendingPasswordHash: this.crypto.decrypt(claims.pending) } : {}),
    };
  }

  /** Administrative reset (lost device and recovery codes). */
  async resetForUser(profileId: string): Promise<void> {
    await this.prisma.mfaRecoveryCode.deleteMany({ where: { profileId } });
    await this.prisma.mfaFactor.deleteMany({ where: { profileId } });
  }
}

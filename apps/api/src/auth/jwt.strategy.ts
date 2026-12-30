import { Injectable, UnauthorizedException, Optional } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { AppConfigService } from '../config/app-config.service';
import { ScopeContext } from '../common/scope/scope.types';
import { JwtKeyService } from './jwt-keys.service';
import { CacheService } from '../common/cache/cache.service';
import { CacheNamespaces, CacheTags } from '../common/cache/cache.policies';

export interface JwtPayload {
  sub: string;
  userCode: string;
  role: string;
  districtId?: string;
  dsId?: string;
  gnId?: string;
  teamId?: string;
  tokenVersion: number;
  scope?: string;
}

/** The only parts of the HTTP request this strategy reads (keeps unit-test mocks small). */
export interface RequestLike {
  url?: string;
  originalUrl?: string;
  path?: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  private readonly cache: CacheService;

  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    @Optional()
    private readonly appConfigService?: AppConfigService,
    @Optional()
    keys?: JwtKeyService,
    @Optional()
    cache?: CacheService,
  ) {
    // Exactly one super() call at the top level: TypeScript only assigns the
    // parameter properties (this.prisma, ...) after it. An early `return` after a
    // super() in a branch skipped those assignments and left `this.prisma` undefined.
    super(JwtStrategy.buildOptions(configService, keys));
    // No cache provided (unit tests, ad-hoc construction): every request reads the database.
    this.cache = cache ?? CacheService.disabled();
  }

  private static buildOptions(
    configService: ConfigService,
    keys?: JwtKeyService,
  ) {
    if (keys) {
      // Asymmetric (or pinned HS256) verification: key chosen by `kid`, algorithm
      // list is explicit and never taken from the token header.
      return {
        jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
        ignoreExpiration: false,
        algorithms: keys.allowedAlgorithms,
        secretOrKeyProvider: (
          _req: unknown,
          rawJwt: string,
          done: (err: Error | null, key?: string) => void,
        ) => {
          const key = keys.getVerificationKey(rawJwt);
          if (key) done(null, key);
          else done(new Error('Unknown or disallowed signing key'));
        },
        passReqToCallback: true as const,
      };
    }

    const secret = configService.get<string>('JWT_ACCESS_SECRET');
    if (!secret || secret.trim().length === 0) {
      throw new Error(
        'CRITICAL SECURITY ERROR: JWT_ACCESS_SECRET is not configured in environment variables. Application will not start without a secure JWT secret.',
      );
    }

    return {
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: secret,
      algorithms: ['HS256' as const],
      passReqToCallback: true as const,
    };
  }

  /**
   * Validates payload and verifies profile active state on EVERY request (Invariant 3 & 4).
   * Enforces restricted scope boundaries (e.g. change-password only tokens).
   * Immediately rejects deactivated accounts or stale token_version.
   */
  async validate(
    reqOrPayload: RequestLike | JwtPayload,
    maybePayload?: JwtPayload,
  ): Promise<ScopeContext> {
    const req = maybePayload ? (reqOrPayload as RequestLike) : undefined;
    const payload: JwtPayload = maybePayload || (reqOrPayload as JwtPayload);

    // A second-factor challenge token is only valid at /v1/auth/mfa/*, never as a bearer token.
    if (payload.scope === 'mfa' || payload.scope === 'mfa_replace') {
      throw new UnauthorizedException({
        code: 'SCOPE_RESTRICTED',
        message_key: 'errors.auth.mfa_token_invalid',
      });
    }

    // Restricted scope check: tokens issued for password change cannot access other endpoints
    if (payload.scope === 'change-password') {
      const url = req ? req.originalUrl || req.path || req.url || '' : '';
      // Compare the PATH only. `includes()` on originalUrl let a restricted token reach any
      // endpoint by appending e.g. `?x=/auth/change-password` to the query string.
      const cleanPath = String(url).split(/[?#]/)[0].replace(/\/+$/, '');
      const isChangePassword = /(^|\/)auth\/change-password$/.test(cleanPath);
      if (!isChangePassword) {
        throw new UnauthorizedException({
          code: 'SCOPE_RESTRICTED',
          message_key: 'errors.auth.password_change_required',
          message: 'Token is restricted to password change endpoint only',
        });
      }
    }

    const profile = await this.loadProfile(payload.sub, payload.tokenVersion);

    if (!profile || !profile.isActive) {
      throw new UnauthorizedException({
        code: 'ACCOUNT_DEACTIVATED',
        message_key: 'errors.auth.deactivated',
      });
    }

    if (profile.tokenVersion !== payload.tokenVersion) {
      throw new UnauthorizedException({
        code: 'AUTH_INVALID',
        message_key: 'errors.auth.session_revoked',
      });
    }

    const area = await this.sessionArea(profile, payload);

    return {
      userId: profile.id,
      role: profile.role,
      ...area,
      scope: payload.scope,
    };
  }

  /**
   * The area this session works in. A secretary with several GN divisions picks one per
   * sign-in (carried in the signed token), so switching on one device leaves the others
   * alone. The assignment is checked on every request: once it ends, the account's own
   * area applies again.
   */
  private async sessionArea(
    profile: {
      id: string;
      districtId: string | null;
      dsId: string | null;
      gnId: string | null;
      teamId: string | null;
    },
    payload: JwtPayload,
  ) {
    if (payload.gnId && payload.gnId !== profile.gnId) {
      const assignment = await this.prisma.profileAssignment.findFirst({
        where: { profileId: profile.id, gnId: payload.gnId, validTo: null },
        select: { teamId: true },
      });
      if (assignment) {
        return {
          districtId: payload.districtId ?? profile.districtId,
          dsId: payload.dsId ?? profile.dsId,
          gnId: payload.gnId,
          teamId: assignment.teamId ?? payload.teamId ?? null,
        };
      }
    }
    return {
      districtId: profile.districtId,
      dsId: profile.dsId,
      gnId: profile.gnId,
      teamId: profile.teamId,
    };
  }

  /**
   * Account lookup for every authenticated request, through the principal cache
   * (namespace `auth.principal`, see common/cache/cache.policies.ts for when it is active).
   *
   * Safety properties:
   *  - only ACTIVE profiles are cached, so a deactivated or missing account is always re-read;
   *  - any write to role / scope ids / isActive / tokenVersion invalidates the profile's tag
   *    (data-layer hook), which every instance sees within CACHE_TAG_SYNC_MS;
   *  - a token whose tokenVersion differs from the cached one is never rejected on the cache's word:
   *    the row is re-read first, so a fresh login after a revocation is not refused by a stale entry.
   */
  private async loadProfile(id: string, tokenVersion: number) {
    const read = () =>
      this.prisma.profile.findUnique({
        where: { id },
        select: {
          id: true,
          role: true,
          isActive: true,
          tokenVersion: true,
          districtId: true,
          dsId: true,
          gnId: true,
          teamId: true,
        },
      });
    type Principal = Awaited<ReturnType<typeof read>>;
    const options = {
      tags: [CacheTags.profile(id), CacheTags.allProfiles],
      shouldCache: (p: Principal) => !!p && p.isActive === true,
    };
    const cached = await this.cache.getOrLoad(
      CacheNamespaces.authPrincipal,
      [id],
      read,
      options,
    );
    if (cached && cached.tokenVersion !== tokenVersion) {
      return this.cache.getOrLoad(CacheNamespaces.authPrincipal, [id], read, {
        ...options,
        refresh: true,
      });
    }
    return cached;
  }
}

import { currentIssuer, environmentOfIssuer, trainingEnvironment } from '../common/env/app-env';
import { Injectable, Logger } from '@nestjs/common';
import * as crypto from 'crypto';
import * as jwt from 'jsonwebtoken';
import { JwtModuleOptions, JwtSecretRequestType } from '@nestjs/jwt';
import { normalizePem, readSecret } from '../common/crypto/secret-source';

export type AsymmetricAlg = 'RS256' | 'ES256';

export interface PublicKeyEntry {
  kid: string;
  pem: string;
}

/**
 * Access-token signing keys.
 *
 * Production setup (asymmetric):
 *   JWT_ALGORITHM=RS256 | ES256              (default RS256)
 *   JWT_SIGNING_KEY[_FILE]=<PKCS8 PEM>       private key, never leaves the API
 *   JWT_SIGNING_KID=<id>                     optional; defaults to the key thumbprint
 *   JWT_VERIFY_PUBLIC_KEYS=[{"kid":"..","pem":".."}]   retired keys still accepted
 *
 * Rotation without logging anyone out:
 *   1. generate a new key pair (scripts/generate-jwt-keys.cjs)
 *   2. move the CURRENT public key into JWT_VERIFY_PUBLIC_KEYS
 *   3. set JWT_SIGNING_KEY to the new private key
 *   4. after 15 minutes (the access-token lifetime) remove the retired key
 * Refresh tokens are opaque database rows, so users never notice.
 *
 * Migration aid: while JWT_ACCEPT_LEGACY_HS256=true the old shared secret
 * (JWT_ACCESS_SECRET) is still accepted for VERIFICATION only. Tokens are never
 * signed with it once an asymmetric key is configured.
 *
 * The accepted algorithm list is always explicit; it is never taken from the token.
 */
@Injectable()
export class JwtKeyService {
  private readonly logger = new Logger(JwtKeyService.name);

  readonly mode: 'asymmetric' | 'symmetric';
  readonly algorithm: 'RS256' | 'ES256' | 'HS256';
  readonly signingKid?: string;
  private readonly signingKey: string;
  private readonly publicKeys = new Map<string, string>();
  private readonly legacySecret?: string;
  private readonly acceptLegacy: boolean;

  constructor() {
    const alg = (process.env.JWT_ALGORITHM || 'RS256').toUpperCase();
    if (alg !== 'RS256' && alg !== 'ES256') {
      throw new Error('JWT_ALGORITHM must be RS256 or ES256');
    }
    const priv = readSecret('JWT_SIGNING_KEY');
    const legacy = process.env.JWT_ACCESS_SECRET?.trim() || undefined;
    this.legacySecret = legacy;

    if (priv) {
      this.mode = 'asymmetric';
      this.algorithm = alg;
      let privateKey: crypto.KeyObject;
      try {
        privateKey = crypto.createPrivateKey(normalizePem(priv));
      } catch (err) {
        throw new Error(
          'JWT_SIGNING_KEY is not a valid unencrypted PEM private key (PKCS#8 "BEGIN PRIVATE KEY"). ' +
          'Paste it without surrounding quotes; newlines may be real line breaks or the two characters \\n. ' +
          `(${(err as Error).message})`,
        );
      }
      const expected = alg === 'RS256' ? 'rsa' : 'ec';
      if (privateKey.asymmetricKeyType !== expected) {
        throw new Error(`JWT_SIGNING_KEY is not a ${expected.toUpperCase()} key but JWT_ALGORITHM=${alg}`);
      }
      this.signingKey = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
      const publicPem = crypto
        .createPublicKey(privateKey)
        .export({ type: 'spki', format: 'pem' })
        .toString();
      this.signingKid = process.env.JWT_SIGNING_KID?.trim() || JwtKeyService.thumbprint(publicPem);
      this.publicKeys.set(this.signingKid, publicPem);
      for (const entry of this.parseRetired()) {
        this.publicKeys.set(entry.kid, entry.pem);
      }
      this.acceptLegacy = process.env.JWT_ACCEPT_LEGACY_HS256 === 'true' && !!legacy;
    } else {
      if (!legacy) {
        throw new Error(
          'CRITICAL SECURITY ERROR: configure JWT_SIGNING_KEY (recommended) or JWT_ACCESS_SECRET. Application will not start without signing material.',
        );
      }
      if (
        process.env.JWT_REQUIRE_ASYMMETRIC === 'true' ||
        (process.env.NODE_ENV === 'production' && process.env.JWT_ALLOW_HS256 !== 'true')
      ) {
        if (process.env.JWT_ALLOW_HS256 !== 'true') {
          this.logger.error(
            'Running with the shared HS256 secret in production. Set JWT_SIGNING_KEY (see docs/runbooks/key-rotation.md) and JWT_REQUIRE_ASYMMETRIC=true.',
          );
        }
        if (process.env.JWT_REQUIRE_ASYMMETRIC === 'true') {
          throw new Error('JWT_REQUIRE_ASYMMETRIC=true but JWT_SIGNING_KEY is not configured');
        }
      }
      this.mode = 'symmetric';
      this.algorithm = 'HS256';
      this.signingKey = legacy;
      this.acceptLegacy = true;
    }
  }

  static thumbprint(publicPem: string): string {
    return crypto.createHash('sha256').update(publicPem).digest('hex').slice(0, 16);
  }

  private parseRetired(): PublicKeyEntry[] {
    const raw = readSecret('JWT_VERIFY_PUBLIC_KEYS');
    if (!raw) return [];
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error('JWT_VERIFY_PUBLIC_KEYS must be a JSON array of {kid, pem}');
    }
    if (!Array.isArray(parsed)) throw new Error('JWT_VERIFY_PUBLIC_KEYS must be a JSON array');
    return parsed.map((e: { kid?: unknown; pem?: unknown }) => {
      if (!e?.kid || !e?.pem) throw new Error('Each JWT_VERIFY_PUBLIC_KEYS entry needs kid and pem');
      crypto.createPublicKey(normalizePem(String(e.pem)));
      return { kid: String(e.kid), pem: normalizePem(String(e.pem)) };
    });
  }

  /** Algorithms accepted when verifying. Explicit and finite. */
  get allowedAlgorithms(): jwt.Algorithm[] {
    if (this.mode === 'symmetric') return ['HS256'];
    return this.acceptLegacy ? [this.algorithm as jwt.Algorithm, 'HS256'] : [this.algorithm as jwt.Algorithm];
  }

  /** Key handed to jsonwebtoken when signing. */
  getSigningKey(): string {
    return this.signingKey;
  }

  /** Extra options for jwt.sign (algorithm + kid header). */
  get signOptions(): { algorithm: jwt.Algorithm; keyid?: string } {
    return this.signingKid
      ? { algorithm: this.algorithm as jwt.Algorithm, keyid: this.signingKid }
      : { algorithm: this.algorithm as jwt.Algorithm };
  }

  /**
   * Key used to verify a given token, chosen from the token header. Returns
   * undefined when the token must be rejected (unknown kid, disallowed alg).
   */
  getVerificationKey(rawToken: string): string | undefined {
    const decoded = jwt.decode(rawToken, { complete: true });
    const header = decoded && typeof decoded === 'object' ? decoded.header : undefined;
    if (!header?.alg) return undefined;
    if (!this.allowedAlgorithms.includes(header.alg as jwt.Algorithm)) return undefined;
    // A token works only against the database that issued it. Changing the claim would break the signature.
    const claims = (decoded as { payload?: unknown }).payload;
    const issuer = claims && typeof claims === 'object' ? (claims as { iss?: unknown }).iss : undefined;
    if (environmentOfIssuer(issuer) !== trainingEnvironment()) return undefined;
    if (header.alg === 'HS256') return this.legacySecret;
    if (!header.kid) return undefined;
    return this.publicKeys.get(header.kid);
  }

  /**
   * Verifies signature, algorithm and expiry. Returns the claims or null.
   * Never falls back to decoding without verification.
   */
  verifyToken<T extends object = Record<string, unknown>>(rawToken: string): T | null {
    try {
      const key = this.getVerificationKey(rawToken);
      if (!key) return null;
      return jwt.verify(rawToken, key, { algorithms: this.allowedAlgorithms }) as T;
    } catch {
      return null;
    }
  }

  /** Public keys in JWKS form so other services can verify tokens offline. */
  jwks(): { keys: Array<Record<string, unknown>> } {
    if (this.mode !== 'asymmetric') return { keys: [] };
    const keys: Array<Record<string, unknown>> = [];
    for (const [kid, pem] of this.publicKeys) {
      const jwk = crypto.createPublicKey(pem).export({ format: 'jwk' });
      keys.push({ ...jwk, kid, use: 'sig', alg: this.algorithm });
    }
    return { keys };
  }
}

/** Options for JwtModule: key chosen by `kid` when verifying, algorithm list pinned. */
export function jwtModuleOptions(keys: JwtKeyService): JwtModuleOptions {
  return {
    secretOrKeyProvider: (requestType: JwtSecretRequestType, token?: unknown) => {
      if (requestType === JwtSecretRequestType.SIGN) return keys.getSigningKey();
      const key = typeof token === 'string' ? keys.getVerificationKey(token) : undefined;
      if (!key) throw new Error('Unknown or disallowed signing key');
      return key;
    },
    signOptions: {
      ...keys.signOptions,
      expiresIn: '15m',
      // A getter, so the issuer follows the environment of the request being signed.
      get issuer(): string {
        return currentIssuer();
      },
    },
    verifyOptions: { algorithms: keys.allowedAlgorithms },
  };
}

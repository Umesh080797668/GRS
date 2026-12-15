import { Injectable, Logger } from '@nestjs/common';
import * as crypto from 'crypto';
import { readSecret } from './secret-source';

/**
 * Envelope encryption for personal data columns.
 *
 *  - Every value gets its own random 256-bit data key (DEK).
 *  - The DEK is wrapped (AES-256-GCM) with a key-encryption key (KEK).
 *  - KEKs come from `DATA_ENCRYPTION_KEYS` ("kid:base64key,kid2:base64key2");
 *    the first entry encrypts, all entries decrypt, so keys rotate without
 *    re-encrypting everything at once.
 *  - The KEK source is pluggable (`KekProvider`); swap in AWS KMS / Vault
 *    Transit later without touching call sites.
 *
 * Stored form:  enc:v1:<kid>:<wrappedDek>:<iv>:<tag>:<ciphertext>   (all base64url)
 *
 * Blind index: `blindIndex(value)` is a keyed HMAC-SHA256 of the normalised value, so
 * equality search works (`WHERE phone_bidx = $1`) without storing plaintext.
 */
export interface KekProvider {
  currentKid(): string;
  wrap(dek: Buffer): { kid: string; wrapped: Buffer; iv: Buffer; tag: Buffer };
  unwrap(kid: string, wrapped: Buffer, iv: Buffer, tag: Buffer): Buffer;
}

const PREFIX = 'enc:v1:';

class EnvKekProvider implements KekProvider {
  private readonly keys = new Map<string, Buffer>();
  private readonly primary: string;

  constructor(spec: string) {
    for (const part of spec.split(',').map((p) => p.trim()).filter(Boolean)) {
      const idx = part.indexOf(':');
      if (idx <= 0) throw new Error('DATA_ENCRYPTION_KEYS entries must be "kid:base64key"');
      const kid = part.slice(0, idx);
      const key = Buffer.from(part.slice(idx + 1), 'base64');
      if (key.length !== 32) {
        throw new Error(`DATA_ENCRYPTION_KEYS key "${kid}" must decode to 32 bytes`);
      }
      this.keys.set(kid, key);
    }
    const first = this.keys.keys().next();
    if (first.done) throw new Error('DATA_ENCRYPTION_KEYS is empty');
    this.primary = first.value;
  }

  currentKid(): string {
    return this.primary;
  }

  wrap(dek: Buffer) {
    const kid = this.primary;
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.keys.get(kid)!, iv);
    const wrapped = Buffer.concat([cipher.update(dek), cipher.final()]);
    return { kid, wrapped, iv, tag: cipher.getAuthTag() };
  }

  unwrap(kid: string, wrapped: Buffer, iv: Buffer, tag: Buffer): Buffer {
    const key = this.keys.get(kid);
    if (!key) throw new Error(`Unknown data-encryption key id "${kid}"`);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(wrapped), decipher.final()]);
  }
}

const b64 = (b: Buffer) => b.toString('base64url');
const unb64 = (s: string) => Buffer.from(s, 'base64url');

@Injectable()
export class FieldEncryptionService {
  private readonly logger = new Logger(FieldEncryptionService.name);
  private provider: KekProvider | null = null;
  private indexKey: Buffer | null = null;

  constructor() {
    const spec = readSecret('DATA_ENCRYPTION_KEYS');
    if (spec) {
      this.provider = new EnvKekProvider(spec);
    } else if (process.env.NODE_ENV === 'production') {
      this.logger.error(
        'DATA_ENCRYPTION_KEYS is not set: field encryption and MFA are unavailable.',
      );
    } else {
      // Deterministic development key so local setups and tests work without config.
      this.provider = new EnvKekProvider(
        `dev:${crypto.createHash('sha256').update('grs-dev-only-kek').digest('base64')}`,
      );
      this.logger.warn('Using a development-only encryption key. Do not use in production.');
    }
    const idx = readSecret('BLIND_INDEX_KEY');
    if (idx) {
      this.indexKey = Buffer.from(idx, 'base64');
      if (this.indexKey.length < 32) {
        throw new Error('BLIND_INDEX_KEY must decode to at least 32 bytes');
      }
    } else if (process.env.NODE_ENV !== 'production') {
      this.indexKey = crypto.createHash('sha256').update('grs-dev-only-bidx').digest();
    }
  }

  /** Allows tests or a KMS-backed provider to be injected. */
  useProvider(provider: KekProvider): void {
    this.provider = provider;
  }

  get enabled(): boolean {
    return this.provider !== null;
  }

  isEncrypted(value: unknown): value is string {
    return typeof value === 'string' && value.startsWith(PREFIX);
  }

  encrypt(plain: string): string {
    if (!this.provider) throw new Error('Field encryption is not configured');
    const dek = crypto.randomBytes(32);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', dek, iv);
    const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    const wrap = this.provider.wrap(dek);
    dek.fill(0);
    return [
      'enc',
      'v1',
      wrap.kid,
      b64(Buffer.concat([wrap.iv, wrap.tag, wrap.wrapped])),
      b64(iv),
      b64(tag),
      b64(ciphertext),
    ].join(':');
  }

  decrypt(stored: string): string {
    if (!this.isEncrypted(stored)) return stored; // legacy plaintext row
    if (!this.provider) throw new Error('Field encryption is not configured');
    const [, , kid, wrappedBlob, ivB, tagB, ctB] = stored.split(':');
    const blob = unb64(wrappedBlob);
    const dek = this.provider.unwrap(
      kid,
      blob.subarray(28),
      blob.subarray(0, 12),
      blob.subarray(12, 28),
    );
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', dek, unb64(ivB));
      decipher.setAuthTag(unb64(tagB));
      return Buffer.concat([decipher.update(unb64(ctB)), decipher.final()]).toString('utf8');
    } finally {
      dek.fill(0);
    }
  }

  /** True when the value was sealed with a key other than the current primary. */
  needsRotation(stored: string): boolean {
    if (!this.provider || !this.isEncrypted(stored)) return false;
    return stored.split(':')[2] !== this.provider.currentKid();
  }

  /** Re-encrypts under the primary key (used by the rotation script). */
  rewrap(stored: string): string {
    return this.encrypt(this.decrypt(stored));
  }

  /** True when BLIND_INDEX_KEY (or the dev key) is available. */
  get blindIndexEnabled(): boolean {
    return this.indexKey !== null;
  }

  /**
   * Blind index of a phone number already normalised to E.164, or null when the
   * input is empty or no index key is configured. Never throws, so it is safe on
   * write paths: a missing key leaves the index column empty instead of failing the save.
   */
  phoneBlindIndex(e164: string | null | undefined): string | null {
    if (!e164 || !this.indexKey) return null;
    return this.blindIndex(e164, (v) => v.trim());
  }

  /** Keyed, deterministic digest for equality lookups. Normalise before hashing. */
  blindIndex(value: string, normalise: (v: string) => string = (v) => v.trim().toLowerCase()): string {
    if (!this.indexKey) throw new Error('BLIND_INDEX_KEY is not configured');
    return crypto.createHmac('sha256', this.indexKey).update(normalise(value)).digest('hex');
  }
}

import { Injectable, Optional } from '@nestjs/common';
import { FieldEncryptionService } from './field-encryption.service';

export interface PiiModelConfig {
  /** Columns stored encrypted when FIELD_ENCRYPTION_ENABLED=true. */
  encrypt: string[];
  /** column -> blind-index column (equality search). */
  blind: Record<string, string>;
  /** column -> column holding the last 4 digits (partial search without decrypting). */
  last4: Record<string, string>;
}

/** Models/columns that hold personal data protected at rest. Prisma model names. */
export const PII_CONFIG: Record<string, PiiModelConfig> = {
  Client: {
    encrypt: ['phoneRaw', 'phoneE164', 'whatsappRaw', 'whatsappE164'],
    blind: { phoneE164: 'phoneE164Bidx', whatsappE164: 'whatsappE164Bidx' },
    last4: { phoneE164: 'phoneLast4' },
  },
  Profile: {
    encrypt: ['phoneE164'],
    blind: { phoneE164: 'phoneE164Bidx' },
    last4: {},
  },
};

const PREFIX = 'enc:v1:';
const WRITE_OPS = new Set(['create', 'createMany', 'createManyAndReturn', 'update', 'updateMany', 'upsert']);
const PROTECTED_KEYS = new Set(
  Object.values(PII_CONFIG).flatMap((c) => c.encrypt.map((f) => f.toLowerCase())),
);
const STRING_FILTERS = ['contains', 'startsWith', 'endsWith'];

export const last4Digits = (v: string): string | null => {
  const digits = v.replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : null;
};

type Json = Record<string, any>;

/**
 * Applies the personal-data protection rules to Prisma arguments and results:
 *
 *  - writes: always maintain the blind index and last-4 columns; additionally encrypt
 *    the value itself when FIELD_ENCRYPTION_ENABLED=true;
 *  - reads: every `enc:v1:` string anywhere in a result is decrypted, so services keep
 *    working with plaintext and legacy (not yet encrypted) rows keep working too;
 *  - filters: equality / `in` on an indexed column becomes
 *    (blind index = x OR plaintext = x), correct before, during and after the backfill.
 *    Substring filters on encrypted columns are refused loudly instead of silently
 *    matching nothing.
 */
@Injectable()
export class PiiCodec {
  private readonly encryptWrites: boolean;

  constructor(
    private readonly crypto: FieldEncryptionService,
    @Optional() options?: { encryptWrites?: boolean },
  ) {
    this.encryptWrites = options?.encryptWrites ?? process.env.FIELD_ENCRYPTION_ENABLED === 'true';
    if (this.encryptWrites && !(this.crypto.enabled && this.crypto.blindIndexEnabled)) {
      throw new Error(
        'FIELD_ENCRYPTION_ENABLED=true requires DATA_ENCRYPTION_KEYS and BLIND_INDEX_KEY to be configured',
      );
    }
  }

  get encrypting(): boolean {
    return this.encryptWrites;
  }

  hasConfig(model: string | undefined): boolean {
    return !!model && model in PII_CONFIG;
  }

  // ---------------------------------------------------------------- writes

  /** Returns a copy of one record's data with index columns set and, if enabled, values encrypted. */
  transformData(model: string, data: Json): Json {
    const cfg = PII_CONFIG[model];
    if (!cfg || !data || typeof data !== 'object') return data;
    const out: Json = { ...data };
    for (const field of cfg.encrypt) {
      if (!(field in out)) continue;
      const raw = out[field];
      if (raw === undefined) continue; // Prisma ignores undefined: the column is not being changed
      const isSetObj = raw && typeof raw === 'object' && 'set' in raw;
      const value = isSetObj ? raw.set : raw;
      if (value !== null && value !== undefined && typeof value !== 'string') continue; // e.g. {unset:true}
      const plain = typeof value === 'string' && this.crypto.isEncrypted(value) ? this.crypto.decrypt(value) : value;
      const hasValue = typeof plain === 'string' && plain.length > 0;

      const idxCol = cfg.blind[field];
      if (idxCol && this.crypto.blindIndexEnabled) {
        out[idxCol] = hasValue ? this.crypto.phoneBlindIndex(plain as string) : null;
      }
      const l4Col = cfg.last4[field];
      if (l4Col) out[l4Col] = hasValue ? last4Digits(plain as string) : null;

      if (this.encryptWrites && hasValue) {
        const sealed = this.crypto.encrypt(plain as string);
        out[field] = isSetObj ? { set: sealed } : sealed;
      }
    }
    return out;
  }

  transformWriteArgs(model: string, operation: string, args: Json | undefined): Json | undefined {
    if (!args || !WRITE_OPS.has(operation) || !this.hasConfig(model)) return args;
    const next: Json = { ...args };
    const mapMany = (d: any) => (Array.isArray(d) ? d.map((r) => this.transformData(model, r)) : this.transformData(model, d));
    if (operation === 'upsert') {
      if (next.create) next.create = this.transformData(model, next.create);
      if (next.update) next.update = this.transformData(model, next.update);
    } else if (next.data) {
      next.data = mapMany(next.data);
    }
    return next;
  }

  // ---------------------------------------------------------------- filters

  rewriteWhere(model: string, where: any): any {
    const cfg = PII_CONFIG[model];
    if (!cfg || !where || typeof where !== 'object') return where;
    const out: Json = {};
    const extra: Json[] = [];
    for (const [key, value] of Object.entries<any>(where)) {
      if (key === 'AND' || key === 'OR') {
        out[key] = Array.isArray(value) ? value.map((w) => this.rewriteWhere(model, w)) : this.rewriteWhere(model, value);
      } else if (key === 'NOT') {
        out[key] = Array.isArray(value) ? value.map((w) => this.rewriteWhere(model, w)) : this.rewriteWhere(model, value);
      } else if (cfg.blind[key] && this.crypto.blindIndexEnabled) {
        const rewritten = this.rewriteIndexedFilter(model, key, cfg.blind[key], value);
        if (rewritten) extra.push(rewritten);
        else out[key] = value;
      } else if (cfg.encrypt.includes(key)) {
        this.refuseSubstring(model, key, value);
        out[key] = value;
      } else {
        out[key] = value;
      }
    }
    if (extra.length === 0) return out;
    return out.AND ? { ...out, AND: [...(Array.isArray(out.AND) ? out.AND : [out.AND]), ...extra] } : { ...out, AND: extra };
  }

  private rewriteIndexedFilter(model: string, field: string, idxCol: string, value: any): Json | null {
    const idx = (v: string) => this.crypto.phoneBlindIndex(v) as string;
    if (typeof value === 'string') {
      return { OR: [{ [idxCol]: idx(value) }, { [field]: value }] };
    }
    if (value && typeof value === 'object') {
      this.refuseSubstring(model, field, value);
      if (typeof value.equals === 'string') {
        return { OR: [{ [idxCol]: idx(value.equals) }, { [field]: value.equals }] };
      }
      if (Array.isArray(value.in)) {
        const plains = value.in.filter((v: unknown): v is string => typeof v === 'string');
        return { OR: [{ [idxCol]: { in: plains.map(idx) } }, { [field]: { in: plains } }] };
      }
    }
    return null; // null / not-null checks etc. keep targeting the original column
  }

  private refuseSubstring(model: string, field: string, value: any): void {
    if (!this.encryptWrites || !value || typeof value !== 'object') return;
    if (STRING_FILTERS.some((f) => f in value)) {
      throw new Error(
        `${model}.${field} is encrypted: substring filters cannot work. Use an exact match (blind index) or the last-4 column.`,
      );
    }
  }

  rewriteArgs(model: string, args: Json | undefined): Json | undefined {
    if (!args || !this.hasConfig(model)) return args;
    const next: Json = { ...args };
    if (next.where) next.where = this.rewriteWhere(model, next.where);
    return next;
  }

  // ---------------------------------------------------------------- reads

  /** Decrypts every sealed string found anywhere in a query result (in place). */
  decryptDeep<T>(value: T, key?: string): T {
    if (typeof value === 'string') {
      if (!value.startsWith(PREFIX)) return value;
      try {
        return this.crypto.decrypt(value) as unknown as T;
      } catch (error) {
        // A protected column that fails to decrypt is a real fault. Anywhere else
        // the prefix is just something a person typed, so hand it back unchanged.
        if (key && PROTECTED_KEYS.has(key.replace(/_/g, '').toLowerCase())) throw error;
        return value;
      }
    }
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) value[i] = this.decryptDeep(value[i], key);
      return value;
    }
    if (value && typeof value === 'object') {
      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) return value; // Date, Buffer, Decimal, ...
      const obj = value as Json;
      for (const field of Object.keys(obj)) obj[field] = this.decryptDeep(obj[field], field);
    }
    return value;
  }

  /** Blind index for a phone number, for hand-written SQL lookups. */
  phoneIndex(phone: string): string | null {
    return this.crypto.phoneBlindIndex(phone);
  }
}

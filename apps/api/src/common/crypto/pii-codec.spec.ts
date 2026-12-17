import * as crypto from 'crypto';
import { FieldEncryptionService } from './field-encryption.service';
import { PiiCodec, last4Digits } from './pii-codec';
import { piiOperationHandler } from './pii-extension';

const make = (encryptWrites: boolean) => {
  process.env.DATA_ENCRYPTION_KEYS = `t1:${crypto.createHash('sha256').update('k').digest('base64')}`;
  process.env.BLIND_INDEX_KEY = crypto.createHash('sha256').update('i').digest('base64');
  const svc = new FieldEncryptionService();
  return { svc, codec: new PiiCodec(svc, { encryptWrites }) };
};

describe('PiiCodec', () => {
  it('writes: keeps plaintext but maintains blind index and last-4 while encryption is off', () => {
    const { svc, codec } = make(false);
    const out = codec.transformData('Client', { name: 'A', phoneE164: '+94771234567', phoneRaw: '077 123 4567' });
    expect(out.phoneE164).toBe('+94771234567');
    expect(out.phoneE164Bidx).toBe(svc.phoneBlindIndex('+94771234567'));
    expect(out.phoneLast4).toBe('4567');
    expect(out.name).toBe('A');
  });

  it('writes: encrypts every protected column when enabled and never double-encrypts', () => {
    const { svc, codec } = make(true);
    const once = codec.transformData('Client', {
      phoneE164: '+94771234567',
      phoneRaw: '0771234567',
      whatsappE164: '+94771234567',
      whatsappRaw: '0771234567',
    });
    for (const f of ['phoneE164', 'phoneRaw', 'whatsappE164', 'whatsappRaw']) {
      expect(svc.isEncrypted(once[f])).toBe(true);
    }
    const twice = codec.transformData('Client', once);
    expect(svc.decrypt(twice.phoneE164)).toBe('+94771234567');
    expect(twice.phoneE164Bidx).toBe(once.phoneE164Bidx);
  });

  it('writes: clearing a value clears its index columns; Prisma {set} wrappers are handled', () => {
    const { svc, codec } = make(true);
    const cleared = codec.transformData('Client', { phoneE164: null });
    expect(cleared).toMatchObject({ phoneE164: null, phoneE164Bidx: null, phoneLast4: null });
    const wrapped = codec.transformData('Client', { phoneE164: { set: '+94771234567' } });
    expect(svc.decrypt(wrapped.phoneE164.set)).toBe('+94771234567');
  });

  it('writes: an undefined value means "unchanged" and must not wipe the index columns', () => {
    const { codec } = make(true);
    const out = codec.transformData('Client', { name: 'B', phoneE164: undefined, whatsappE164: undefined });
    expect(out).toEqual({ name: 'B', phoneE164: undefined, whatsappE164: undefined });
    expect('phoneE164Bidx' in out).toBe(false);
  });

  it('transforms create, createMany, update and upsert arguments', () => {
    const { codec } = make(false);
    expect(codec.transformWriteArgs('Client', 'create', { data: { phoneE164: '+94771234567' } })!.data.phoneLast4).toBe('4567');
    const many = codec.transformWriteArgs('Client', 'createMany', { data: [{ phoneE164: '+94771234567' }, { phoneE164: null }] })!;
    expect(many.data[0].phoneE164Bidx).toBeTruthy();
    expect(many.data[1].phoneE164Bidx).toBeNull();
    const up = codec.transformWriteArgs('Client', 'upsert', { where: {}, create: { phoneE164: '+94771234567' }, update: { phoneE164: '+94779999999' } })!;
    expect(up.create.phoneLast4).toBe('4567');
    expect(up.update.phoneLast4).toBe('9999');
    // models without protected columns are untouched
    expect(codec.transformWriteArgs('Team', 'create', { data: { x: 1 } })).toEqual({ data: { x: 1 } });
  });

  it('filters: equality and IN match both the blind index and legacy plaintext rows', () => {
    const { svc, codec } = make(true);
    const idx = (v: string) => svc.phoneBlindIndex(v) as string;
    expect(codec.rewriteWhere('Client', { phoneE164: '+94771234567', deletedAt: null })).toEqual({
      deletedAt: null,
      AND: [{ OR: [{ phoneE164Bidx: idx('+94771234567') }, { phoneE164: '+94771234567' }] }],
    });
    expect(codec.rewriteWhere('Client', { whatsappE164: { in: ['+94771234567', '+94770000000'] } })).toEqual({
      AND: [{ OR: [{ whatsappE164Bidx: { in: [idx('+94771234567'), idx('+94770000000')] } }, { whatsappE164: { in: ['+94771234567', '+94770000000'] } }] }],
    });
    expect(codec.rewriteWhere('Client', { OR: [{ phoneE164: '+94771234567' }, { name: 'x' }] })).toEqual({
      OR: [{ AND: [{ OR: [{ phoneE164Bidx: idx('+94771234567') }, { phoneE164: '+94771234567' }] }] }, { name: 'x' }],
    });
  });

  it('filters: refuses substring search on encrypted columns instead of returning nothing', () => {
    const { codec } = make(true);
    expect(() => codec.rewriteWhere('Client', { phoneE164: { contains: '771' } })).toThrow(/encrypted/);
    expect(() => codec.rewriteWhere('Client', { phoneRaw: { contains: '771' } })).toThrow(/encrypted/);
    // while encryption is off substring filters still work on plaintext
    const off = make(false).codec;
    expect(() => off.rewriteWhere('Client', { phoneRaw: { contains: '771' } })).not.toThrow();
  });

  it('reads: decrypts nested results, leaves plaintext, dates and numbers alone', () => {
    const { svc, codec } = make(true);
    const when = new Date();
    const result = [
      { id: 1, phoneE164: svc.encrypt('+94771234567'), createdAt: when, household: { clients: [{ phoneRaw: svc.encrypt('0771234567') }] } },
      { id: 2, phoneE164: '+94700000000' },
    ];
    codec.decryptDeep(result);
    expect(result[0].phoneE164).toBe('+94771234567');
    expect((result[0] as any).household.clients[0].phoneRaw).toBe('0771234567');
    expect(result[0].createdAt).toBe(when);
    expect(result[1].phoneE164).toBe('+94700000000');
  });

  it('refuses to start in encrypting mode without keys', () => {
    delete process.env.BLIND_INDEX_KEY;
    delete process.env.DATA_ENCRYPTION_KEYS;
    process.env.NODE_ENV = 'production';
    try {
      const svc = new FieldEncryptionService();
      expect(() => new PiiCodec(svc, { encryptWrites: true })).toThrow(/DATA_ENCRYPTION_KEYS and BLIND_INDEX_KEY/);
    } finally {
      process.env.NODE_ENV = 'test';
    }
  });

  it('last4Digits ignores formatting', () => {
    expect(last4Digits('+94 77-123 4567')).toBe('4567');
    expect(last4Digits('12')).toBeNull();
  });
});

describe('Prisma extension', () => {
  it('rewrites args, calls the query, and decrypts the result', async () => {
    const { svc, codec } = make(true);
    const hook = piiOperationHandler(codec);
    let seen: any;
    const res = await hook({
      model: 'Client',
      operation: 'create',
      args: { data: { phoneE164: '+94771234567' } },
      query: async (a: any) => {
        seen = a;
        return { id: 'c1', phoneE164: a.data.phoneE164 };
      },
    });
    expect(svc.isEncrypted(seen.data.phoneE164)).toBe(true);
    expect(res.phoneE164).toBe('+94771234567'); // caller sees plaintext
  });
});

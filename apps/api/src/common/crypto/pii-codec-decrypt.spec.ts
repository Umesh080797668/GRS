import { PiiCodec } from './pii-codec';

describe('PiiCodec.decryptDeep with text that only looks encrypted', () => {
  const codec = new PiiCodec(
    {
      decrypt: () => {
        throw new Error('bad ciphertext');
      },
    } as any,
    { encryptWrites: false },
  );

  it('returns typed text unchanged', () => {
    expect(codec.decryptDeep([{ address: 'enc:v1:x' }])).toEqual([{ address: 'enc:v1:x' }]);
  });

  it('still fails loudly for a protected column', () => {
    expect(() => codec.decryptDeep({ phoneE164: 'enc:v1:x' })).toThrow('bad ciphertext');
    expect(() => codec.decryptDeep({ phone_e164: 'enc:v1:x' })).toThrow('bad ciphertext');
  });
});

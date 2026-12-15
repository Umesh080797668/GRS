import * as crypto from 'crypto';
import { normalizePem } from './secret-source';

describe('normalizePem', () => {
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const parse = (s: string) => crypto.createPrivateKey(normalizePem(s)).asymmetricKeyType;

  it('leaves a good PEM readable', () => expect(parse(pem)).toBe('ec'));
  it('handles literal \\n escapes', () => expect(parse(pem.trim().replace(/\n/g, '\\n'))).toBe('ec'));
  it('handles wrapping double quotes (with escaped newlines)', () =>
    expect(parse(`"${pem.trim().replace(/\n/g, '\\n')}"`)).toBe('ec'));
  it('handles wrapping single quotes with real newlines', () => expect(parse(`'${pem}'`)).toBe('ec'));
  it('handles CRLF line endings', () => expect(parse(pem.replace(/\n/g, '\r\n'))).toBe('ec'));
  it('handles newlines flattened to spaces', () => expect(parse(pem.trim().replace(/\n/g, ' '))).toBe('ec'));
  it('returns non-PEM text trimmed, unchanged', () => expect(normalizePem('  abc  ')).toBe('abc'));
});

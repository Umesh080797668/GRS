import * as crypto from 'crypto';
import * as jwt from 'jsonwebtoken';
import { JwtKeyService } from './jwt-keys.service';

const pair = (type: 'rsa' | 'ec') =>
  type === 'rsa'
    ? crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
    : crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const privPem = (k: crypto.KeyObject) => k.export({ type: 'pkcs8', format: 'pem' }).toString();
const pubPem = (k: crypto.KeyObject) => k.export({ type: 'spki', format: 'pem' }).toString();

describe('JwtKeyService', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  const configure = (env: Record<string, string | undefined>) => {
    for (const k of ['JWT_SIGNING_KEY', 'JWT_SIGNING_KID', 'JWT_ALGORITHM', 'JWT_VERIFY_PUBLIC_KEYS', 'JWT_ACCEPT_LEGACY_HS256', 'JWT_ACCESS_SECRET', 'JWT_REQUIRE_ASYMMETRIC']) {
      delete process.env[k];
    }
    Object.assign(process.env, env);
    return new JwtKeyService();
  };
  const sign = (svc: JwtKeyService, payload: object = { sub: 'u1' }) =>
    jwt.sign(payload, svc.getSigningKey(), { ...svc.signOptions, expiresIn: '5m' });

  it.each([['RS256', 'rsa'], ['ES256', 'ec']] as const)('signs and verifies with %s and a kid header', (alg, type) => {
    const { privateKey } = pair(type);
    const svc = configure({ JWT_ALGORITHM: alg, JWT_SIGNING_KEY: privPem(privateKey), JWT_SIGNING_KID: 'k1' });
    const token = sign(svc);
    expect(jwt.decode(token, { complete: true })!.header).toMatchObject({ alg, kid: 'k1' });
    expect(svc.verifyToken<{ sub: string }>(token)?.sub).toBe('u1');
    expect(svc.allowedAlgorithms).toEqual([alg]);
  });

  it('rotates without logging anyone out: old tokens stay valid while the old public key is listed', () => {
    const oldPair = pair('rsa');
    const oldSvc = configure({ JWT_SIGNING_KEY: privPem(oldPair.privateKey), JWT_SIGNING_KID: 'old' });
    const oldToken = sign(oldSvc);

    const newPair = pair('rsa');
    const rotated = configure({
      JWT_SIGNING_KEY: privPem(newPair.privateKey),
      JWT_SIGNING_KID: 'new',
      JWT_VERIFY_PUBLIC_KEYS: JSON.stringify([{ kid: 'old', pem: pubPem(oldPair.publicKey) }]),
    });
    expect(rotated.verifyToken(oldToken)).not.toBeNull();
    expect(jwt.decode(sign(rotated), { complete: true })!.header.kid).toBe('new');
    expect(rotated.jwks().keys.map((k) => k.kid).sort()).toEqual(['new', 'old']);

    // after the retired key is removed, its tokens stop working
    const final = configure({ JWT_SIGNING_KEY: privPem(newPair.privateKey), JWT_SIGNING_KID: 'new' });
    expect(final.verifyToken(oldToken)).toBeNull();
  });

  it('rejects the classic algorithm-confusion attack (HS256 signed with the public key)', () => {
    const { privateKey, publicKey } = pair('rsa');
    const svc = configure({ JWT_SIGNING_KEY: privPem(privateKey), JWT_SIGNING_KID: 'k1' });
    const forged = jwt.sign({ sub: 'attacker', role: 'super_admin' }, pubPem(publicKey), {
      algorithm: 'HS256',
      keyid: 'k1',
    });
    expect(svc.verifyToken(forged)).toBeNull();
  });

  it('rejects alg=none, unknown kids, wrong keys and expired tokens', () => {
    const { privateKey } = pair('rsa');
    const svc = configure({ JWT_SIGNING_KEY: privPem(privateKey), JWT_SIGNING_KID: 'k1' });
    const none = jwt.sign({ sub: 'x' }, '', { algorithm: 'none' } as any);
    expect(svc.verifyToken(none)).toBeNull();

    const other = pair('rsa');
    const unknownKid = jwt.sign({ sub: 'x' }, privPem(other.privateKey), { algorithm: 'RS256', keyid: 'zzz' });
    expect(svc.verifyToken(unknownKid)).toBeNull();
    const wrongKey = jwt.sign({ sub: 'x' }, privPem(other.privateKey), { algorithm: 'RS256', keyid: 'k1' });
    expect(svc.verifyToken(wrongKey)).toBeNull();
    const expired = jwt.sign({ sub: 'x' }, privPem(privateKey), { algorithm: 'RS256', keyid: 'k1', expiresIn: -10 });
    expect(svc.verifyToken(expired)).toBeNull();
  });

  it('accepts legacy HS256 tokens only when migration mode is explicitly on, and never signs with them', () => {
    const { privateKey } = pair('rsa');
    const legacyToken = jwt.sign({ sub: 'u1' }, 'legacy-secret-0123456789', { algorithm: 'HS256', expiresIn: '5m' });

    const off = configure({ JWT_SIGNING_KEY: privPem(privateKey), JWT_ACCESS_SECRET: 'legacy-secret-0123456789' });
    expect(off.verifyToken(legacyToken)).toBeNull();
    expect(off.algorithm).toBe('RS256');

    const on = configure({
      JWT_SIGNING_KEY: privPem(privateKey),
      JWT_ACCESS_SECRET: 'legacy-secret-0123456789',
      JWT_ACCEPT_LEGACY_HS256: 'true',
    });
    expect(on.verifyToken(legacyToken)).not.toBeNull();
    expect(on.algorithm).toBe('RS256');
  });

  it('falls back to HS256 without a key (compatibility) but can be forbidden, and refuses to start with nothing', () => {
    const sym = configure({ JWT_ACCESS_SECRET: 'legacy-secret-0123456789' });
    expect(sym.mode).toBe('symmetric');
    expect(sym.allowedAlgorithms).toEqual(['HS256']);
    expect(() => configure({ JWT_ACCESS_SECRET: 'legacy-secret-0123456789', JWT_REQUIRE_ASYMMETRIC: 'true' })).toThrow(/JWT_SIGNING_KEY/);
    expect(() => configure({})).toThrow(/signing material/);
  });

  it('refuses a key that does not match the configured algorithm', () => {
    const { privateKey } = pair('ec');
    expect(() => configure({ JWT_ALGORITHM: 'RS256', JWT_SIGNING_KEY: privPem(privateKey) })).toThrow(/not a RSA key/);
  });

  it('works end to end through Nest JwtService with the module options (kid, pinned alg, expiry)', () => {
    const { JwtService } = require('@nestjs/jwt');
    const { jwtModuleOptions } = require('./jwt-keys.service');
    const { privateKey } = pair('rsa');
    const svc = configure({ JWT_SIGNING_KEY: privPem(privateKey), JWT_SIGNING_KID: 'k9' });
    const nest = new JwtService(jwtModuleOptions(svc));

    const token = nest.sign({ sub: 'u1', role: 'dc', scope: 'full' });
    const header = jwt.decode(token, { complete: true })!.header;
    expect(header).toMatchObject({ alg: 'RS256', kid: 'k9' });
    expect(nest.verify(token)).toMatchObject({ sub: 'u1', role: 'dc' });
    expect((jwt.decode(token) as any).exp - (jwt.decode(token) as any).iat).toBe(15 * 60);

    // a token from a different key is rejected by the same service
    const other = pair('rsa');
    const forged = jwt.sign({ sub: 'u1' }, privPem(other.privateKey), { algorithm: 'RS256', keyid: 'k9' });
    expect(() => nest.verify(forged)).toThrow();
    const hs = jwt.sign({ sub: 'u1' }, 'whatever', { algorithm: 'HS256', keyid: 'k9' });
    expect(() => nest.verify(hs)).toThrow();
  });
});

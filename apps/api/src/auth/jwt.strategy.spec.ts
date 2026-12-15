import * as crypto from 'crypto';

// The service is only a DI token here; avoids needing a generated Prisma client.
jest.mock('../prisma/prisma.service', () => ({ PrismaService: class PrismaService {} }));
import { JwtStrategy } from './jwt.strategy';
import { JwtKeyService } from './jwt-keys.service';

describe('JwtStrategy construction', () => {
  const OLD = { ...process.env };
  afterEach(() => {
    process.env = { ...OLD };
  });

  const profile = {
    id: 'u1', role: 'super_admin', isActive: true, tokenVersion: 3,
    districtId: null, dsId: null, gnId: null, teamId: null,
  };
  const prisma: any = { profile: { findUnique: jest.fn(async () => profile) } };
  const config: any = { get: (k: string) => process.env[k] };

  it('keeps its dependencies when an asymmetric signing key is configured', async () => {
    const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    process.env.JWT_ALGORITHM = 'ES256';
    process.env.JWT_SIGNING_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    delete process.env.JWT_ACCESS_SECRET;
    const strategy = new JwtStrategy(config, prisma, undefined, new JwtKeyService());
    const ctx = await strategy.validate({ originalUrl: '/v1/stats/progress' }, { sub: 'u1', userCode: 'x', role: 'super_admin', tokenVersion: 3 });
    expect(ctx.userId).toBe('u1');
    expect(prisma.profile.findUnique).toHaveBeenCalled();
  });

  it('keeps its dependencies in shared-secret mode', async () => {
    delete process.env.JWT_SIGNING_KEY;
    process.env.JWT_ACCESS_SECRET = 'x'.repeat(48);
    const strategy = new JwtStrategy(config, prisma);
    const ctx = await strategy.validate({ originalUrl: '/v1/x' }, { sub: 'u1', userCode: 'x', role: 'super_admin', tokenVersion: 3 });
    expect(ctx.userId).toBe('u1');
  });

  it('still refuses to start with no signing material', () => {
    delete process.env.JWT_SIGNING_KEY;
    delete process.env.JWT_ACCESS_SECRET;
    expect(() => new JwtStrategy(config, prisma)).toThrow(/JWT_ACCESS_SECRET/);
  });
});

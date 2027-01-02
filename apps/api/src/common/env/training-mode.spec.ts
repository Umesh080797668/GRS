import * as jwt from 'jsonwebtoken';
import { JwtKeyService, jwtModuleOptions } from '../../auth/jwt-keys.service';
import { isTraining, refreshTokenPrefix, runInEnvironment } from './app-env';
import { requestEnvironment } from './mode.middleware';
import { assertTrainingDatabase, trainingDatabases } from './training-database';

const req = (path: string, headers = {}, body = {}) =>
  ({ path, headers, body }) as never;
const bearer = (iss: string) => ({
  authorization: `Bearer ${jwt.sign({ sub: 'u', iss }, 'any')}`,
});

describe('training mode', () => {
  beforeEach(() => {
    delete process.env.JWT_SIGNING_KEY;
    process.env.JWT_ACCESS_SECRET = 'test-secret-0123456789abcdef0123456789';
  });

  it('is live unless the request names a training environment', () => {
    expect(isTraining()).toBe(false);
    expect(requestEnvironment(req('/v1/houses'))).toBeUndefined();
    expect(
      requestEnvironment(req('/v1/auth/login', { 'x-grs-mode': 'training' })),
    ).toBe('default');
    expect(
      requestEnvironment(
        req('/v1/auth/login', { 'x-grs-mode': 'training:kandy' }),
      ),
    ).toBe('kandy');
    expect(
      requestEnvironment(req('/v1/auth/login', { 'x-grs-mode': 'training:' })),
    ).toBe('');
  });

  it('a credential outranks the header', () => {
    const header = { 'x-grs-mode': 'training:kandy' };
    expect(
      requestEnvironment(req('/v1/houses', { ...header, ...bearer('grs') })),
    ).toBeUndefined();
    expect(
      requestEnvironment(
        req('/v1/houses', { ...header, ...bearer('grs-training:galle') }),
      ),
    ).toBe('galle');
    expect(
      requestEnvironment(
        req('/v1/auth/refresh', {}, { refreshToken: 'trn.galle.abc' }),
      ),
    ).toBe('galle');
    expect(
      requestEnvironment(
        req('/v1/auth/refresh', header, { refreshToken: 'abc' }),
      ),
    ).toBeUndefined();
    expect(
      requestEnvironment(
        req('/v1/auth/refresh', { cookie: 'grs_rt=trn.kandy.abc' }),
      ),
    ).toBe('kandy');
    expect(runInEnvironment('kandy', refreshTokenPrefix)).toBe('trn.kandy.');
  });

  it('a token is accepted only in the environment that issued it', () => {
    const keys = new JwtKeyService();
    const options = jwtModuleOptions(keys).signOptions as jwt.SignOptions;
    // Copied at signing time, as the Nest JwtService does.
    const sign = () =>
      jwt.sign({ sub: 'u' }, keys.getSigningKey(), { ...options });
    const live = sign();
    const kandy = runInEnvironment('kandy', sign);

    expect(keys.verifyToken(live)).not.toBeNull();
    expect(keys.verifyToken(kandy)).toBeNull();
    runInEnvironment('kandy', () => {
      expect(keys.verifyToken(kandy)).not.toBeNull();
      expect(keys.verifyToken(live)).toBeNull();
    });
    runInEnvironment('galle', () => expect(keys.verifyToken(kandy)).toBeNull());
  });

  it('reads the environments and refuses a database not marked for one', async () => {
    expect(trainingDatabases('').size).toBe(0);
    expect([
      ...trainingDatabases(
        '{"default":"postgresql://a","kandy":"postgresql://b"}',
      ).keys(),
    ]).toEqual(['default', 'kandy']);
    expect(() => trainingDatabases('postgresql://secret')).toThrow(
      'not valid JSON',
    );
    expect(() => trainingDatabases('{"Bad Name":"x"}')).toThrow(
      'invalid entry',
    );

    const db = (value: unknown) =>
      ({
        appSetting: {
          findUnique: () => Promise.resolve(value ? { value } : null),
        },
      }) as never;
    await expect(
      assertTrainingDatabase(db('training:kandy'), 'kandy'),
    ).resolves.toBeUndefined();
    await expect(
      assertTrainingDatabase(db('training:galle'), 'kandy'),
    ).rejects.toThrow('not marked');
    await expect(assertTrainingDatabase(db(null), 'kandy')).rejects.toThrow(
      'not marked',
    );
  });
});

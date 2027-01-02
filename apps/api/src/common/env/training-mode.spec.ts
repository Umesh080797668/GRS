import * as jwt from 'jsonwebtoken';
import { JwtKeyService, jwtModuleOptions } from '../../auth/jwt-keys.service';
import { isTraining, runInMode } from './app-env';
import { requestMode } from './mode.middleware';
import { trainingDatabaseUrl } from './training-database';

const req = (path: string, headers = {}, body = {}) =>
  ({ path, headers, body }) as never;
const token = (iss: string) => jwt.sign({ sub: 'u', iss }, 'any');

describe('training mode', () => {
  beforeEach(() => {
    delete process.env.JWT_SIGNING_KEY;
    process.env.JWT_ACCESS_SECRET = 'test-secret-0123456789abcdef0123456789';
  });

  it('is live unless the request says otherwise', () => {
    expect(isTraining()).toBe(false);
    expect(requestMode(req('/v1/houses'))).toBe('live');
    expect(
      requestMode(req('/v1/auth/login', { 'x-grs-mode': 'training' })),
    ).toBe('training');
  });

  it('a credential outranks the header', () => {
    const header = { 'x-grs-mode': 'training' };
    const bearer = (iss: string) => ({ authorization: `Bearer ${token(iss)}` });
    expect(
      requestMode(req('/v1/houses', { ...header, ...bearer('grs') })),
    ).toBe('live');
    expect(requestMode(req('/v1/houses', bearer('grs-training')))).toBe(
      'training',
    );
    expect(
      requestMode(req('/v1/auth/refresh', {}, { refreshToken: 'trn.abc' })),
    ).toBe('training');
    expect(
      requestMode(req('/v1/auth/refresh', header, { refreshToken: 'abc' })),
    ).toBe('live');
    expect(
      requestMode(req('/v1/auth/refresh', { cookie: 'grs_rt=trn.abc' })),
    ).toBe('training');
  });

  it('a token is accepted only in the mode that issued it', () => {
    const keys = new JwtKeyService();
    const options = jwtModuleOptions(keys).signOptions as jwt.SignOptions;
    // Copied at signing time, as the Nest JwtService does.
    const sign = () =>
      jwt.sign({ sub: 'u' }, keys.getSigningKey(), { ...options });
    const live = sign();
    const training = runInMode('training', sign);

    expect(keys.verifyToken(live)).not.toBeNull();
    expect(keys.verifyToken(training)).toBeNull();
    runInMode('training', () => {
      expect(keys.verifyToken(training)).not.toBeNull();
      expect(keys.verifyToken(live)).toBeNull();
    });
  });

  it('pins the training connection to the training schema', () => {
    expect(trainingDatabaseUrl('')).toBeUndefined();
    expect(
      trainingDatabaseUrl('postgresql://u:p@h:5432/db?schema=public'),
    ).toContain('schema=training');
  });
});

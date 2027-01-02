import * as jwt from 'jsonwebtoken';
import { JwtKeyService, jwtModuleOptions } from '../../auth/jwt-keys.service';
import { isTraining, refreshTokenPrefix, runInEnvironment } from './app-env';
import { requestEnvironment } from './mode.middleware';
import { plannedAction } from '../../scripts/training-reset';
import {
  assertTrainingDatabase,
  isTrainingOpen,
  trainingWindow,
} from './training-database';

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

  it('is live unless the request asks for training', () => {
    expect(isTraining()).toBe(false);
    expect(requestEnvironment(req('/v1/houses'))).toBeUndefined();
    expect(
      requestEnvironment(req('/v1/auth/login', { 'x-grs-mode': 'training' })),
    ).toBe('shared');
    expect(
      requestEnvironment(
        req('/v1/auth/login', { 'x-grs-mode': 'training:kandy' }),
      ),
    ).toBe('shared');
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

  it('refuses a database not marked as training', async () => {
    const db = (value: unknown) =>
      ({
        appSetting: {
          findUnique: () => Promise.resolve(value ? { value } : null),
        },
      }) as never;
    await expect(
      assertTrainingDatabase(db('training:shared')),
    ).resolves.toBeUndefined();
    await expect(assertTrainingDatabase(db('training:kandy'))).rejects.toThrow(
      'not marked',
    );
    await expect(assertTrainingDatabase(db(null))).rejects.toThrow(
      'not marked',
    );
  });

  it('is open only between the two dates, in Sri Lanka time', () => {
    const window = trainingWindow('2027-03-01', '2027-03-14');
    const open = (at: string) => isTrainingOpen(window, new Date(at));
    expect(open('2027-02-28T18:29:00Z')).toBe(false);
    expect(open('2027-02-28T18:30:00Z')).toBe(true);
    expect(open('2027-03-14T18:29:00Z')).toBe(true);
    expect(open('2027-03-14T18:30:00Z')).toBe(false);
    expect(isTrainingOpen(trainingWindow('', ''))).toBe(false);
    expect(() => trainingWindow('2027-03-01', '')).toThrow('YYYY-MM-DD');
    expect(() => trainingWindow('2027-02-30', '2027-03-14')).toThrow();
    expect(() => trainingWindow('2027-03-14', '2027-03-01')).toThrow();
  });

  it('provisions, resets and cleans up at the right times', () => {
    const window = trainingWindow('2027-03-01', '2027-03-14')!;
    const during = new Date('2027-03-05T00:00:00Z');
    const after = new Date('2027-04-01T00:00:00Z');
    expect(plannedAction(window, false, true, during)).toBe('provision');
    expect(plannedAction(window, true, true, during)).toBe('reset');
    expect(plannedAction(window, true, false, during)).toBeNull();
    expect(plannedAction(window, true, true, after)).toBe('cleanup');
    expect(plannedAction(window, false, true, after)).toBeNull();
  });
});

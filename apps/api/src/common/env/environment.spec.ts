import * as jwt from 'jsonwebtoken';
import { JwtKeyService } from '../../auth/jwt-keys.service';
import { isTraining } from './app-env';
import { EnvironmentCheckService } from './environment-check.service';

const check = (marker: unknown, fail = false) =>
  new EnvironmentCheckService({
    appSetting: {
      findUnique: () => {
        if (fail) return Promise.reject(new Error('database down'));
        return Promise.resolve(marker ? { value: marker } : null);
      },
    },
  } as never).onModuleInit();

describe('training environment', () => {
  const saved = { ...process.env };
  beforeEach(() => {
    delete process.env.APP_ENV;
    delete process.env.JWT_SIGNING_KEY;
    process.env.JWT_ACCESS_SECRET = 'test-secret-0123456789abcdef0123456789';
  });
  afterAll(() => {
    process.env = saved;
  });

  it('accepts only training, production or unset', () => {
    expect(isTraining()).toBe(false);
    process.env.APP_ENV = 'production';
    expect(isTraining()).toBe(false);
    process.env.APP_ENV = 'training';
    expect(isTraining()).toBe(true);
    process.env.APP_ENV = 'trainig';
    expect(() => isTraining()).toThrow('APP_ENV');
  });

  it('training starts only on a marked database', async () => {
    process.env.APP_ENV = 'training';
    await expect(check('training')).resolves.toBeUndefined();
    await expect(check(null)).rejects.toThrow('not marked');
    await expect(check(null, true)).rejects.toThrow('database down');
  });

  it('production refuses a training database', async () => {
    await expect(check(null)).resolves.toBeUndefined();
    await expect(check(null, true)).resolves.toBeUndefined();
    await expect(check('training')).rejects.toThrow('training database');
  });

  it('tokens do not cross environments, even with the same key', () => {
    const sign = (keys: JwtKeyService) =>
      jwt.sign({ sub: 'u' }, keys.getSigningKey(), keys.signOptions);
    const production = new JwtKeyService();
    const productionToken = sign(production);
    process.env.APP_ENV = 'training';
    const training = new JwtKeyService();
    const trainingToken = sign(training);

    expect(training.verifyToken(trainingToken)).not.toBeNull();
    expect(training.verifyToken(productionToken)).toBeNull();
    process.env.APP_ENV = '';
    expect(production.verifyToken(productionToken)).not.toBeNull();
    expect(production.verifyToken(trainingToken)).toBeNull();
  });
});

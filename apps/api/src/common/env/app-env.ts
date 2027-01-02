/**
 * Training mode (docs/runbooks/training-mode.md): the same API and apps, with a separate database for each training
 * environment. Each request runs against live or one named environment, which decides its database connection.
 */
import { AsyncLocalStorage } from 'async_hooks';

export const LIVE_ISSUER = 'grs';
const TRAINING_ISSUER_PREFIX = 'grs-training:';
export const MODE_HEADER = 'x-grs-mode';
export const DEFAULT_ENVIRONMENT = 'default';
/** Lower-case letters, digits and hyphens: the name is carried inside tokens. */
export const ENVIRONMENT_NAME = /^[a-z0-9][a-z0-9-]{0,30}$/;

const storage = new AsyncLocalStorage<string | undefined>();

/** The training environment of this request. Undefined means live, as does all work outside a request. */
export const trainingEnvironment = (): string | undefined => storage.getStore();
export const isTraining = (): boolean => trainingEnvironment() !== undefined;
export const runInEnvironment = <T>(name: string | undefined, fn: () => T): T =>
  storage.run(name, fn);

export const currentIssuer = (): string => {
  const name = trainingEnvironment();
  return name === undefined ? LIVE_ISSUER : TRAINING_ISSUER_PREFIX + name;
};

/** The environment a token's issuer names; undefined for a live token. */
export const environmentOfIssuer = (issuer: unknown): string | undefined =>
  typeof issuer === 'string' && issuer.startsWith(TRAINING_ISSUER_PREFIX)
    ? issuer.slice(TRAINING_ISSUER_PREFIX.length)
    : undefined;

/** Starts every training refresh token ("trn.<environment>."), so a refresh needs no header. */
export const refreshTokenPrefix = (): string => {
  const name = trainingEnvironment();
  return name === undefined ? '' : `trn.${name}.`;
};

export const environmentOfRefreshToken = (token: string): string | undefined =>
  token.startsWith('trn.') ? token.split('.')[1] : undefined;

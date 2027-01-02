/**
 * Training mode (docs/runbooks/training-mode.md): the same API and database, with practice data in its own
 * `training` schema. Each request runs in one mode, which decides the database connection it gets.
 */
import { AsyncLocalStorage } from 'async_hooks';

export type DataMode = 'live' | 'training';

export const TRAINING_ISSUER = 'grs-training';
export const LIVE_ISSUER = 'grs';
/** Starts every training refresh token, so a refresh needs no header to find the right schema. */
export const TRAINING_TOKEN_PREFIX = 'trn.';
export const MODE_HEADER = 'x-grs-mode';

const storage = new AsyncLocalStorage<DataMode>();

/** Work outside a request (timers, jobs, start-up) is always live. */
export const isTraining = (): boolean => storage.getStore() === 'training';

export const runInMode = <T>(mode: DataMode, fn: () => T): T =>
  storage.run(mode, fn);

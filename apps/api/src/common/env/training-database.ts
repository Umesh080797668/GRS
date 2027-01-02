import type { PrismaClient } from '@prisma/client';
import { SHARED_ENVIRONMENT } from './app-env';

/** Row in the training database's app_settings that says what the database is. */
export const ENVIRONMENT_KEY = 'environment';
export const TRAINING_MARKER = `training:${SHARED_ENVIRONMENT}`;

/** The one database every trainee shares. Empty means training mode is off. */
export const trainingDatabaseUrl = (): string | undefined =>
  process.env.TRAINING_DATABASE_URL?.trim() || undefined;

/** First and last day of the annual training, both included, as Sri Lanka dates (YYYY-MM-DD). */
export interface TrainingWindow {
  startsOn: string;
  endsOn: string;
}

const isDate = (value: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString().startsWith(value);

/** Null when no dates are set. Half-set or malformed dates are an error, never "always open". */
export function trainingWindow(
  startsOn = process.env.TRAINING_STARTS_ON?.trim() || '',
  endsOn = process.env.TRAINING_ENDS_ON?.trim() || '',
): TrainingWindow | null {
  if (!startsOn && !endsOn) return null;
  if (!isDate(startsOn) || !isDate(endsOn) || endsOn < startsOn) {
    throw new Error(
      'TRAINING_STARTS_ON and TRAINING_ENDS_ON must both be dates (YYYY-MM-DD), start first',
    );
  }
  return { startsOn, endsOn };
}

export const sriLankaDate = (now: Date): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

export function isTrainingOpen(
  window: TrainingWindow | null,
  now = new Date(),
): boolean {
  if (!window) return false;
  const today = sriLankaDate(now);
  return today >= window.startsOn && today <= window.endsOn;
}

/**
 * Proves the connection is a training database. The marker is written only by scripts/setup-training-database.sh,
 * which refuses a database that already holds accounts. So a live connection string pasted in is refused.
 */
export async function assertTrainingDatabase(
  client: PrismaClient,
): Promise<void> {
  const row = await client.appSetting.findUnique({
    where: { key: ENVIRONMENT_KEY },
  });
  if (row?.value !== TRAINING_MARKER) {
    throw new Error(
      'The training database is not marked as one. See docs/runbooks/training-mode.md.',
    );
  }
}

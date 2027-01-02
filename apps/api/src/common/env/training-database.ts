import type { PrismaClient } from '@prisma/client';
import { ENVIRONMENT_NAME } from './app-env';

/** Row in a training database's app_settings that says which environment it is. */
export const ENVIRONMENT_KEY = 'environment';

export const environmentMarker = (name: string): string => `training:${name}`;

/**
 * TRAINING_DATABASE_URLS is a JSON object of environment name to connection string, for example
 * {"default":"postgresql://...","kandy":"postgresql://..."}. Empty means training mode is off.
 */
export function trainingDatabases(
  raw = process.env.TRAINING_DATABASE_URLS,
): Map<string, string> {
  const found = new Map<string, string>();
  if (!raw?.trim()) return found;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // The parser's own message would quote the connection strings into the log.
    throw new Error('TRAINING_DATABASE_URLS is not valid JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(
      'TRAINING_DATABASE_URLS must be a JSON object of name to connection string',
    );
  }
  for (const [name, url] of Object.entries(parsed)) {
    if (!ENVIRONMENT_NAME.test(name) || typeof url !== 'string' || !url) {
      throw new Error(`TRAINING_DATABASE_URLS: invalid entry "${name}"`);
    }
    found.set(name, url);
  }
  return found;
}

/**
 * Proves the connection is the training database for this environment. The marker is written only by
 * scripts/setup-training-database.sh, which refuses a database that already holds accounts. So a live connection
 * string pasted in, or two environments sharing one database, is refused.
 */
export async function assertTrainingDatabase(
  client: PrismaClient,
  name: string,
): Promise<void> {
  const row = await client.appSetting.findUnique({
    where: { key: ENVIRONMENT_KEY },
  });
  if (row?.value !== environmentMarker(name)) {
    throw new Error(
      `The database for training environment "${name}" is not marked for it. See docs/runbooks/training-mode.md.`,
    );
  }
}

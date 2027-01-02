import { PrismaClient } from '@prisma/client';

/** The connection string for the training role, pinned to the training schema. Undefined when not set up. */
export function trainingDatabaseUrl(
  raw = process.env.TRAINING_DATABASE_URL,
): string | undefined {
  if (!raw?.trim()) return undefined;
  const url = new URL(raw.trim());
  url.searchParams.set('schema', 'training');
  return url.toString();
}

/**
 * Proves the connection cannot reach live data: it must work in the training schema and have no right to read
 * the live accounts table. Anything else (for example the live connection string pasted in) is refused.
 */
export async function assertIsolated(client: PrismaClient): Promise<void> {
  const [row] = await client.$queryRaw<{ schema: string; live: boolean }[]>`
    SELECT current_schema()::text AS schema,
           has_table_privilege(current_user, 'public.profiles', 'SELECT, INSERT, UPDATE, DELETE') AS live`;
  if (row.schema !== 'training' || row.live) {
    throw new Error(
      'TRAINING_DATABASE_URL is not isolated from live data. See docs/runbooks/training-mode.md.',
    );
  }
}

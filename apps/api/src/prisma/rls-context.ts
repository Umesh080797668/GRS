import { isTraining } from '../common/env/app-env';
import { Prisma, PrismaClient } from '@prisma/client';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Runs `fn` inside a transaction where PostgreSQL itself applies the caller's
 * row-level-security policies (migrations 02/03: `app.can_see(...)`), as a second
 * layer behind the scope checks in service code.
 *
 *   - `SET LOCAL ROLE authenticated` drops the API's privileged role for this
 *     transaction only, so RLS applies (the table owner would bypass it).
 *   - `request.jwt.claim.sub` is what `auth.uid()` / `app.me()` read, so the existing
 *     policies identify the caller without any new SQL.
 *   - Both settings are transaction-local: they vanish on commit/rollback and can
 *     never leak to another request on a pooled connection.
 *
 * Use it first on the broad read paths (reports, exports, search) where one missed
 * WHERE clause would leak another district. See docs/runbooks/rls-defense-in-depth.md
 * and `scripts/sql/verify-rls.sql` for the isolation proof.
 */
export async function withUserScope<T>(
  prisma: PrismaClient,
  userId: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options: { timeoutMs?: number } = {},
): Promise<T> {
  if (!UUID.test(userId)) {
    throw new Error('withUserScope requires a valid user id');
  }
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('request.jwt.claim.sub', ${userId}, true)`;
      await tx.$executeRawUnsafe('SET LOCAL ROLE authenticated');
      return fn(tx);
    },
    { timeout: options.timeoutMs ?? 20_000 },
  );
}

/**
 * Feature-flagged entry point for call sites. When `RLS_SCOPE_ENABLED=true` the read
 * runs through `withUserScope` (PostgreSQL enforces the caller's row-level-security
 * policies as a second layer); otherwise it runs on the normal client exactly as
 * before. The flag lets each environment prove `scripts/sql/verify-rls.sql` and the
 * permission-matrix tests before switching it on.
 */
export async function scopedRead<T>(
  prisma: PrismaClient,
  userId: string,
  fn: (db: Prisma.TransactionClient | PrismaClient) => Promise<T>,
): Promise<T> {
  // The training schema has no row-level-security policies: its role can reach practice data only.
  if (process.env.RLS_SCOPE_ENABLED === 'true' && !isTraining()) {
    return withUserScope(prisma, userId, (tx) => fn(tx));
  }
  return fn(prisma);
}

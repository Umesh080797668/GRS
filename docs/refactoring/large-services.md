# Large Service Decomposition Plan

Measured on the API (`apps/api/src`). The aim is smaller, independently testable units **without a rewrite**.
See [`CONTRIBUTING.md`](../../CONTRIBUTING.md#6-splitting-large-services) for the working rules.

## Current size and hotspots

| File | Was | Now | What moved out |
| --- | ---: | ---: | --- |
| `sync/sync.service.ts` | 1,659 | ~950 | `pushRecords` (1,005 lines) is a ~65-line orchestrator over phase methods; `getChanges` (377) uses `sync-changes.ts` (cursor parse/encode, keyset filters, deleted merge). Pure parts: `sync-push-validation.ts`, `sync-push-scope.ts`, `sync-push-sql.ts`, `sync-push.types.ts`, `sync-content-hash.ts`, `sync-changes.ts` |
| `accounts/account.service.ts` | 1,901 | ~1,490 | `assertCanCreate` (422) → `account-create-policy.ts`; `updateAccount` rules → `account-update-policy.ts`; `createBulkAccounts` rules → `account-bulk-policy.ts`; `role-label.ts` |
| `jobs/export-job.service.ts` | 2,601 | ~1,275 | Report queries and scope resolution → `export-report-queries.ts` (`ExportReportQueries`, Prisma-only); row mappers → `export-row-mappers.ts`; registry, types and helpers → `export-columns.registry.ts`, `export-job.types.ts`, `export-job.utils.ts` |
| `auth/auth.service.ts` | 1,504 | ~1,440 | `login` (310 → ~140 lines) is a sequence of phase methods; throttles → `login-rate-limits.ts`; types, constants, lockout and channel policy in their own files |

Every new module has direct unit tests (≈ 200 added). Safety net used for every step: the unit suite plus the **real-database**
suites (`*.real-db.spec.ts`) against a local PostgreSQL with all migrations applied (CONTRIBUTING.md → *Real-database tests*).

## Still large (optional next steps)

1. `processExport`, `streamClientRows`, `createExportForCaller` and the XLSX/CSV writers in `ExportJobService` (100–130 lines each).
2. `refreshTokens`, `generateAuthSession` and `resetPassword` in `AuthService` (140–160 lines each).
3. `assignSecretaryToGn`, `reissueBatch`, `reactivateAccount` in `AccountService` (100–125 lines each).
4. The remaining `any` casts (budget enforced by `scripts/check-any-budget.cjs`).

## Findings uncovered during this work

- **Fixed:** `ExportJobService` computed a live-data fallback for breakdown rows at four hierarchy levels but never read it,
  so previews showed zero rows whenever area statistics were missing.
- **Fixed:** the real-database suites had gone stale (user codes `USR-…` violate the `^GRS[0-9]{10}$` check; consent fields
  became mandatory; a Level 4 delete rule changed). They run and pass again.
- **Clarified (not a bug):** Level 4 scope is **GN-first with a team fallback** by design — a session with a `gnId` is scoped to
  that GN division, a legacy session with only a `teamId` is scoped to the team. The older decisions (C2/C4/C7/C13) say "own
  team"; consider updating them. Tests now cover both modes.
- **Dead code removed:** three team-tracking sets in `pushRecords` were filled but never read (leftovers of the old team rule).
- **Inconsistency preserved, worth reviewing:** `finishedHouseholdScopeRejection` does not reject an `sda` without a `dsId` or a
  `dc` without a `districtId`, whereas client writes do (see `sync-push-scope.ts`).
- **Fixed:** migration 19 claimed to use `CREATE INDEX CONCURRENTLY` but did not, and failed the repository's own `scripts/check-migrations.mjs`. It now builds its indexes concurrently.

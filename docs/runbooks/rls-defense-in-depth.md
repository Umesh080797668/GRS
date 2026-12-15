# Runbook: scope enforced in the database too

## State of play

Row-level-security policies already exist (migrations 02/03). They decide by `app.can_see(district, ds, gn, team, collected_by)`
using the caller's id from `auth.uid()`. The API normally connects as a privileged database user, which **bypasses** RLS, so those
policies were not protecting API traffic: scope was enforced only in service code.

`scripts/sql/verify-rls.sql` proves the policies themselves are sound: inside a rolled-back transaction it creates two districts,
two district coordinators and a national admin, switches to role `authenticated` with each user's id and checks that each district
coordinator sees only their district's households, the admin sees all, and an unauthenticated session sees none. It passes on PostgreSQL 16.

## Using it (opt-in, per call site)

```ts
import { withUserScope } from '../prisma/rls-context';

const rows = await withUserScope(this.prisma, user.userId, (tx) =>
  tx.household.findMany({ where: { gnId } }),   // even without a scope filter, the database restricts the rows
);
```
`withUserScope` opens a transaction, sets `request.jwt.claim.sub` and `SET LOCAL ROLE authenticated`; both vanish at commit/rollback, so
nothing leaks across pooled connections. The service's own scope filter stays; this is the second layer.

Adopt it first on the broad read paths where a single missed `WHERE` would leak a district: reports, exports, search, SDA lists.
For each: add the wrapper, run the permission-matrix test and `scripts/sql/verify-rls.sql`, and compare p95 latency (the transaction
adds one round trip; keep it for reads that return many rows).

## Adoption status

`scopedRead()` (same file as `withUserScope`) is the call-site entry point: it runs the read inside `withUserScope` only when `RLS_SCOPE_ENABLED=true`, otherwise exactly as before. It is applied to `ClientService.getClients` and `HouseholdService.getHouseholds`. Still to wrap: search, reports/exports (non-admin callers), SDA lists.

Before turning the flag on in an environment: run `scripts/sql/verify-rls.sql`, run the permission-matrix tests against a real database, and check that each role still sees the rows the service-level filter returns (the `clients` list also includes `household` and `collector`, which are read from `households` and `profiles`, each with its own policy, so a policy mismatch would show up as missing relations).

## Prerequisites to check in each environment

* `authenticated` has `SELECT/INSERT/UPDATE` privileges on the tables you wrap (Supabase grants these by default; plain PostgreSQL needs explicit `GRANT`s, see the top of `verify-rls.sql`).
* The API's database user may `SET ROLE authenticated` (true for the `postgres` user and for roles that are members of `authenticated`).
* Never use it for background jobs that legitimately act across all areas (the export worker with an admin scope, stats refresh).

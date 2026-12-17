# Runbook: scope enforced in the database too

## State of play

Row-level-security policies exist (migrations 02/03/13) and decide by the caller's id from `auth.uid()` (`app.can_see(...)` for
households and clients, own-DS / own-district rules for SDA data). The API normally connects as a privileged database user, which
**bypasses** RLS, so scope was enforced only in service code. `RLS_SCOPE_ENABLED=true` makes the broad reads below run as role
`authenticated` for the signed-in user, so PostgreSQL enforces the same scope a second time.

**Migration 22 fixes two real problems found while proving this layer:**

1. Policies written as `app.me() IS NOT NULL` were always false (a SQL `IS NOT NULL` on a row value is true only if *every* column is
   non-null). This hid reference data (districts, DS, GN...) and the SDA tables from the database layer. They now test
   `app.current_user_id() IS NOT NULL`.
2. The SDA policies covered `sda` and `super_admin` only. District coordinators (`dc`) read every DS of their district, so enabling the
   flag would have shown them nothing. The policies now allow `dc` for the DSs of their own district.

`scripts/sql/verify-rls.sql` is the proof. In a rolled-back transaction it creates two districts, a second DS, coordinators, an SDA user,
an admin, households and schools, switches to role `authenticated` per user, and asserts: each district coordinator sees only their
district's households and their district's schools (both DSs of it), the SDA user sees only their own DS, the national admin sees
everything, and an unauthenticated session sees nothing. Run it on PostgreSQL after migrations 01-22.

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

`scopedRead()` (same file as `withUserScope`) is the call-site entry point: it runs the read inside `withUserScope` only when
`RLS_SCOPE_ENABLED=true`, otherwise exactly as before. Applied to:

| Area | Reads wrapped |
|---|---|
| Clients | list, detail |
| Households | list, detail |
| Duplicates | candidate list |
| Mobile sync | area download (households), change pull (households, clients) |
| Stats | team and area statistics |
| SDA | programme entries (activities, upcoming), monthly plan, Sampath Pethikada (profile, schools, institutes) |
| Exports | client and household batches (run as the user who requested the export) |

Deliberately **not** wrapped: sync tombstones (`deleted_records`, household unassignments: no policies by design), the stats refresh
job, background jobs that act across all areas, and the national SDA report (it is a cross-DS view for admin/cg roles).

## Turning it on

1. Apply migrations through 22. Run `scripts/sql/verify-rls.sql` (must end with "RLS isolation verified").
2. Check the prerequisites below, then set `RLS_SCOPE_ENABLED=true` in **staging** first.
3. Walk each role (team member, GN secretary, SDA, DC, CG, admin) through client/household lists, a sync, an export, the SDA screens and
   the stats pages and compare with the flag off. A policy mismatch shows up as *missing rows or relations*, never as extra rows.
4. Compare p95 latency of those endpoints (each wrapped read adds one transaction round trip) before enabling in production.

Rollback is the same flag set to `false`.

## Prerequisites to check in each environment

* `authenticated` has `SELECT/INSERT/UPDATE` privileges on the tables you wrap (Supabase grants these by default; plain PostgreSQL needs explicit `GRANT`s, see the top of `verify-rls.sql`).
* The API's database user may `SET ROLE authenticated` (true for the `postgres` user and for roles that are members of `authenticated`).
* Never use it for background jobs that legitimately act across all areas (the export worker with an admin scope, stats refresh).

# Contributing to GRS

GRS is a proprietary, access-controlled codebase. Contributions are by invitation. This guide explains how we work so
that changes stay safe, reviewable and traceable.

## 1. Ground rules

- **Security first.** Never commit secrets or real personal data. Report vulnerabilities privately
  ([SECURITY.md](SECURITY.md)).
- **Scope is sacred.** Any change that touches who can read or write data needs tests for *every* role it affects,
  in the API **and** in database policies.
- **Offline-first.** The mobile app must keep working with no connectivity; never make a capture flow depend on the
  network.
- **Trilingual.** Every user-facing string exists in `en`, `si` and `ta`.
- **Evidence over assertion.** Record how a change was verified (commands, counts) in the PR, and in
  [`docs/PROGRESS.md`](docs/PROGRESS.md) for milestone tasks.

## 2. Development environment

| Tool | Version |
| --- | --- |
| Node.js | see [`.nvmrc`](.nvmrc) (22.x) |
| pnpm | 9.15.9 (`corepack enable`) |
| Flutter | stable, Dart ≥ 3.10.3 |
| PostgreSQL | Supabase project, or `docker compose up db` for a throw-away local database |

```bash
corepack enable
pnpm install --frozen-lockfile
cp .env.example apps/api/.env      # then fill in values (node scripts/generate-security-keys.cjs)
```

See the [README](README.md#-quick-start) for running each surface, and
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for how the pieces fit.

## 3. Workflow

1. **Branch** from `main`: `feat/<topic>`, `fix/<topic>`, `chore/<topic>`, `docs/<topic>`, `sec/<topic>`.
2. **Commit** using [Conventional Commits](https://www.conventionalcommits.org/):
   `feat(sync): add revision guard`, `fix(auth): reject reused refresh token`, `docs: …`, `test: …`, `refactor: …`.
3. **Test first for risky areas.** Sync, export, accounts and auth are high-risk: add a characterisation test that
   pins current behaviour *before* you refactor.
4. **Run the gate** locally — it must be green, or any failures must be pre-existing and listed in the PR:
   ```bash
   pnpm ci:local
   ```
5. **Open a PR** using the template. Keep PRs focused (ideally < 400 changed lines excluding generated files).
6. **Review.** CODEOWNERS are requested automatically. Security-critical paths need an owner's approval.
7. **Changelog.** Add a line under **Unreleased** in [`CHANGELOG.md`](CHANGELOG.md).

## 4. Coding standards

### API (NestJS / TypeScript)

- No new `any`. Use `unknown` and narrow, or define a type/interface. ESLint warns on explicit `any`; the number of
  warnings must not increase (see `pnpm --filter api lint`).
- Keep services cohesive. Files approaching ~800 lines should be split by responsibility (see
  [Splitting large services](#splitting-large-services)).
- All DTOs validated with `class-validator`; no raw `req.body` access.
- Every new endpoint: role decorator + scope check + entry in the role × endpoint matrix + OpenAPI annotations.
- Prisma access goes through the services layer; never bypass RLS with the service-role key in request paths.

### Database

- Follow [expand / contract](docs/runbooks/zero-downtime-migrations.md); never drop or rename a column in the same
  release that stops using it.
- Every new table: `ENABLE` **and** `FORCE ROW LEVEL SECURITY` with explicit policies, plus an RLS parity test.
- Add the field to [`docs/traceability.csv`](docs/traceability.csv).

### Mobile (Flutter / Dart)

- `dart format` and `flutter analyze` clean; no analyzer ignores without a comment explaining why.
- Interactive widgets need a semantic label (see [Accessibility](#accessibility)).
- No new Android permissions without an explicit decision (CI enforces the allow-list).
- Colours/spacing/typography come from `grs_ui` tokens, never hard-coded.

### Dashboard (Next.js)

- Static export only — no server-only APIs.
- Regenerate API types after any contract change: `pnpm --filter dashboard gen:api-types`.

## 5. Accessibility

Field agents use the app outdoors, often with assistive settings enabled.

- Icon-only buttons need a `tooltip`/`semanticLabel`; images that convey meaning need `Semantics(label: …)`; purely
  decorative images use `excludeSemantics: true`.
- Form fields need visible labels and error text that is announced (not colour-only).
- Touch targets ≥ 48 dp; text must scale to 200 % without clipping.
- Verify new screens with TalkBack before merging; add a widget test asserting the semantic labels you added.

## 6. Splitting large services

`sync.service`, `account.service`, `auth.service` and the export job service are the riskiest files. Reduce them
gradually, never as a big-bang rewrite:

1. Add characterisation tests for the behaviour you are about to move.
2. Extract **pure** helpers and types first (no I/O, no Prisma) into sibling files.
3. Extract cohesive collaborators next (inject them; keep the original service as a thin facade so call sites and
   mocks do not change).
4. Keep each step in its own commit with the unit suite green.

## 7. Testing

| Layer | Command |
| --- | --- |
| API unit | `pnpm --filter api test:unit` |
| API real-database (RLS, triggers, sync, auth) | `pnpm --filter api test:real-db` |
| Dashboard (types, lint, tests, production build) | `pnpm --filter dashboard test` · `npx tsc --noEmit` · `pnpm --filter dashboard build` |
| Dart packages & mobile | `flutter test` in `packages/grs_core`, `packages/grs_ui`, `apps/mobile` |
| Everything | `pnpm ci:local` |

### Real-database tests

The `*.real-db.spec.ts` suites (RLS parity, triggers, sync, duplicates, auth, device commands) need a real PostgreSQL:

```bash
PGPASSWORD=postgres scripts/local-test-db.sh grs_test      # recreates a clean DB with every migration
export DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/grs_test DIRECT_URL=$DATABASE_URL
pnpm --filter api test:real-db
```

Re-run the script for a clean database between full runs (suites leave rows behind). Two tests that inspect the Postgres
catalog and one that needs Supabase Storage need the real Prisma engine / network and may not pass in restricted sandboxes.

## 8. Releasing

Versioning follows [SemVer](https://semver.org/). Mobile releases are built by
[`release-apk.yml`](.github/workflows/release-apk.yml); see the
[APK release runbook](docs/runbooks/release-apk.md) and the
[update-channel threat model](docs/security/mobile-hardening.md#4-apk-update-channel).

## 9. Getting help

Open an issue (never include personal data) or contact the maintainers listed in the README.

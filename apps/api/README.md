# GRS API

NestJS 11 + Prisma + PostgreSQL service behind the GRS mobile app and web dashboard.
Setup and environment variables are in the [root README](../../README.md).

## Commands

```bash
pnpm install                        # from the repository root
pnpm --filter api start:dev         # local API
pnpm --filter api build
pnpm --filter api test:unit         # no database needed
pnpm --filter api test:real-db      # needs a real PostgreSQL (scripts/local-test-db.sh)
pnpm --filter api lint
```

## API contract

`openapi/openapi.json` is checked by a unit test. After an intended API change, regenerate it from `apps/api`:

```bash
UPDATE_OPENAPI=1 npx jest src/openapi
pnpm --filter dashboard gen:api-types
```

## Database

Apply `prisma/migrations/*.sql` in numeric order. Lint them with `node scripts/check-migrations.mjs --from 17`.

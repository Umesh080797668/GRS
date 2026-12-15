# API versioning, contracts and deprecation policy

## Contract

`apps/api/openapi/openapi.json` is the published contract. The jest test `src/openapi/openapi-snapshot.spec.ts` regenerates it from the
code and fails when it differs from the committed file, and fails **separately** when the difference is a breaking change (removed
operation/response/parameter/property, newly required input). Intentional changes:

```bash
UPDATE_OPENAPI=1 pnpm --filter api exec jest src/openapi     # regenerate, review the diff in the PR
```

## Typed clients

* **Dashboard (TypeScript):** `pnpm --filter dashboard run gen:api-types` writes `src/lib/api-types.generated.ts` (uses `npx openapi-typescript`, free). Import types from it instead of hand-writing them; regenerate in the same PR as the API change.
* **Mobile (Dart):** generate a client with the free OpenAPI Generator (`npx @openapitools/openapi-generator-cli generate -i apps/api/openapi/openapi.json -g dart-dio -o packages/grs_api_generated`) when you are ready to replace the hand-written `GrsApiClient` gradually. Until then keep the hand-written client and let the snapshot test catch contract drift.

## Rules for `/v1`

1. **Additive only** inside a major version: new endpoints, new optional request fields, new response fields. Never remove or repurpose a field, never make an input newly required, never change a type.
2. Mobile apps stay installed for months. Treat every released app version as a live client until `minSupportedVersion` excludes it.
3. Anything breaking becomes `/v2` (or a new optional behaviour behind a request field) and `/v1` keeps working through the deprecation window.

## Deprecation procedure

1. Announce in the release notes and `docs/DECISIONS.md` with a **sunset date at least 6 months out** (12 for mobile-facing endpoints).
2. Mark the operation `deprecated: true` in the OpenAPI (`@ApiOperation({ deprecated: true })`) and add the headers `Deprecation: true` and `Sunset: <HTTP date>` to its responses.
3. Watch `grs_http_requests_total{route="..."}`: when traffic from supported app versions is zero, remove at the sunset date, not before.
4. Bump `minSupportedVersion` first if a mandatory app update is the migration path.
